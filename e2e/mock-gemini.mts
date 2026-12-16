// A stand-in for Gemini for the end-to-end tests (like mock-chapa.mts): just
// enough of POST /v1beta/interactions for the shopping helper. Speech-to-text
// answers with the next words a test set for that language; the "model"
// follows a few fixed rules in all three languages; speech comes back as a
// short silent WAV. It runs inside the test server process
// (e2e/serve-test-build.mts). No imports from the app and no new package.
import { createServer, type IncomingMessage, type Server } from 'node:http';

export type MockGeminiOptions = { port: number; apiKey: string };

type Step = { type?: string; name?: string; content?: unknown; result?: { text?: string }[] };

const RICE = /rice|ሩዝ|ruuzii/i;
const ADD = /add|ጨምር|dabali/i;
const DELIVERY = /deliver|time|ማድረሻ|ሰዓት|yeroo|geejjib/i;
const CHECKOUT = /checkout|pay|ክፍያ|kaffal/i;
const ANSWER: Record<string, string> = { am: 'ያገኘሁት ይህ ነው።', om: 'Kunoo kan argadhe.', en: 'Here is what I found.' };

// 0.1 s of silence, 16 kHz mono 16-bit.
function silentWav(): string {
  const samples = 1600;
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + samples * 2, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(16_000, 24);
  wav.writeUInt32LE(32_000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(samples * 2, 40);
  return wav.toString('base64');
}

async function body(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

const text = (value: string) => ({ steps: [{ type: 'model_output', content: [{ type: 'text', text: value }] }] });
const call = (name: string, args: Record<string, unknown>) => ({ steps: [{ type: 'function_call', id: `call-${Date.now()}`, name, arguments: args }] });

/** The model's next step: a tool call while one is needed, then a short answer. */
function model(input: Step[], system: string) {
  const locale = /Amharic/.test(system) ? 'am' : /Oromoo \(Qubee\)/.test(system) ? 'om' : 'en';
  const user = input.find((step) => step.type === 'user_input');
  const said = String(user?.content ?? '').split('Shopper: ').at(-1) ?? '';
  const results = input.filter((step) => step.type === 'function_result');
  const last = results.at(-1);
  if (results.length === 0) {
    if (RICE.test(said)) return call('search_products', { query: said.match(RICE)![0] });
    if (DELIVERY.test(said)) return call('list_delivery_slots', {});
    if (CHECKOUT.test(said)) return call('go_to_checkout', {});
    return text(ANSWER[locale]);
  }
  if (ADD.test(said) && last?.name === 'search_products') {
    const products = (JSON.parse(last.result?.[0]?.text ?? '{}') as { products?: { id: number }[] }).products ?? [];
    if (products[0]) return call('add_to_cart', { productId: products[0].id, quantity: 2 });
  }
  return text(ANSWER[locale]);
}

export function startMockGemini(options: MockGeminiOptions): Promise<Server> {
  const queued = new Map<string, string[]>();

  const server = createServer(async (request, response) => {
    const send = (status: number, value: unknown) => {
      response.writeHead(status, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify(value));
    };
    const url = new URL(request.url ?? '/', 'http://localhost');
    try {
      // Control address for the tests: what the next recordings in a language "say", in order.
      if (request.method === 'POST' && url.pathname === '/control/say') {
        const { language, words } = JSON.parse(await body(request)) as { language: string; words: string[] };
        queued.set(language, [...words]);
        return send(200, { ok: true });
      }
      if (request.method !== 'POST' || url.pathname !== '/v1beta/interactions') return send(404, { error: 'not found' });
      if (request.headers['x-goog-api-key'] !== options.apiKey) return send(401, { error: 'bad key' });
      const payload = JSON.parse(await body(request)) as Record<string, unknown>;
      if (payload.store !== false) return send(400, { error: 'store must be false' });

      const config = payload.generation_config as { transcription_config?: { language_codes: string[] } } | undefined;
      if (config?.transcription_config) {
        const language = config.transcription_config.language_codes[0] ?? '';
        return send(200, text(queued.get(language)?.shift() ?? ''));
      }
      if (payload.response_format) {
        return send(200, { steps: [{ type: 'model_output', content: [{ type: 'audio', data: silentWav() }] }] });
      }
      return send(200, model(payload.input as Step[], String(payload.system_instruction ?? '')));
    } catch {
      return send(500, { error: 'stand-in failed' });
    }
  });
  return new Promise((resolve) => server.listen(options.port, '127.0.0.1', () => resolve(server)));
}
