import { describe, expect, it } from 'vitest';
import { checkSlotTimes, checkZoneText, clockInput, parseClock, parseWholeNumber, type ZoneText } from './delivery-fields';

const zone: ZoneText = {
  slug: '',
  nameEn: ' Merkato  area ',
  nameAm: 'መርካቶ',
  nameOm: '',
  neighborhoodsEn: 'Merkato,  Hermata',
  neighborhoodsAm: 'መርካቶ፣ ሄርማታ',
  neighborhoodsOm: '',
  fee: '50',
  minimumOrder: '1,000.50',
  freeDelivery: '',
  aliases: 'Markaato',
  notes: '  Gate is blue.\r\n',
};

describe('parseClock', () => {
  it('reads international clock times as minutes after midnight', () => {
    expect(parseClock('09:00')).toBe(540);
    expect(parseClock('9:30')).toBe(570);
    expect(parseClock('00:00')).toBe(0);
    expect(parseClock('23:59')).toBe(1439);
  });

  it('refuses anything else', () => {
    for (const text of ['24:00', '9', '9:5', '12:60', '', 'noon', '-1:00']) expect(parseClock(text)).toBeNull();
  });

  it('writes them back for a time field', () => {
    expect(clockInput(540)).toBe('09:00');
    expect(clockInput(1439)).toBe('23:59');
    for (const minute of [0, 75, 600, 1439]) expect(parseClock(clockInput(minute))).toBe(minute);
  });
});

describe('parseWholeNumber', () => {
  it('reads digits only, up to the maximum', () => {
    expect(parseWholeNumber(' 12 ', 100)).toBe(12);
    expect(parseWholeNumber('0', 100)).toBe(0);
    expect(parseWholeNumber('101', 100)).toBeNull();
    expect(parseWholeNumber('1.5', 100)).toBeNull();
    expect(parseWholeNumber('-1', 100)).toBeNull();
    expect(parseWholeNumber('', 100)).toBeNull();
  });
});

describe('checkZoneText', () => {
  it('cleans the text, makes the slug and turns ETB into santim', () => {
    expect(checkZoneText(zone)).toEqual({
      ok: true,
      values: {
        slug: 'merkato-area',
        names: { en: 'Merkato area', am: 'መርካቶ', om: null },
        neighborhoods: { en: 'Merkato, Hermata', am: 'መርካቶ፣ ሄርማታ', om: '' },
        feeSantim: 5000,
        minimumOrderSantim: 100050,
        freeDeliveryOverSantim: null,
        aliases: 'Markaato',
        notes: 'Gate is blue.',
      },
    });
  });

  it('allows a free delivery and no minimum', () => {
    expect(checkZoneText({ ...zone, fee: '0', minimumOrder: '0', notes: '' })).toMatchObject({
      ok: true,
      values: { feeSantim: 0, minimumOrderSantim: 0, notes: null },
    });
  });

  it('reads the optional free-delivery amount', () => {
    expect(checkZoneText({ ...zone, freeDelivery: ' 1,500 ' })).toMatchObject({
      ok: true,
      values: { freeDeliveryOverSantim: 150000 },
    });
    expect(checkZoneText({ ...zone, freeDelivery: 'free' })).toMatchObject({
      ok: false,
      fieldErrors: { freeDelivery: 'amount_invalid' },
    });
  });

  it('names each problem', () => {
    expect(
      checkZoneText({
        ...zone,
        nameEn: '',
        nameOm: '',
        neighborhoodsOm: 'Markaato',
        fee: '',
        minimumOrder: '12.345',
        aliases: 'a'.repeat(501),
      }),
    ).toEqual({
      ok: false,
      fieldErrors: {
        nameEn: 'required',
        nameOm: 'required',
        slug: 'required',
        fee: 'required',
        minimumOrder: 'amount_invalid',
        aliases: 'too_long',
      },
    });
    expect(checkZoneText({ ...zone, slug: 'Not ok', fee: '-5' })).toMatchObject({
      ok: false,
      fieldErrors: { slug: 'slug_invalid', fee: 'amount_invalid' },
    });
  });
});

describe('checkSlotTimes', () => {
  it('reads the times, capacity and cutoff', () => {
    expect(checkSlotTimes({ startTime: '09:00', endTime: '11:00', capacity: '10', cutoffMinutes: '120' })).toEqual({
      ok: true,
      values: { startMinute: 540, endMinute: 660, capacity: 10, cutoffMinutes: 120 },
    });
  });

  it('wants the end after the start on the same day, and whole numbers in range', () => {
    expect(checkSlotTimes({ startTime: '11:00', endTime: '09:00', capacity: '1001', cutoffMinutes: '' })).toEqual({
      ok: false,
      fieldErrors: { endTime: 'end_before_start', capacity: 'number_invalid', cutoffMinutes: 'required' },
    });
    expect(checkSlotTimes({ startTime: 'x', endTime: '', capacity: '0', cutoffMinutes: '10081' })).toEqual({
      ok: false,
      fieldErrors: { startTime: 'time_invalid', endTime: 'required', cutoffMinutes: 'number_invalid' },
    });
  });
});
