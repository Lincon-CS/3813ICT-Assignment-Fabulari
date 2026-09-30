import { ChatMessage } from '../models';

/**
 * Merge this session's local copy of a room with what the server just returned.
 *
 * The server only keeps the last 5 messages, but the specification says a user
 * keeps a local view of everything sent/received during the session. Rules:
 *  - the server list is authoritative for the window it covers, so a cached
 *    message inside that window that the server no longer has was deleted;
 *  - cached messages OLDER than the server's oldest message have fallen out of
 *    the database window, so we keep them locally;
 *  - if the server has nothing, the room is empty (everything was deleted).
 *
 * @param cached messages remembered from earlier visits in this session (oldest first)
 * @param server the last messages returned by the server (oldest first)
 */
export function mergeSession(cached: ChatMessage[], server: ChatMessage[]): ChatMessage[] {
  if (server.length === 0) return [];
  const oldest = server[0].createdAt;
  const serverIds = new Set(server.map((m) => m.id));
  const older = cached.filter((m) => m.createdAt < oldest && !serverIds.has(m.id));
  return [...older, ...server];
}
