import { ChatMessage } from '../models';
import { mergeSession } from './session';

/** Build a message; `min` sets its time (minutes past 10:00 UTC) so ordering is obvious. */
function msg(id: string, min: number): ChatMessage {
  return { id, channelId: 'c', senderId: 'u', senderEmail: 'u@x', senderName: 'U', text: id, image: null, createdAt: new Date(Date.UTC(2026, 8, 30, 10, min)).toISOString() };
}

describe('mergeSession (local view of a room for this session)', () => {
  it('keeps messages that have fallen out of the server window', () => {
    const cached = [msg('a', 1), msg('b', 2), msg('c', 3), msg('d', 4)];
    const server = [msg('c', 3), msg('d', 4), msg('e', 5)];
    expect(mergeSession(cached, server).map((m) => m.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('drops a cached message inside the server window that the server no longer has (it was deleted)', () => {
    const cached = [msg('a', 1), msg('b', 2), msg('c', 3)];
    const server = [msg('a', 1), msg('c', 3)];
    expect(mergeSession(cached, server).map((m) => m.id)).toEqual(['a', 'c']);
  });

  it('shows an empty room when the server has nothing, and just the server list with no cache', () => {
    expect(mergeSession([msg('a', 1)], [])).toEqual([]);
    expect(mergeSession([], [msg('a', 1), msg('b', 2)]).map((m) => m.id)).toEqual(['a', 'b']);
  });
});
