import 'server-only';
import { randomBytes } from 'node:crypto';
import type { Locale } from 'next-intl';
import { getTranslations } from 'next-intl/server';
import { z } from 'zod';
import { cartChangeMessage } from '@/actions/add-to-cart';
import { routing } from '@/i18n/routing';
import { getPathname } from '@/i18n/pathname';
import type { CartLine } from '@/lib/cart-cookie';
import type { ReorderSummary } from '@/lib/reorder-summary';
import { reorder } from '@/server/buy-again';
import { addToCart, setCartQuantity } from '@/server/cart';
import { BudgetReached, pauseVoice } from './budget';
import { readConfirmation } from './confirm';
import { systemInstruction, toolDeclarations } from './definitions';
import { ProviderBusy, ProviderFailed, type VoiceLLMProvider } from './provider';
import { redactPersonalData } from './redact';
import { checkoutHref, runTool, type ToolOutcome, type VoiceAction, type VoiceContext } from './tools';

// One turn of the assistant (docs/milestone-8-plan.md §6), a server function
// like search and cart (CLAUDE.md): validated input, explicit context, a plain
// result; the route (src/app/api/assistant) saves the cookies it names.
//
// Decided here, never by the model: Yes and No to a waiting question, the
// taps on areas and times, removing personal data before anything reaches
// Gemini, and what a reply may contain.

export const MAX_TEXT = 300;
const MAX_HISTORY = 6;
const MAX_ROUNDS = 3;
const MAX_CALLS_PER_ROUND = 3;

const text = z.string().max(MAX_TEXT);
export const assistantInputSchema = z.strictObject({
  text: text.optional(),
  /** The last turns, as the widget shows them (only words: no tool data). */
  history: z.array(z.strictObject({ role: z.enum(['shopper', 'assistant']), text })).max(MAX_HISTORY).default([]),
  /** The question waiting for Yes or No, if any: a spoken or typed yes/no answers it. */
  pending: z.string().max(1000).optional(),
  /** A tap on Yes or No. */
  confirm: z.strictObject({ token: z.string().max(1000), answer: z.enum(['yes', 'no']) }).optional(),
  /** A tap on an area, a time, "Go to checkout" or "Contact the store" in the widget: runs that tool directly, without the model. */
  tap: z
    .discriminatedUnion('tool', [
      z.strictObject({ tool: z.literal('list_delivery_slots'), args: z.strictObject({ zoneId: z.int().positive() }) }),
      z.strictObject({ tool: z.literal('choose_delivery_slot'), args: z.strictObject({ slotId: z.int().positive() }) }),
      z.strictObject({ tool: z.literal('go_to_checkout'), args: z.strictObject({}) }),
      z.strictObject({ tool: z.literal('contact_store'), args: z.strictObject({}) }),
    ])
    .optional(),
  /** The time chosen earlier in this conversation. */
  chosenSlotId: z.int().positive().nullable().default(null),
});
export type AssistantInput = z.input<typeof assistantInputSchema>;

export type AssistantStatus = 'ok' | 'personal_data' | 'say_again' | 'busy' | 'budget' | 'failed' | 'invalid';

export type AssistantReply = {
  status: AssistantStatus;
  reply: string;
  actions: VoiceAction[];
  confirm?: { summary: string; token: string };
  /** Cookies for the route to save. */
  effects: { cart?: CartLine[]; zoneId?: number; reorder?: ReorderSummary };
  /** For logs: which tools ran (names only), and how many model calls. */
  tools: string[];
  modelCalls: number;
};

export type AssistantContext = Omit<VoiceContext, 'chosenSlotId'>;
export type AssistantDeps = {
  llm: VoiceLLMProvider;
  /** Counts one model request against the daily budget (budget.ts); throws when spent. */
  charge: () => Promise<void>;
};

// A random word in the instructions: a reply that contains it leaked them.
const CANARY = randomBytes(6).toString('hex');

const YES = new Set(['yes', 'yeah', 'yep', 'ok', 'okay', 'sure', 'አዎ', 'አዎን', 'እሺ', 'eeyyee', 'eeyye', 'tole', 'toleedha']);
const NO = new Set(['no', 'nope', 'cancel', 'አይ', 'አይደለም', 'የለም', 'lakki', 'miti', 'hin barbaadu']);

function yesOrNo(words: string): 'yes' | 'no' | null {
  const clean = words.toLowerCase().replace(/[\p{P}\p{S}]+/gu, ' ').replace(/\s+/g, ' ').trim();
  return YES.has(clean) ? 'yes' : NO.has(clean) ? 'no' : null;
}

export async function runAssistant(rawInput: unknown, context: AssistantContext, deps: AssistantDeps): Promise<AssistantReply> {
  const locale: Locale = z.enum(routing.locales).parse(context.locale);
  const t = await getTranslations({ locale, namespace: 'Voice' });
  const empty = { actions: [], effects: {}, tools: [], modelCalls: 0 };
  const parsed = assistantInputSchema.safeParse(rawInput);
  if (!parsed.success) return { status: 'invalid', reply: t('reply.sayAgain'), ...empty };
  const input = parsed.data;
  const voiceContext: VoiceContext = { ...context, locale, chosenSlotId: input.chosenSlotId };

  // Yes / No: a tap, or the words alone while a question waits.
  const spokenAnswer = input.pending && input.text ? yesOrNo(input.text) : null;
  const confirm = input.confirm ?? (spokenAnswer && input.pending ? { token: input.pending, answer: spokenAnswer } : null);
  if (confirm) return { ...(await applyConfirmation(confirm, voiceContext)), tools: [], modelCalls: 0 };

  if (input.tap) {
    const outcome = await runTool(input.tap.tool, input.tap.args, voiceContext);
    return { ...finish(outcome, await tapReply(input.tap.tool, outcome, locale)), tools: [input.tap.tool], modelCalls: 0 };
  }

  const words = input.text?.trim() ?? '';
  if (!words) return { status: 'say_again', reply: t('reply.sayAgain'), ...empty };
  if (redactPersonalData(words).removed) return { status: 'personal_data', reply: t('reply.personalData'), ...empty };

  const conversation = [
    ...input.history.map((turn) => `${turn.role === 'shopper' ? 'Shopper' : 'Assistant'}: ${redactPersonalData(turn.text).text}`),
    `Shopper: ${words}`,
  ].join('\n');
  const system = systemInstruction(locale, CANARY);
  const steps: unknown[] = [deps.llm.userInput(conversation)];
  const tools = toolDeclarations();
  const ran: string[] = [];
  const actions: VoiceAction[] = [];
  const effects: AssistantReply['effects'] = {};
  let modelCalls = 0;
  let replyText = '';

  try {
    for (let round = 0; round < MAX_ROUNDS; round++) {
      await deps.charge();
      modelCalls++;
      const answer = await deps.llm.generate({ system, input: steps, tools });
      steps.push(...answer.steps);
      if (answer.calls.length === 0) {
        replyText = answer.text;
        break;
      }
      let question: ToolOutcome['confirm'];
      for (const call of answer.calls.slice(0, MAX_CALLS_PER_ROUND)) {
        const outcome = await runTool(call.name, call.arguments, voiceContext);
        ran.push(call.name);
        actions.push(...outcome.actions);
        if (outcome.effects?.zoneId) {
          effects.zoneId = outcome.effects.zoneId;
          voiceContext.zoneId = String(outcome.effects.zoneId);
        }
        question ??= outcome.confirm;
        steps.push(deps.llm.toolResult(call, outcome.result));
      }
      // A question for the shopper ends the turn: its words are ours, with server prices.
      if (question) return { status: 'ok', reply: question.summary, actions, confirm: question, effects, tools: ran, modelCalls };
    }
  } catch (error) {
    const status = error instanceof ProviderBusy ? 'busy' : error instanceof BudgetReached ? 'budget' : 'failed';
    if (error instanceof ProviderBusy) pauseVoice();
    // Our own failures (database) go to the route's error log; only the provider's are answered here.
    if (status === 'failed' && !(error instanceof ProviderFailed)) throw error;
    return { status, reply: t(`errors.${status}`), actions: [], effects: {}, tools: ran, modelCalls };
  }

  return { status: 'ok', reply: safeReply(replyText, system) || t(actions.length > 0 ? 'reply.done' : 'reply.sayAgain'), actions, effects, tools: ran, modelCalls };
}

/**
 * The model's words as the shopper may see and hear them: no leaked
 * instructions (the canary or one of their lines), no personal data, short.
 */
export function safeReply(reply: string, system: string): string {
  const lower = reply.toLowerCase();
  const leaked =
    lower.includes(CANARY) || system.split('\n').some((line) => line.length > 30 && lower.includes(line.slice(0, 40).toLowerCase()));
  if (leaked) return '';
  return redactPersonalData(reply.replace(/[*_#`>]+/g, '').trim()).text.slice(0, MAX_TEXT);
}

function finish(outcome: ToolOutcome, reply: string): Omit<AssistantReply, 'tools' | 'modelCalls'> {
  return {
    status: 'ok',
    reply: outcome.confirm?.summary ?? reply,
    actions: outcome.actions,
    ...(outcome.confirm && { confirm: outcome.confirm }),
    effects: outcome.effects?.zoneId ? { zoneId: outcome.effects.zoneId } : {},
  };
}

async function tapReply(tool: string, outcome: ToolOutcome, locale: Locale): Promise<string> {
  const t = await getTranslations({ locale, namespace: 'Voice' });
  const action = outcome.actions[0];
  if (action?.type === 'slots') return action.slots.length > 0 ? t('reply.pickTime') : t('reply.noTimes');
  if (action?.type === 'slot') return t('reply.timeChosen', { time: action.slot.label });
  if (action?.type === 'zones') return t('reply.pickArea');
  if (action?.type === 'contact') return t('reply.contact');
  if (tool === 'go_to_checkout') return t('reply.cartEmpty');
  return t('reply.sayAgain');
}

async function applyConfirmation(
  confirm: { token: string; answer: 'yes' | 'no' },
  context: VoiceContext,
): Promise<Omit<AssistantReply, 'tools' | 'modelCalls'>> {
  const { locale } = context;
  const t = await getTranslations({ locale, namespace: 'Voice' });
  const none = { actions: [], effects: {} };
  const action = readConfirmation(confirm.token, context.sessionKey);
  if (!action) return { status: 'invalid', reply: t('reply.expired'), ...none };
  if (confirm.answer === 'no') return { status: 'ok', reply: t('reply.cancelled'), ...none };

  if (action.type === 'reorder') {
    const done = await reorder({ number: action.number }, { orderAccess: context.orderAccess, cart: context.cart, locale });
    if (done.status !== 'done') return { status: 'ok', reply: t('reply.noPastOrder'), ...none };
    // The cart page then says what went in, what didn't, and which prices changed.
    return {
      status: 'ok',
      reply: t('reply.reordered', { count: done.summary.added }),
      actions: [{ type: 'navigate', href: getPathname({ href: '/cart', locale }) }],
      effects: { cart: done.cart, reorder: done.summary },
    };
  }
  if (action.type === 'checkout') {
    return { status: 'ok', reply: t('reply.toCheckout'), actions: [{ type: 'navigate', href: checkoutHref(locale, action.slotId) }], effects: {} };
  }
  const cartContext = { cart: context.cart, locale };
  const result =
    action.type === 'add'
      ? await addToCart({ productId: action.productId, quantity: action.quantity }, cartContext)
      : await setCartQuantity({ productId: action.productId, quantity: action.quantity }, cartContext);
  const changed = result.status === 'added' || result.status === 'updated' || result.status === 'limited' || result.status === 'removed';
  const feedback = await getTranslations({ locale, namespace: 'CartFeedback' });
  return {
    status: 'ok',
    reply: result.status === 'removed' ? t('reply.removed') : cartChangeMessage(feedback, result),
    actions: changed ? [{ type: 'cart-changed' }] : [],
    effects: changed ? { cart: result.cart } : {},
  };
}
