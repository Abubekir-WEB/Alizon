import 'server-only';
import type { Locale } from 'next-intl';
import { getTranslations } from 'next-intl/server';
import { deliveryDayText, deliveryTimeText } from '@/i18n/delivery-text';
import { getPathname } from '@/i18n/pathname';
import { localDate } from '@/lib/addis-time';
import type { CartLine } from '@/lib/cart-cookie';
import { formatEtb, lineTotalSantim } from '@/lib/money';
import { sizeLabel } from '@/lib/units';
import { getCart } from '@/server/cart';
import { listProductFacts, type ProductCard, searchProducts } from '@/server/catalog';
import { describeReorder, latestGrantedOrder, reorder } from '@/server/buy-again';
import { browseProducts, type Filters, NO_FILTERS } from '@/lib/product-filters';
import type { z } from 'zod';
import { getStoreContact } from '@/server/shop-contact';
import { chooseDeliveryZone, type DeliveryZone, getDeliveryOptions, listDeliveryZones } from '@/server/delivery';
import { signConfirmation } from './confirm';
import { TOOL_SCHEMAS, type ToolName } from './definitions';

// The assistant's tools (docs/milestone-8-plan.md §6): thin wrappers over the
// same server functions as the shop's pages, with the same checks. Nothing
// here places an order, takes a payment, reads an order, sets a price or
// touches the admin: there is no tool for it. Cart changes and checkout only
// make a question for the shopper (confirm.ts); `effects` are the cookies the
// route saves (the chosen delivery area).

export type VoiceContext = {
  locale: Locale;
  cart: CartLine[];
  /** The delivery-area cookie, unchecked. */
  zoneId?: string;
  /** Random id of this browser's voice session (cookie), for confirmations. */
  sessionKey: string;
  /** The delivery time chosen earlier in this conversation (from the browser, checked again at checkout). */
  chosenSlotId: number | null;
  /** The orders this browser may see (cookie), unchecked: for "order my last order again". */
  orderAccess?: string;
};

export type VoiceProduct = { id: number; name: string; size: string; price: string; inStock: boolean; href: string };
export type VoiceSlot = { id: number; label: string };

/** What the widget shows or does (never decided by the model's words alone). */
export type VoiceAction =
  | { type: 'products'; products: VoiceProduct[] }
  | { type: 'zones'; zones: { id: number; name: string; fee: string }[] }
  | { type: 'slots'; slots: VoiceSlot[] }
  | { type: 'slot'; slot: VoiceSlot }
  | { type: 'navigate'; href: string }
  | { type: 'cart-changed' }
  | { type: 'language'; locale: Locale }
  | { type: 'tour' }
  | { type: 'contact'; phone: string | null; telegram: string | null };

export type ToolOutcome = {
  /** Sent back to the model as the tool's result (data, never instructions). */
  result: unknown;
  actions: VoiceAction[];
  confirm?: { summary: string; token: string };
  effects?: { zoneId?: number };
};

const MAX_PRODUCTS = 5;
const MAX_SLOTS = 8;

/** Runs one tool call. Unknown tools and arguments that fail the schema change nothing. */
export async function runTool(name: string, args: unknown, context: VoiceContext): Promise<ToolOutcome> {
  if (!Object.hasOwn(TOOL_SCHEMAS, name)) return refused('unknown_tool');
  const parsed = TOOL_SCHEMAS[name as ToolName].safeParse(args ?? {});
  if (!parsed.success) return refused('invalid_arguments');
  const input = parsed.data as Record<string, unknown>;
  const { locale } = context;

  switch (name as ToolName) {
    case 'search_products':
      return search(input as SearchInput, locale);
    case 'add_to_cart':
    case 'update_cart_quantity':
      return askCartChange(name === 'add_to_cart' ? 'add' : 'set', Number(input.productId), Number(input.quantity), context);
    case 'show_cart':
      return showCart(context);
    case 'list_delivery_zones':
      return zonesOutcome(await listDeliveryZones({}, { locale }));
    case 'list_delivery_slots':
      return listSlots(input.zoneId as number | undefined, context);
    case 'choose_delivery_slot':
      return chooseSlot(Number(input.slotId), context);
    case 'go_to_checkout':
      return askCheckout(context);
    case 'start_tour':
      return { result: { started: true }, actions: [{ type: 'tour' }] };
    case 'switch_language':
      return { result: { switched: input.locale }, actions: [{ type: 'language', locale: input.locale as Locale }] };
    case 'contact_store':
      return contact();
    case 'reorder_last_order':
      return askReorder(context);
  }
}

function refused(error: string): ToolOutcome {
  return { result: { error }, actions: [] };
}

async function voiceProduct(card: ProductCard, locale: Locale): Promise<VoiceProduct> {
  const t = await getTranslations({ locale, namespace: 'Size' });
  const { key, amount } = sizeLabel(card.sizeValue, card.sizeUnit);
  return {
    id: card.id,
    name: card.name,
    size: t(key, { amount }),
    price: formatEtb(card.priceSantim),
    inStock: card.inStock,
    href: getPathname({ href: `/products/${card.slug}`, locale }),
  };
}

type SearchInput = z.infer<(typeof TOOL_SCHEMAS)['search_products']>;
const VOICE_SORTS = { cheapest: 'price_asc', most_expensive: 'price_desc', best_selling: 'best', newest: 'new' } as const;

/** The search's filters and sort, as the shop's own filter rules read them (src/lib/product-filters.ts). */
function voiceFilters(input: SearchInput): Filters | null {
  const filters: Filters = {
    ...NO_FILTERS,
    sort: input.sort ? VOICE_SORTS[input.sort] : null,
    stock: input.inStock === true,
    organic: input.organic === true,
    local: input.local === true,
    max: input.maxBirr ? input.maxBirr * 100 : null,
    show: MAX_PRODUCTS,
  };
  return filters.sort || filters.stock || filters.organic || filters.local || filters.max ? filters : null;
}

/** The same choices in the search page's address (?sort=&stock=1&max=<birr>…). */
function searchQuery(input: SearchInput): Record<string, string> {
  return {
    q: input.query,
    ...(input.sort && { sort: VOICE_SORTS[input.sort] }),
    ...(input.inStock && { stock: '1' }),
    ...(input.organic && { organic: '1' }),
    ...(input.local && { local: '1' }),
    ...(input.maxBirr && { max: String(input.maxBirr) }),
  };
}

/**
 * Every word must match, like the search page; when nothing does ("2 kilo
 * rice"), the products matching any one word are offered as the closest.
 * Filters and sort ("cheapest organic rice under 200 birr") work as on the search page.
 */
async function search(input: SearchInput, locale: Locale): Promise<ToolOutcome> {
  const { query } = input;
  let cards = (await searchProducts({ query }, { locale })).products;
  let closest = false;
  if (cards.length === 0) {
    const words = query.split(/\s+/).filter((word) => word.length > 1 && !/^\d+$/.test(word)).slice(0, 4);
    const found = await Promise.all(words.map((word) => searchProducts({ query: word }, { locale })));
    const seen = new Set<number>();
    cards = found.flatMap((result) => result.products).filter((card) => !seen.has(card.id) && seen.add(card.id));
    closest = cards.length > 0;
  }
  const filters = voiceFilters(input);
  if (filters && cards.length > 0) {
    const facts = new Map((await listProductFacts()).map((fact) => [fact.id, fact]));
    cards = browseProducts(cards, facts, filters).shown;
  }
  const products = await Promise.all(cards.slice(0, MAX_PRODUCTS).map((card) => voiceProduct(card, locale)));
  return {
    result: { closestMatches: closest, products: products.map((product) => ({ ...product, href: undefined })) },
    actions: products.length > 0 ? [{ type: 'products', products }] : [{ type: 'navigate', href: getPathname({ href: { pathname: '/search', query: searchQuery(input) }, locale }) }],
  };
}

/** The question before a cart change, with the server's price of the moment. */
async function askCartChange(type: 'add' | 'set', productId: number, quantity: number, context: VoiceContext): Promise<ToolOutcome> {
  const { locale } = context;
  const t = await getTranslations({ locale, namespace: 'Voice' });
  const [line] = (await getCart({}, { cart: [{ productId, quantity: Math.max(quantity, 1) }], locale })).lines;
  if (!line || line.issue === 'unavailable') return refused('product_not_found');
  if (type === 'add' && line.quantity === 0) return refused('out_of_stock');
  const inCart = context.cart.find((item) => item.productId === productId)?.quantity ?? 0;
  if (type === 'set' && inCart === 0 && quantity === 0) return refused('not_in_cart');

  const name = line.name;
  const summary =
    type === 'set' && quantity === 0
      ? t('confirm.remove', { name })
      : t(type === 'add' ? 'confirm.add' : 'confirm.set', {
          quantity,
          name,
          price: formatEtb(lineTotalSantim(line.unitPriceSantim, quantity)),
        });
  return {
    result: { waitingForShopperToConfirm: true },
    actions: [],
    confirm: { summary, token: signConfirmation({ type, productId, quantity }, context.sessionKey) },
  };
}

/**
 * "Order my last order again": the most recent order this browser may see, at
 * today's prices. The model learns only how many products would go in and the
 * names of those that can't; the Yes runs it again (assistant.ts).
 */
async function askReorder(context: VoiceContext): Promise<ToolOutcome> {
  const { locale } = context;
  const number = await latestGrantedOrder(context);
  const preview = number ? await reorder({ number }, context) : null;
  if (!number || !preview || preview.status !== 'done') return refused('no_past_order');
  const notice = await describeReorder(preview.summary, locale);
  const t = await getTranslations({ locale, namespace: 'Voice' });
  if (preview.summary.added === 0) return { result: { nothingCanBeAdded: true, unavailable: notice.unavailable }, actions: [] };
  return {
    result: { waitingForShopperToConfirm: true, products: preview.summary.added, unavailable: notice.unavailable },
    actions: [],
    confirm: {
      summary: t('confirm.reorder', { count: preview.summary.added }),
      token: signConfirmation({ type: 'reorder', number }, context.sessionKey),
    },
  };
}

async function showCart(context: VoiceContext): Promise<ToolOutcome> {
  const { locale } = context;
  const cart = await getCart({}, { cart: context.cart, locale, zoneId: context.zoneId });
  return {
    result: {
      items: cart.lines.map((line) => ({ productId: line.productId, name: line.name, quantity: line.quantity, total: formatEtb(line.lineTotalSantim) })),
      subtotal: formatEtb(cart.subtotalSantim),
      deliveryFee: cart.zone ? formatEtb(cart.deliveryFeeSantim) : null,
      total: formatEtb(cart.totalSantim),
    },
    actions: [{ type: 'navigate', href: getPathname({ href: '/cart', locale }) }],
  };
}

function zonesOutcome(zones: DeliveryZone[], extra: Record<string, unknown> = {}): ToolOutcome {
  const list = zones.map((zone) => ({ id: zone.id, name: zone.name, fee: formatEtb(zone.feeSantim) }));
  return { result: { ...extra, zones: list }, actions: [{ type: 'zones', zones: list }] };
}

async function zoneSlots(zoneId: number, locale: Locale): Promise<VoiceSlot[] | null> {
  const options = await getDeliveryOptions({ zoneId }, { locale });
  if (!options) return null;
  const t = await getTranslations({ locale, namespace: 'Delivery' });
  const today = localDate(new Date());
  return options.slots.map((slot) => ({
    id: slot.id,
    label: `${deliveryDayText(t, locale, slot.date, today)}, ${deliveryTimeText(t, locale, slot)}`,
  }));
}

/** The times in an area: the given one (now the shopper's area), else the one chosen before. */
async function listSlots(zoneId: number | undefined, context: VoiceContext): Promise<ToolOutcome> {
  const { locale } = context;
  let effects: ToolOutcome['effects'];
  let area = Number(context.zoneId) || undefined;
  if (zoneId !== undefined) {
    const chosen = await chooseDeliveryZone({ zoneId }, { locale });
    if (chosen.status !== 'chosen') return refused('area_not_served');
    area = chosen.zone.id;
    effects = { zoneId: area };
  }
  if (!area) return zonesOutcome(await listDeliveryZones({}, { locale }), { chooseAreaFirst: true });
  const slots = await zoneSlots(area, locale);
  if (!slots) return zonesOutcome(await listDeliveryZones({}, { locale }), { chooseAreaFirst: true });
  return {
    result: { slots: slots.slice(0, MAX_SLOTS), noTimesLeft: slots.length === 0 },
    actions: [{ type: 'slots', slots }],
    effects,
  };
}

/** Only a time the area can still get; it is reserved when the order is placed, as on the checkout page. */
async function chooseSlot(slotId: number, context: VoiceContext): Promise<ToolOutcome> {
  const area = Number(context.zoneId) || undefined;
  if (!area) return zonesOutcome(await listDeliveryZones({}, { locale: context.locale }), { chooseAreaFirst: true });
  const slot = (await zoneSlots(area, context.locale))?.find((candidate) => candidate.id === slotId);
  if (!slot) return refused('time_not_available');
  return { result: { chosen: slot.label }, actions: [{ type: 'slot', slot }] };
}

async function askCheckout(context: VoiceContext): Promise<ToolOutcome> {
  const { locale } = context;
  const cart = await getCart({}, { cart: context.cart, locale, zoneId: context.zoneId });
  if (!cart.canCheckout) return refused('cart_empty');
  const t = await getTranslations({ locale, namespace: 'Voice' });
  return {
    result: { waitingForShopperToConfirm: true },
    actions: [],
    confirm: {
      summary: t('confirm.checkout', { total: formatEtb(cart.totalSantim) }),
      token: signConfirmation({ type: 'checkout', slotId: context.chosenSlotId }, context.sessionKey),
    },
  };
}

async function contact(): Promise<ToolOutcome> {
  const { phone, telegram } = await getStoreContact();
  // The model only learns whether there is a way; the number itself is shown on screen, not sent to Gemini.
  return { result: { phone: phone !== null, telegram: telegram !== null }, actions: [{ type: 'contact', phone, telegram }] };
}

/** The checkout page with the chosen time ticked (checked again there: only times still offered exist). */
export function checkoutHref(locale: Locale, slotId: number | null): string {
  return getPathname({ href: slotId ? { pathname: '/checkout', query: { slot: String(slotId) } } : '/checkout', locale });
}
