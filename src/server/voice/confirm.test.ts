import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readConfirmation, signConfirmation } from './confirm';

describe('voice confirmations', () => {
  beforeEach(() => {
    vi.stubEnv('APP_SECRET', 'a-test-secret-that-is-long-enough-123456');
  });

  it('round-trip for the same session within 2 minutes', () => {
    const token = signConfirmation({ type: 'add', productId: 3, quantity: 2 }, 'session-a', 1_000);
    expect(readConfirmation(token, 'session-a', 1_000 + 119_000)).toEqual({ type: 'add', productId: 3, quantity: 2 });
  });

  it('refuse another session, an expired, forged or changed token', () => {
    const token = signConfirmation({ type: 'set', productId: 3, quantity: 0 }, 'session-a', 1_000);
    expect(readConfirmation(token, 'session-b', 1_000)).toBeNull();
    expect(readConfirmation(token, 'session-a', 1_000 + 121_000)).toBeNull();
    const [, signature] = token.split('.');
    const changed = Buffer.from(JSON.stringify({ action: { type: 'add', productId: 3, quantity: 20 }, expiresAt: 9e15 })).toString('base64url');
    expect(readConfirmation(`${changed}.${signature}`, 'session-a', 1_000)).toBeNull();
    expect(readConfirmation('nonsense', 'session-a')).toBeNull();
    expect(readConfirmation(42, 'session-a')).toBeNull();
  });
});
