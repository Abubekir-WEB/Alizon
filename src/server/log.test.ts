import { describe, expect, it } from 'vitest';
import { logLine } from './log';

describe('structured logs', () => {
  it('writes one JSON line with the event and request id', () => {
    const line = JSON.parse(logLine('info', 'job frequent', { sent: 3, expired: 0 }, 'req-1'));
    expect(line).toMatchObject({ level: 'info', event: 'job frequent', requestId: 'req-1', sent: 3, expired: 0 });
  });

  it('never prints a phone number, a token or a secret', () => {
    const token = '7.' + 'x'.repeat(43);
    const line = logLine('error', 'failed', {
      where: `tracking link /om/t/${token} for +251911234567 and 0711234567`,
      password: 'hunter2',
      customerPhone: '+251911234567',
      telegramBotToken: '123456:ABC',
      authorization: 'Bearer abc',
    });
    for (const secret of [token, '911234567', '711234567', 'hunter2', '123456:ABC', 'Bearer abc']) {
      expect(line).not.toContain(secret);
    }
    expect(JSON.parse(line).where).toContain('••567');
  });
});
