import { describe, expect, it } from 'vitest';
import { systemInstruction, TOOL_SCHEMAS, toolDeclarations } from './definitions';

describe('assistant tools', () => {
  it('are exactly the twelve planned tools: no order tracking, payment or admin tool', () => {
    expect(toolDeclarations().map((tool) => tool.name)).toEqual([
      'search_products',
      'add_to_cart',
      'update_cart_quantity',
      'show_cart',
      'list_delivery_zones',
      'list_delivery_slots',
      'choose_delivery_slot',
      'go_to_checkout',
      'start_tour',
      'switch_language',
      'contact_store',
      'reorder_last_order',
    ]);
    for (const tool of toolDeclarations()) {
      expect(tool.description.length).toBeGreaterThan(10);
      expect(JSON.stringify(tool.parameters)).not.toMatch(/\$schema|additionalProperties|price|total|paid|phone|order/i);
    }
  });

  it('check arguments strictly', () => {
    const add = TOOL_SCHEMAS.add_to_cart;
    expect(add.safeParse({ productId: 3, quantity: 2 }).success).toBe(true);
    for (const bad of [
      { productId: 3, quantity: 0 },
      { productId: 3, quantity: 21 },
      { productId: 3, quantity: 1.5 },
      { productId: 'abc', quantity: 1 },
      { productId: -1, quantity: 1 },
      { productId: 3, quantity: 1, priceSantim: 1 },
    ]) {
      expect(add.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
    expect(TOOL_SCHEMAS.update_cart_quantity.safeParse({ productId: 3, quantity: 0 }).success).toBe(true);
    expect(TOOL_SCHEMAS.switch_language.safeParse({ locale: 'fr' }).success).toBe(false);
    expect(TOOL_SCHEMAS.search_products.safeParse({ query: 'x'.repeat(81) }).success).toBe(false);
  });

  it('instruct the model in the shopper language and with the marker', () => {
    expect(systemInstruction('om', 'zz99')).toContain('Afaan Oromoo');
    expect(systemInstruction('am', 'zz99')).toContain('Amharic');
    expect(systemInstruction('en', 'zz99')).toContain('zz99');
  });
});
