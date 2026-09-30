import { Injectable, effect, inject } from '@angular/core';
import { ChatMessage } from '../models';
import { AuthService } from './auth.service';

/** Most messages remembered per room for one session (keeps memory bounded). */
const MAX_PER_ROOM = 200;

/**
 * The user's local view of every message sent and received during this session,
 * per room. It lives in memory only and is wiped on logout, so nothing older than
 * the server's last-5 window survives a page reload (as the specification allows).
 */
@Injectable({ providedIn: 'root' })
export class ChatSessionService {
  private readonly auth = inject(AuthService);
  private readonly rooms = new Map<string, ChatMessage[]>();

  constructor() {
    // Signing out (or a 401) drops the whole local history.
    effect(() => {
      if (!this.auth.token()) this.rooms.clear();
    });
  }

  /** Messages remembered for a room (oldest first). */
  get(channelId: string): ChatMessage[] {
    return this.rooms.get(channelId) ?? [];
  }

  /** Remember the room's current list. */
  save(channelId: string, messages: ChatMessage[]): void {
    this.rooms.set(channelId, messages.slice(-MAX_PER_ROOM));
  }
}
