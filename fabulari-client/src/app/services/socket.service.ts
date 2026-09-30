import { Injectable, InjectionToken, inject, signal } from '@angular/core';
import { Subject } from 'rxjs';
import { io, Socket } from 'socket.io-client';
import { API_URL } from '../config';
import { Channel, ChatMessage, JoinResult, PresenceEvent } from '../models';

/** Factory for the socket connection (replaced by a fake in unit tests). */
export type SocketFactory = (url: string, token: string) => Socket;

export const SOCKET_FACTORY = new InjectionToken<SocketFactory>('SOCKET_FACTORY', {
  providedIn: 'root',
  factory: () => (url, token) => io(url, { auth: { token }, reconnectionDelayMax: 5000 }),
});

/** Result returned by an acknowledged socket call. */
interface Ack {
  ok: boolean;
  error?: string;
  message?: ChatMessage;
}

/**
 * Wraps the Socket.IO connection. Connection state is a signal; server events
 * are exposed as RxJS streams that components subscribe to. If the connection
 * drops, the service automatically re-joins the open room when it comes back.
 */
@Injectable({ providedIn: 'root' })
export class SocketService {
  private readonly factory = inject(SOCKET_FACTORY);
  private socket: Socket | null = null;
  private currentChannelId: string | null = null;
  private watchedGroupId: string | null = null;

  /** True while the socket is connected. */
  readonly connected = signal(false);

  readonly message$ = new Subject<ChatMessage>();
  readonly deleted$ = new Subject<{ channelId: string; messageId: string }>();
  readonly joined$ = new Subject<PresenceEvent>();
  readonly left$ = new Subject<PresenceEvent>();
  readonly notification$ = new Subject<{ id: string; kind: string; title: string; body: string }>();
  readonly channelCreated$ = new Subject<{ channel: Channel }>();
  readonly channelDeleted$ = new Subject<{ groupId: string; channelId: string }>();
  readonly groupUpdated$ = new Subject<{ groupId: string }>();
  readonly groupDeleted$ = new Subject<{ groupId: string }>();
  readonly accessRevoked$ = new Subject<{ groupId: string }>();
  /** Emits after a reconnect that re-joined the room (so the UI can reload history). */
  readonly reconnected$ = new Subject<JoinResult>();

  /** Open the connection (no-op if already open). */
  connect(token: string): void {
    if (this.socket) return;
    const s = this.factory(API_URL, token);
    this.socket = s;
    s.on('connect', () => {
      this.connected.set(true);
      // After a network blip, silently re-enter the room we were in.
      if (this.socket && (this.currentChannelId || this.watchedGroupId)) void this.rejoin();
    });
    s.on('disconnect', () => this.connected.set(false));
    s.on('connect_error', () => this.connected.set(false));
    s.on('message:new', (m: ChatMessage) => this.message$.next(m));
    s.on('message:deleted', (d: { channelId: string; messageId: string }) => this.deleted$.next(d));
    s.on('presence:joined', (e: PresenceEvent) => this.joined$.next(e));
    s.on('presence:left', (e: PresenceEvent) => this.left$.next(e));
    s.on('notification:new', (n: { id: string; kind: string; title: string; body: string }) => this.notification$.next(n));
    s.on('channel:created', (d: { channel: Channel }) => this.channelCreated$.next(d));
    s.on('channel:deleted', (d: { groupId: string; channelId: string }) => this.channelDeleted$.next(d));
    s.on('group:updated', (d: { groupId: string }) => this.groupUpdated$.next(d));
    s.on('group:deleted', (d: { groupId: string }) => this.groupDeleted$.next(d));
    s.on('access:revoked', (d: { groupId: string }) => this.accessRevoked$.next(d));
  }

  /** Close the connection (on logout). */
  disconnect(): void {
    this.socket?.disconnect();
    this.socket = null;
    this.currentChannelId = null;
    this.watchedGroupId = null;
    this.connected.set(false);
  }

  /** Enter a chat room; resolves with the last messages and who is online. */
  joinChannel(channelId: string): Promise<JoinResult> {
    this.currentChannelId = channelId;
    return this.call<JoinResult>('channel:join', { channelId });
  }

  /** Leave the current room. */
  leaveChannel(): void {
    if (this.currentChannelId) this.socket?.emit('channel:leave', {});
    this.currentChannelId = null;
  }

  /** Get live room-list updates for a community. */
  watchGroup(groupId: string): Promise<{ ok: boolean }> {
    this.watchedGroupId = groupId;
    return this.call<{ ok: boolean }>('group:watch', { groupId });
  }

  /** Send a text and/or image message. */
  sendMessage(channelId: string, text: string, image: string | null): Promise<Ack> {
    return this.call<Ack>('message:send', { channelId, text, image });
  }

  /** Delete one of your own messages (removed live for everyone). */
  deleteMessage(channelId: string, messageId: string): Promise<Ack> {
    return this.call<Ack>('message:delete', { channelId, messageId });
  }

  /** Emit an event and wait for the server's acknowledgement (with a timeout). */
  private call<T extends { ok: boolean; error?: string }>(event: string, payload: unknown): Promise<T> {
    return new Promise<T>((resolve) => {
      if (!this.socket?.connected) {
        resolve({ ok: false, error: 'You are offline. Reconnecting…' } as T);
        return;
      }
      const timer = setTimeout(() => resolve({ ok: false, error: 'The server did not respond. Try again.' } as T), 8000);
      this.socket.emit(event, payload, (res: T) => {
        clearTimeout(timer);
        resolve(res);
      });
    });
  }

  /** Re-enter the room / group after the connection came back. */
  private async rejoin(): Promise<void> {
    if (this.watchedGroupId) await this.call('group:watch', { groupId: this.watchedGroupId });
    if (this.currentChannelId) {
      const res = await this.call<JoinResult>('channel:join', { channelId: this.currentChannelId });
      this.reconnected$.next(res);
    }
  }
}
