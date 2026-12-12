import 'server-only';
import type { ChooseZoneResult } from '@/server/delivery';
import { firstValue, type Query } from './answer-query';

// The answer of "Find" and the area buttons on the checkout page, carried in
// the page's address (codes and area ids only, never what the shopper typed):
// chooseDeliveryZoneAction always opens the checkout page again.

export type AreaAnswer =
  | { status: 'not_found' | 'unavailable' | 'invalid' | 'failed' }
  /** The neighborhood is in these areas: the page lists only them. */
  | { status: 'several'; zoneIds: number[] }
  /** The area chosen before (its cookie) is no longer served; the page finds this itself. */
  | { status: 'gone' }
  /** "Choose another area" (no delivery times left for this one): the list of areas opens. */
  | { status: 'change' };

/** More would be a strange neighborhood name; the rest are left out. */
const MAX_AREAS = 20;

/** The answer as query parameters of the checkout page; none once an area is chosen. */
export function areaAnswerQuery(result: ChooseZoneResult | { status: 'failed' }): Record<string, string> {
  switch (result.status) {
    case 'chosen':
      return {};
    case 'several':
      return {
        area: 'several',
        areas: result.zones
          .slice(0, MAX_AREAS)
          .map((zone) => zone.id)
          .join('.'),
      };
    default:
      return { area: result.status };
  }
}

/** Reads areaAnswerQuery() back; null when the address has no (valid) answer. */
export function areaAnswerFromQuery(query: Query): AreaAnswer | null {
  const code = firstValue(query.area);
  switch (code) {
    case 'several': {
      const zoneIds = (firstValue(query.areas) ?? '')
        .split('.')
        .slice(0, MAX_AREAS)
        .map(Number)
        .filter((id) => Number.isSafeInteger(id) && id > 0);
      return zoneIds.length > 0 ? { status: 'several', zoneIds } : null;
    }
    case 'not_found':
    case 'unavailable':
    case 'invalid':
    case 'failed':
    case 'change':
      return { status: code };
    default:
      return null;
  }
}
