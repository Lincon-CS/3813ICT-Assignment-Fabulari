import { TestBed } from '@angular/core/testing';
import { SOCKET_FACTORY, SocketService } from './socket.service';

/** A tiny fake Socket.IO client: records emits and lets tests fire server events. */
class FakeClientSocket {
  connected = true;
  handlers: Record<string, ((...a: unknown[]) => void)[]> = {};
  emitted: { event: string; payload: unknown }[] = [];
  /** Optional canned acknowledgement per event. */
  acks: Record<string, unknown> = {};
  on(event: string, fn: (...a: unknown[]) => void) {
    (this.handlers[event] ??= []).push(fn);
    return this;
  }
  emit(event: string, payload: unknown, ack?: (r: unknown) => void) {
    this.emitted.push({ event, payload });
    if (ack && event in this.acks) ack(this.acks[event]);
    return this;
  }
  disconnect() {
    this.connected = false;
    return this;
  }
  fire(event: string, payload?: unknown) {
    (this.handlers[event] ?? []).forEach((h) => h(payload));
  }
}

describe('SocketService', () => {
  let fake: FakeClientSocket;
  let service: SocketService;

  beforeEach(() => {
    fake = new FakeClientSocket();
    TestBed.configureTestingModule({ providers: [{ provide: SOCKET_FACTORY, useValue: () => fake }] });
    service = TestBed.inject(SocketService);
    service.connect('token');
  });

  it('tracks the connection state as a signal', () => {
    fake.fire('connect');
    expect(service.connected()).toBe(true);
    fake.fire('disconnect');
    expect(service.connected()).toBe(false);
  });

  it('exposes server events as streams', () => {
    const received: string[] = [];
    service.message$.subscribe((m) => received.push(m.text));
    fake.fire('message:new', { id: '1', text: 'hello' });
    expect(received).toEqual(['hello']);
  });

  it('joins a channel and resolves with the acknowledgement', async () => {
    fake.acks['channel:join'] = { ok: true, messages: [], online: ['Alex'] };
    const res = await service.joinChannel('c1');
    expect(res.ok).toBe(true);
    expect(res.online).toEqual(['Alex']);
    expect(fake.emitted[0]).toEqual({ event: 'channel:join', payload: { channelId: 'c1' } });
  });

  it('sends text and image messages', async () => {
    fake.acks['message:send'] = { ok: true };
    await service.sendMessage('c1', 'hi', 'data:image/png;base64,AAAA');
    expect(fake.emitted[0].payload).toEqual({ channelId: 'c1', text: 'hi', image: 'data:image/png;base64,AAAA' });
  });

  it('answers with a friendly error when offline instead of hanging', async () => {
    fake.connected = false;
    const res = await service.sendMessage('c1', 'hi', null);
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/offline/i);
  });

  it('re-joins the open room automatically after a reconnect', async () => {
    fake.acks['channel:join'] = { ok: true, messages: [], online: [] };
    await service.joinChannel('c1');
    fake.emitted.length = 0;
    let reconnected = false;
    service.reconnected$.subscribe(() => (reconnected = true));
    fake.fire('connect');
    await Promise.resolve();
    await Promise.resolve();
    expect(fake.emitted.some((e) => e.event === 'channel:join')).toBe(true);
    expect(reconnected).toBe(true);
  });
});
