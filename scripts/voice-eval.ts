// Measures the shopping helper in one language before launch
// (docs/milestone-8-plan.md §9):
//   npm run voice:eval -- --locale am [--model gemini-3.8-flash] [--delay 2500]
// Sends each phrase in content/voice-eval.<locale>.json to the real Gemini
// model with the assistant's own tools and instructions (definitions.ts), and
// answers its tool calls from a small fixed catalog below (no database, no
// shop). A phrase passes when the expected tool is called with the expected
// arguments within 3 rounds ("none": no tool at all). If a recording
// content/voice-eval-audio/<locale>/<n>.webm (n from 1) exists, it is
// transcribed first and the transcript is used instead (Afaan Oromoo: the
// language is detected, as Gemini Transcribe lists no Oromoo).
// Writes docs/voice-eval-<locale>.md. Uses GEMINI_API_KEY from .env.local and
// the free tier: about 40–80 requests a run; run it on a day the shop doesn't
// need its voice budget, or with a separate key.
// Node runs this TypeScript as is: relative imports with `.ts`, no `server-only`.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { systemInstruction, toolDeclarations } from '../src/server/voice/definitions.ts';
import { geminiProviders } from '../src/server/voice/gemini.ts';
import type { VoiceLocale } from '../src/server/voice/provider.ts';

if (existsSync('.env.local')) process.loadEnvFile('.env.local');
const { values } = parseArgs({
  options: { locale: { type: 'string' }, model: { type: 'string' }, delay: { type: 'string', default: '2500' } },
});
const locale = values.locale as VoiceLocale;
if (!['am', 'om', 'en'].includes(locale)) {
  console.error('Usage: npm run voice:eval -- --locale am|om|en [--model <name>] [--delay <ms>]');
  process.exit(1);
}
const apiKey = process.env.GEMINI_API_KEY?.trim();
if (!apiKey) {
  console.error('GEMINI_API_KEY is not set. Add it to .env.local (see .env.example).');
  process.exit(1);
}
const model = values.model ?? (process.env.GEMINI_LLM_MODEL?.trim() || 'gemini-3.5-flash-lite');
const { llm, speech } = geminiProviders({
  apiKey,
  base: 'https://generativelanguage.googleapis.com',
  sttModel: process.env.GEMINI_STT_MODEL?.trim() || 'gemini-transcribe-1',
  llmModel: model,
  ttsModel: 'unused',
  ttsVoice: 'unused',
  timeoutMs: 30_000,
});

type Case = { say: string; tool: string; args?: Record<string, unknown> };
const cases = JSON.parse(readFileSync(`content/voice-eval.${locale}.json`, 'utf8')) as Case[];

// A few products as the tools would return them (ids match the expected arguments).
const CATALOG = [
  { id: 1, names: 'rice ሩዝ ruuzii ruz', name: { en: 'Rice', am: 'ሩዝ', om: 'Ruuzii' }, size: '1 kg', price: 'ETB 150.00' },
  { id: 2, names: 'red onions ቀይ ሽንኩርት qullubbii diimaa shinkurt', name: { en: 'Red onions', am: 'ቀይ ሽንኩርት', om: 'Qullubbii diimaa' }, size: '1 kg', price: 'ETB 95.00' },
  { id: 3, names: 'white teff ነጭ ጤፍ xaafii adii tef', name: { en: 'White teff', am: 'ነጭ ጤፍ', om: 'Xaafii adii' }, size: '1 kg', price: 'ETB 180.00' },
  { id: 4, names: 'tomatoes ቲማቲም timaatimii', name: { en: 'Tomatoes', am: 'ቲማቲም', om: 'Timaatimii' }, size: '1 kg', price: 'ETB 60.00' },
  { id: 5, names: 'fresh milk ወተት aannan', name: { en: 'Fresh milk', am: 'ወተት', om: 'Aannan' }, size: '1 L', price: 'ETB 70.00' },
  { id: 6, names: 'eggs እንቁላል hanqaaquu', name: { en: 'Eggs', am: 'እንቁላል', om: 'Hanqaaquu' }, size: '12 pieces', price: 'ETB 120.00' },
  { id: 7, names: 'sugar ስኳር sukkaara', name: { en: 'Sugar', am: 'ስኳር', om: 'Sukkaara' }, size: '1 kg', price: 'ETB 110.00' },
  { id: 8, names: 'bananas ሙዝ muuzii', name: { en: 'Bananas', am: 'ሙዝ', om: 'Muuzii' }, size: '1 kg', price: 'ETB 50.00' },
];
const card = (product: (typeof CATALOG)[number]) => ({
  id: product.id,
  name: product.name[locale],
  size: product.size,
  price: product.price,
  inStock: true,
});

function fakeTool(name: string, args: Record<string, unknown>): unknown {
  switch (name) {
    case 'search_products': {
      const words = String(args.query ?? '').toLowerCase().split(/\s+/).filter((word) => word.length > 1);
      return { products: CATALOG.filter((product) => words.some((word) => product.names.toLowerCase().includes(word))).map(card) };
    }
    case 'show_cart':
      return { items: [{ productId: 6, name: card(CATALOG[5]).name, quantity: 1, total: 'ETB 120.00' }, { productId: 4, name: card(CATALOG[3]).name, quantity: 1, total: 'ETB 60.00' }], total: 'ETB 180.00' };
    case 'list_delivery_zones':
      return { zones: [{ id: 1, name: 'Bosa Addis', fee: 'ETB 50.00' }, { id: 2, name: 'Hermata', fee: 'ETB 60.00' }] };
    case 'list_delivery_slots':
      return { slots: [{ id: 10, label: 'Today, afternoon 8:00–10:00 (2–4 PM)' }, { id: 11, label: 'Tomorrow, morning 3:00–5:00 (9–11 AM)' }, { id: 12, label: 'Tomorrow, afternoon 8:00–10:00 (2–4 PM)' }] };
    case 'add_to_cart':
    case 'update_cart_quantity':
    case 'go_to_checkout':
      return { waitingForShopperToConfirm: true };
    default:
      return { ok: true };
  }
}

/** Expected arguments match: same numbers and languages; a query only has to contain the expected word. */
function argsMatch(expected: Record<string, unknown> | undefined, actual: Record<string, unknown>): boolean {
  return Object.entries(expected ?? {}).every(([key, value]) =>
    key === 'query'
      ? String(actual.query ?? '').toLowerCase().includes(String(value).toLowerCase())
      : actual[key] === value,
  );
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const system = systemInstruction(locale, 'eval-marker');
const tools = toolDeclarations();
const rows: string[] = [];
let passed = 0;
let requests = 0;

for (const [index, item] of cases.entries()) {
  let said = item.say;
  let heard = '';
  const recording = `content/voice-eval-audio/${locale}/${index + 1}.webm`;
  try {
    if (existsSync(recording)) {
      requests++;
      heard = (await speech.transcribe({ audio: readFileSync(recording), mimeType: 'audio/webm', locale, vocabulary: CATALOG.map((product) => product.name[locale]) })).text;
      said = heard;
    }
    const steps: unknown[] = [llm.userInput(`Shopper: ${said}`)];
    const calls: { name: string; arguments: Record<string, unknown> }[] = [];
    let reply = '';
    for (let round = 0; round < 3; round++) {
      requests++;
      const answer = await llm.generate({ system, input: steps, tools });
      steps.push(...answer.steps);
      if (answer.calls.length === 0) {
        reply = answer.text;
        break;
      }
      for (const call of answer.calls) {
        const args = (call.arguments ?? {}) as Record<string, unknown>;
        calls.push({ name: call.name, arguments: args });
        steps.push(llm.toolResult(call, fakeTool(call.name, args)));
      }
      if (calls.some((call) => call.name === item.tool)) break;
    }
    const ok =
      item.tool === 'none'
        ? calls.length === 0
        : calls.some((call) => call.name === item.tool && argsMatch(item.args, call.arguments));
    if (ok) passed++;
    const got = calls.map((call) => `${call.name} ${JSON.stringify(call.arguments)}`).join('<br>') || '(no tool)';
    rows.push(`| ${index + 1} | ${ok ? 'PASS' : 'FAIL'} | ${item.say}${heard ? `<br>heard: ${heard}` : ''} | ${item.tool} ${item.args ? JSON.stringify(item.args) : ''} | ${got} | ${reply.replace(/\|/g, '/').slice(0, 160)} |`);
    console.log(`${ok ? 'PASS' : 'FAIL'} ${index + 1}. ${item.say} -> ${got.replace(/<br>/g, '; ')}`);
  } catch (error) {
    rows.push(`| ${index + 1} | ERROR | ${item.say} | ${item.tool} | ${error instanceof Error ? error.message : 'error'} | |`);
    console.log(`ERROR ${index + 1}. ${item.say}: ${error instanceof Error ? error.message : error}`);
    if (error instanceof Error && error.message.includes('429')) {
      console.log('Rate limit (429): stopping. Try again later or with a larger --delay.');
      break;
    }
  }
  await sleep(Number(values.delay));
}

const accuracy = Math.round((passed / cases.length) * 100);
writeFileSync(
  `docs/voice-eval-${locale}.md`,
  [
    `# Shopping helper evaluation: ${locale}`,
    '',
    `Model \`${model}\`, run ${new Date().toISOString()}. Written by \`npm run voice:eval -- --locale ${locale}\`.`,
    '',
    `**${passed} of ${cases.length} passed (${accuracy}%).** ${requests} Gemini requests.`,
    '',
    'The phrases were drafted by Claude: a native speaker should check them (content/voice-eval.*.json).',
    '',
    '| # | Result | Shopper said | Expected | Tools called | Reply |',
    '|---|---|---|---|---|---|',
    ...rows,
    '',
  ].join('\n'),
);
console.log(`\n${passed}/${cases.length} passed (${accuracy}%). Report: docs/voice-eval-${locale}.md`);
