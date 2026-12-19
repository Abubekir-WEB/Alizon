'use server';

import {
  deleteSlotTemplate,
  makeSlotsNow,
  saveSlot,
  saveSlotTemplate,
  saveZone,
} from '@/server/admin/delivery';
import { formLocale, formText } from '../request';
import { adminRedirect, attemptAdminWork, fieldErrorQuery } from './session';

// The delivery area, delivery time and weekly time forms: thin wrappers around
// src/server/admin/delivery.ts, which checks the owner's role, locks rows and
// audits each change. Answers are the page again with codes in its address
// (post/redirect/get), keeping what was typed after a refused save.

/** What was typed, kept in the address after a refused save (`v_<field>`); ticked areas as `v_zones=1,4`. */
function typedValues(formData: FormData, fields: readonly string[], checkboxes: readonly string[]): Record<string, string> {
  const values: Record<string, string> = {};
  for (const field of fields) values[`v_${field}`] = formText(formData, field).slice(0, 600);
  for (const box of checkboxes) values[`v_${box}`] = formText(formData, box) === 'on' ? 'on' : 'off';
  const zones = zoneIds(formData);
  if (formData.has('zonesShown')) values.v_zones = zones.filter((id) => /^\d{1,10}$/.test(id)).join(',');
  return values;
}

function zoneIds(formData: FormData): string[] {
  return formData
    .getAll('zoneIds')
    .filter((value): value is string => typeof value === 'string')
    .slice(0, 200);
}

const ZONE_FIELDS = [
  'slug',
  'nameEn',
  'nameAm',
  'nameOm',
  'neighborhoodsEn',
  'neighborhoodsAm',
  'neighborhoodsOm',
  'fee',
  'minimumOrder',
  'freeDelivery',
  'aliases',
  'notes',
  'sortOrder',
] as const;
const ZONE_CHECKBOXES = ['active', 'reviewedAm', 'reviewedOm'] as const;

export async function saveZoneAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const id = formText(formData, 'id');
  const input = Object.fromEntries(ZONE_FIELDS.map((field) => [field, formText(formData, field)]));
  const result = await attemptAdminWork(locale, 'saveZoneAction', (context) =>
    saveZone(
      {
        ...input,
        id: id || undefined,
        isActive: formText(formData, 'active') === 'on',
        reviewedAm: formText(formData, 'reviewedAm') === 'on',
        reviewedOm: formText(formData, 'reviewedOm') === 'on',
      },
      context,
    ),
  );
  if (result.status === 'saved') adminRedirect(locale, '/admin/zones', { done: id ? 'saved' : 'created' });
  adminRedirect(locale, '/admin/zones', {
    form: id ? `edit-${id}` : 'new',
    ...(result.status === 'invalid' ? fieldErrorQuery(result.fieldErrors) : { problem: result.status }),
    ...typedValues(formData, ZONE_FIELDS, ZONE_CHECKBOXES),
  });
}

const SLOT_FIELDS = ['date', 'startTime', 'endTime', 'capacity', 'cutoffMinutes'] as const;

export async function saveSlotAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const id = formText(formData, 'id');
  const day = formText(formData, 'day');
  const back: Record<string, string> = /^\d{4}-\d{2}-\d{2}$/.test(day) ? { date: day } : {};
  const result = await attemptAdminWork(locale, 'saveSlotAction', (context) =>
    saveSlot(
      {
        id: id || undefined,
        date: formText(formData, 'date'),
        startTime: formText(formData, 'startTime'),
        endTime: formText(formData, 'endTime'),
        capacity: formText(formData, 'capacity'),
        cutoffMinutes: formText(formData, 'cutoffMinutes'),
        isActive: formText(formData, 'active') === 'on',
        zoneIds: zoneIds(formData),
      },
      context,
    ),
  );
  if (result.status === 'saved') {
    // A new time opens its own day.
    const date = id ? back : /^\d{4}-\d{2}-\d{2}$/.test(formText(formData, 'date')) ? { date: formText(formData, 'date') } : back;
    adminRedirect(locale, '/admin/slots', { ...date, done: id ? 'saved' : 'created' });
  }
  adminRedirect(locale, '/admin/slots', {
    ...back,
    form: id ? `edit-${id}` : 'new',
    ...(result.status === 'invalid' ? fieldErrorQuery(result.fieldErrors) : { problem: result.status }),
    ...typedValues(formData, SLOT_FIELDS, ['active']),
  });
}

const TEMPLATE_FIELDS = ['weekday', 'startTime', 'endTime', 'capacity', 'cutoffMinutes'] as const;

export async function saveTemplateAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const id = formText(formData, 'id');
  const result = await attemptAdminWork(locale, 'saveTemplateAction', (context) =>
    saveSlotTemplate(
      {
        id: id || undefined,
        weekday: formText(formData, 'weekday'),
        startTime: formText(formData, 'startTime'),
        endTime: formText(formData, 'endTime'),
        capacity: formText(formData, 'capacity'),
        cutoffMinutes: formText(formData, 'cutoffMinutes'),
        isActive: formText(formData, 'active') === 'on',
        zoneIds: zoneIds(formData),
      },
      context,
    ),
  );
  if (result.status === 'saved') adminRedirect(locale, '/admin/slot-templates', { done: id ? 'saved' : 'created' });
  adminRedirect(locale, '/admin/slot-templates', {
    form: id ? `edit-${id}` : 'new',
    ...(result.status === 'invalid' ? fieldErrorQuery(result.fieldErrors) : { problem: result.status }),
    ...typedValues(formData, TEMPLATE_FIELDS, ['active']),
  });
}

export async function deleteTemplateAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const id = formText(formData, 'id');
  const result = await attemptAdminWork(locale, 'deleteTemplateAction', (context) => deleteSlotTemplate({ id }, context));
  if (result.status === 'done') adminRedirect(locale, '/admin/slot-templates', { done: 'deleted' });
  adminRedirect(locale, '/admin/slot-templates', { form: `edit-${id}`, problem: result.status });
}

export async function makeSlotsAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const result = await attemptAdminWork(locale, 'makeSlotsAction', (context) => makeSlotsNow({}, context));
  if ('created' in result) adminRedirect(locale, '/admin/slot-templates', { done: 'made', made: String(result.created) });
  adminRedirect(locale, '/admin/slot-templates', { problem: 'failed' });
}
