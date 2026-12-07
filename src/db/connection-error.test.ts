import { describe, expect, it, vi } from 'vitest';
import { isConnectionError, retryOnConnectionError } from './connection-error';

// What the Neon driver throws when its WebSocket can't open: the query's error
// (an Error without a code) caused by the socket's error event.
const socketFailure = () => Object.assign(new Error('Failed query: select 1'), { cause: new Event('error') });

describe('isConnectionError', () => {
  it('recognizes a connection that failed to open or was cut', () => {
    for (const error of [
      socketFailure(),
      new Event('error'),
      Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }),
      Object.assign(new Error('getaddrinfo EAI_AGAIN'), { code: 'EAI_AGAIN' }),
      Object.assign(new Error('terminating connection due to administrator command'), { code: '57P01' }),
      Object.assign(new Error('connection failure'), { code: '08006' }),
      new Error('Connection terminated unexpectedly'),
      new Error('All attempts to open a WebSocket to connect to the database failed.'),
      new Error('Failed query', { cause: new Error('outer', { cause: Object.assign(new Error('x'), { code: 'ETIMEDOUT' }) }) }),
    ]) {
      expect(isConnectionError(error), String(error)).toBe(true);
    }
  });

  it('does not take a failed statement or a bug for a connection problem', () => {
    for (const error of [
      new Error('Order not placed'),
      Object.assign(new Error('duplicate key value'), { code: '23505' }),
      Object.assign(new Error('violates check constraint'), { code: '23514' }),
      Object.assign(new Error('deadlock detected'), { code: '40P01' }),
      new TypeError('Cannot read properties of undefined'),
      'error',
      null,
      undefined,
    ]) {
      expect(isConnectionError(error), String(error)).toBe(false);
    }
  });
});

describe('retryOnConnectionError', () => {
  it('runs the work once more after a connection failure', async () => {
    const work = vi.fn().mockRejectedValueOnce(socketFailure()).mockResolvedValueOnce('done');
    const onRetry = vi.fn();
    await expect(retryOnConnectionError(work, onRetry)).resolves.toBe('done');
    expect(work).toHaveBeenCalledTimes(2);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('runs the work only once when it works or fails for another reason', async () => {
    const works = vi.fn().mockResolvedValue('done');
    await expect(retryOnConnectionError(works)).resolves.toBe('done');
    expect(works).toHaveBeenCalledTimes(1);

    const bug = new Error('Order not placed');
    const fails = vi.fn().mockRejectedValue(bug);
    await expect(retryOnConnectionError(fails)).rejects.toBe(bug);
    expect(fails).toHaveBeenCalledTimes(1);
  });

  it('tries only once more, and passes on the second failure', async () => {
    const second = socketFailure();
    const work = vi.fn().mockRejectedValueOnce(socketFailure()).mockRejectedValueOnce(second);
    await expect(retryOnConnectionError(work)).rejects.toBe(second);
    expect(work).toHaveBeenCalledTimes(2);
  });
});
