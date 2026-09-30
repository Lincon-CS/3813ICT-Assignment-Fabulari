import { ageLabel, clockTime, errorMessage, fieldErrors, initials, timeAgo } from './format';

describe('format helpers', () => {
  it('builds initials from names', () => {
    expect(initials('Alex Rivers')).toBe('AR');
    expect(initials('  madonna ')).toBe('M');
    expect(initials('')).toBe('?');
  });

  it('describes elapsed time in friendly units', () => {
    const now = new Date('2026-09-30T12:00:00Z').getTime();
    const ago = (ms: number) => new Date(now - ms).toISOString();
    expect(timeAgo(ago(10_000), now)).toBe('just now');
    expect(timeAgo(ago(60_000), now)).toBe('1 minute ago');
    expect(timeAgo(ago(5 * 60_000), now)).toBe('5 minutes ago');
    expect(timeAgo(ago(3 * 3_600_000), now)).toBe('3 hours ago');
    expect(timeAgo(ago(3 * 86_400_000), now)).toBe('3 days ago');
    expect(timeAgo(ago(14 * 86_400_000), now)).toBe('2 weeks ago');
  });

  it('labels age gates', () => {
    expect(ageLabel(0)).toBe('All Ages');
    expect(ageLabel(18)).toBe('18+');
  });

  it('formats a clock time string', () => {
    expect(clockTime('2026-09-30T10:14:00Z')).toMatch(/\d/);
  });

  it('turns API errors into user friendly sentences', () => {
    expect(errorMessage({ status: 0 })).toMatch(/Cannot reach the server/);
    expect(errorMessage({ status: 401, error: { message: 'Incorrect email or password.' } })).toBe('Incorrect email or password.');
    expect(errorMessage(undefined)).toMatch(/Something went wrong/);
  });

  it('extracts per-field server errors', () => {
    expect(fieldErrors({ error: { errors: { email: 'Taken' } } })).toEqual({ email: 'Taken' });
    expect(fieldErrors({})).toEqual({});
  });
});
