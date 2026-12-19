import { sql } from 'drizzle-orm';
import { check, index, integer, pgTable, primaryKey, text } from 'drizzle-orm/pg-core';
import { MAX_LINE_QUANTITY } from '../../lib/cart-cookie.ts';
import { products } from './catalog.ts';
import { timestamps } from './columns.ts';

// Saved lists ("my weekly basket", Milestone 8.6). A list belongs to a phone
// proved with an order number ("Show my past orders"), stored only as a keyed
// hash of that phone: the table holds no phone numbers. Ids are random
// (128 bits), so a list can't be guessed; every read also checks the owner.
// At most 5 lists of 50 products per owner (src/server/lists.ts).

export const savedLists = pgTable(
  'saved_lists',
  {
    /** Random, base64url (src/server/lists.ts). */
    id: text('id').primaryKey(),
    /** keyedHash('list-owner', phone). */
    ownerKey: text('owner_key').notNull(),
    name: text('name').notNull(),
    ...timestamps,
  },
  (t) => [
    index('saved_lists_owner_idx').on(t.ownerKey),
    check('saved_lists_name_length', sql`char_length(${t.name}) BETWEEN 1 AND 60`),
  ],
);

export const savedListItems = pgTable(
  'saved_list_items',
  {
    listId: text('list_id')
      .notNull()
      .references(() => savedLists.id, { onDelete: 'cascade' }),
    // A product taken out of the database leaves the lists with it (products are normally only deactivated).
    productId: integer('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    quantity: integer('quantity').notNull(),
    ...timestamps,
  },
  (t) => [
    primaryKey({ columns: [t.listId, t.productId] }),
    check('saved_list_items_quantity_range', sql`${t.quantity} BETWEEN 1 AND ${sql.raw(String(MAX_LINE_QUANTITY))}`),
  ],
);
