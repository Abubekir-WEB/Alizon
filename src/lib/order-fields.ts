// Length limits (in characters) for the guest checkout fields. The form, the
// server's check (src/server/checkout.ts) and the database constraints
// (src/db/schema/orders.ts) all use these. No imports: Node runs the schema
// directly for the seed script.

export const ORDER_FIELD_LIMITS = {
  name: { min: 2, max: 80 },
  /** Neighborhood (kebele) and directions; Jimma has few street names (DESIGN.md §5). */
  address: { min: 3, max: 200 },
  landmark: { min: 2, max: 120 },
  notes: { max: 300 },
} as const;

/** The most characters a typed phone number may have, with spaces and "+251" ("+251 911 234 567"). */
export const PHONE_INPUT_MAX_LENGTH = 30;
