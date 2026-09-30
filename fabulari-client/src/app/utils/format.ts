/** Small, pure formatting helpers (easy to unit test). */

/** "Alex Rivers" -> "AR". */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

/** Clock time for chat messages, e.g. "10:14 AM". */
export function clockTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

/**
 * Friendly relative time: "just now", "5 minutes ago", "3 days ago", "2 weeks ago".
 * @param now injectable for tests
 */
export function timeAgo(iso: string, now: number = Date.now()): string {
  const seconds = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (seconds < 45) return 'just now';
  const units: [number, string][] = [
    [60 * 60 * 24 * 365, 'year'],
    [60 * 60 * 24 * 30, 'month'],
    [60 * 60 * 24 * 7, 'week'],
    [60 * 60 * 24, 'day'],
    [60 * 60, 'hour'],
    [60, 'minute'],
  ];
  for (const [size, label] of units) {
    if (seconds >= size) {
      const n = Math.floor(seconds / size);
      return `${n} ${label}${n === 1 ? '' : 's'} ago`;
    }
  }
  return 'just now';
}

/** Short label for a group's age gate: 0 -> "All Ages", 18 -> "18+". */
export function ageLabel(limit: number): string {
  return limit > 0 ? `${limit}+` : 'All Ages';
}

/** Turn any HTTP/API error into a sentence that can be shown to the user. */
export function errorMessage(err: unknown): string {
  const e = err as { status?: number; error?: { message?: string } } | undefined;
  if (e?.status === 0) return 'Cannot reach the server. Check your connection and try again.';
  return e?.error?.message ?? 'Something went wrong. Please try again.';
}

/** Per-field messages from an API error (for server-side validation feedback). */
export function fieldErrors(err: unknown): Record<string, string> {
  const e = err as { error?: { errors?: Record<string, string> } } | undefined;
  return e?.error?.errors ?? {};
}
