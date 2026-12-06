import { pgEnum } from 'drizzle-orm/pg-core';
import { SIZE_UNITS } from '../../lib/units.ts';

// Relative imports with a `.ts` extension, no `@/` alias: the seed script runs
// these files directly with Node (see src/db/seed/cli.ts).

/** Same values as `routing.locales` (checked by src/db/schema/schema.test.ts). */
export const localeEnum = pgEnum('locale', ['am', 'om', 'en']);

export const sizeUnitEnum = pgEnum('size_unit', SIZE_UNITS);
