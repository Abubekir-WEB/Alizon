import { describe, expect, it } from 'vitest';
import { LOCK_AFTER, lockDurationMs } from './login';

const MINUTE = 60_000;

describe('locking an admin account after wrong passwords', () => {
  it('does not lock before the fifth wrong password in a row', () => {
    expect(LOCK_AFTER).toBe(5);
    for (let failures = 0; failures < LOCK_AFTER; failures++) expect(lockDurationMs(failures)).toBe(0);
  });

  it('locks for 15 minutes, doubling with every further wrong password, at most a day', () => {
    expect(lockDurationMs(5)).toBe(15 * MINUTE);
    expect(lockDurationMs(6)).toBe(30 * MINUTE);
    expect(lockDurationMs(7)).toBe(60 * MINUTE);
    expect(lockDurationMs(11)).toBe(16 * 60 * MINUTE);
    expect(lockDurationMs(12)).toBe(24 * 60 * MINUTE);
    expect(lockDurationMs(1000)).toBe(24 * 60 * MINUTE);
  });
});
