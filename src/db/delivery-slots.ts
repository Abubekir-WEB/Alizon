// Making dated delivery slots from the weekly templates (Milestone 3). The
// daily job (src/app/api/jobs/generate-slots, `npm run jobs -- generate-slots`)
// and the sample data call it. Node runs this file for those scripts, so its
// imports are relative with an extension, and nothing here may import
// `server-only`.
import { eq } from 'drizzle-orm';
import type { NeonDatabase } from 'drizzle-orm/neon-serverless';
import { localDate } from '../lib/addis-time.ts';
import { SLOT_DAYS_AHEAD, templateOccurrences } from '../lib/delivery-rules.ts';
import * as schema from './schema/index.ts';

type Db = NeonDatabase<typeof schema>;

/**
 * Adds the dated slots of every active weekly template for the `days` Addis
 * Ababa dates from today (today included), each serving its template's areas.
 * A slot made before is left as it is (one per template and start time), so
 * running this again, or twice at once, adds nothing twice, and a slot changed
 * by hand keeps its changes. Times that already started are skipped.
 */
export async function generateSlots(
  db: Db,
  { now, days = SLOT_DAYS_AHEAD }: { now: Date; days?: number },
): Promise<{ created: number }> {
  return db.transaction(async (tx) => {
    const templates = await tx
      .select({
        id: schema.deliverySlotTemplates.id,
        weekday: schema.deliverySlotTemplates.weekday,
        startMinute: schema.deliverySlotTemplates.startMinute,
        endMinute: schema.deliverySlotTemplates.endMinute,
        capacity: schema.deliverySlotTemplates.capacity,
        cutoffMinutes: schema.deliverySlotTemplates.cutoffMinutes,
      })
      .from(schema.deliverySlotTemplates)
      .where(eq(schema.deliverySlotTemplates.isActive, true));
    if (templates.length === 0) return { created: 0 };

    const today = localDate(now);
    const rows = templates.flatMap((template) =>
      templateOccurrences(template, today, days)
        .filter((occurrence) => occurrence.startsAt.getTime() > now.getTime())
        .map((occurrence) => ({
          templateId: template.id,
          startsAt: occurrence.startsAt,
          endsAt: occurrence.endsAt,
          capacity: template.capacity,
          cutoffMinutes: template.cutoffMinutes,
        })),
    );
    if (rows.length === 0) return { created: 0 };

    const created = await tx
      .insert(schema.deliverySlots)
      .values(rows)
      .onConflictDoNothing({ target: [schema.deliverySlots.templateId, schema.deliverySlots.startsAt] })
      .returning({ id: schema.deliverySlots.id, templateId: schema.deliverySlots.templateId });
    if (created.length === 0) return { created: 0 };

    const templateZones = await tx
      .select({
        templateId: schema.deliverySlotTemplateZones.templateId,
        zoneId: schema.deliverySlotTemplateZones.zoneId,
      })
      .from(schema.deliverySlotTemplateZones);
    const zoneIds = new Map<number, number[]>();
    for (const { templateId, zoneId } of templateZones) {
      zoneIds.set(templateId, [...(zoneIds.get(templateId) ?? []), zoneId]);
    }
    const slotZones = created.flatMap((slot) =>
      (slot.templateId === null ? [] : (zoneIds.get(slot.templateId) ?? [])).map((zoneId) => ({
        slotId: slot.id,
        zoneId,
      })),
    );
    if (slotZones.length > 0) await tx.insert(schema.deliverySlotZones).values(slotZones);
    return { created: created.length };
  });
}
