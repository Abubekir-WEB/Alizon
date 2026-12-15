import { afterEach, describe, expect, it, vi } from 'vitest';

// The session read in currentAdmin() against a stand-in database: what
// happens when the connection fails to open, and when the query itself fails.
const answers: (() => Promise<unknown>)[] = [];
const query = {
  select: () => query,
  from: () => query,
  innerJoin: () => query,
  where: () => query,
  limit: () => answers.shift()!(),
};
vi.mock('@/db/client', () => ({ getDb: () => query }));

const { currentAdmin } = await import('./auth');

const token = 'a'.repeat(43);
const now = new Date('2026-12-12T08:00:00Z');
const row = {
  id: 7,
  name: 'Owner',
  email: 'owner@example.com',
  role: 'owner',
  mustChangePassword: false,
  lastSeenAt: new Date(now.getTime() - 60_000),
};
/** How the Neon driver reports a WebSocket that never opened: an event, not an Error. */
const socketFailed = () => new Error('Failed query: select …', { cause: { type: 'error', message: '' } });

afterEach(() => {
  answers.length = 0;
  vi.restoreAllMocks();
});

describe('reading the admin session', () => {
  it('tries once more when the connection fails to open, and logs no query or parameters', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    answers.push(
      () => Promise.reject(socketFailed()),
      () => Promise.resolve([row]),
    );
    await expect(currentAdmin({ session: token, now })).resolves.toEqual({
      id: 7,
      name: 'Owner',
      email: 'owner@example.com',
      role: 'owner',
      mustChangePassword: false,
    });
    expect(answers).toHaveLength(0);
    expect(log).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(log.mock.calls[0][0]))).toMatchObject({ level: 'error', where: 'currentAdmin, trying once more' });
    expect(String(log.mock.calls[0][0])).not.toContain('select');
  });

  it('gives up after the second failed connection', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    answers.push(
      () => Promise.reject(socketFailed()),
      () => Promise.reject(socketFailed()),
    );
    await expect(currentAdmin({ session: token, now })).rejects.toThrow('Failed query');
  });

  it('does not repeat a query that failed for another reason', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    answers.push(
      () => Promise.reject(Object.assign(new Error('Failed query'), { code: '42P01' })),
      () => Promise.resolve([row]),
    );
    await expect(currentAdmin({ session: token, now })).rejects.toThrow('Failed query');
    expect(answers).toHaveLength(1);
    expect(log).not.toHaveBeenCalled();
  });

  it('reads nothing without a well-formed session token', async () => {
    await expect(currentAdmin({ session: undefined, now })).resolves.toBeNull();
    await expect(currentAdmin({ session: 'short', now })).resolves.toBeNull();
  });
});
