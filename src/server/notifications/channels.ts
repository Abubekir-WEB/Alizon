import 'server-only';

// Where messages go (Milestone 6). Order code never talks to a channel: it
// queues rows in the outbox (src/db/notification-queue.ts, which also names
// the channels in use and the manual ones) and the sender (./send.ts) hands
// each one to the channel named on the row. A new channel (SMS later) is one
// more entry here.

export type SendResult = { ok: true } | { ok: false; retry: boolean; code: string };

export interface Channel {
  /** Stored on each outbox row. */
  readonly id: string;
  /** `to`: a phone number (+251…) for customers, unused for staff (the channel knows its chat). */
  send(message: { to: string | null; text: string }): Promise<SendResult>;
}

/** Development and end-to-end tests: "sends" by doing nothing; the outbox row is the proof. */
const logChannel: Channel = {
  id: 'log',
  async send() {
    return { ok: true };
  },
};

/** Staff alerts through a Telegram bot into the staff group (TELEGRAM_BOT_TOKEN, TELEGRAM_STAFF_CHAT_ID). */
const telegramBot: Channel = {
  id: 'telegram-bot',
  async send({ text }) {
    const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
    const chatId = process.env.TELEGRAM_STAFF_CHAT_ID?.trim();
    if (!token || !chatId) return { ok: false, retry: false, code: 'not_configured' };
    let response: Response;
    try {
      response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch (error) {
      return { ok: false, retry: true, code: error instanceof Error && error.name === 'TimeoutError' ? 'timeout' : 'network' };
    }
    if (response.ok) return { ok: true };
    // 429 (too many) and 5xx pass; other 4xx (bad token, bot not in the group) need a person.
    return { ok: false, retry: response.status === 429 || response.status >= 500, code: `http_${response.status}` };
  },
};

const CHANNELS: Record<string, Channel> = { log: logChannel, 'telegram-bot': telegramBot };

export function channelById(id: string, overrides?: Readonly<Record<string, Channel>>): Channel | null {
  return overrides?.[id] ?? CHANNELS[id] ?? null;
}
