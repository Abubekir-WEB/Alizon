import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DRAFT_IDLE_MS, discardDraft, keepDraft, readDraft } from './checkout-draft';

// The checkout draft lives in the page's memory only: these tests stand in
// for a browser page (a `window`) where the form keeps what was typed.

describe('the checkout draft', () => {
  beforeEach(() => {
    vi.stubGlobal('window', {});
    discardDraft();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('keeps only the text fields that have text', () => {
    keepDraft({ name: 'Abebe', phone: '', address: 'Hermata', slotId: '12', checkoutKey: 'k' }, 0);
    expect(readDraft(0)).toEqual({ name: 'Abebe', address: 'Hermata' });
  });

  it('keeps how to pay, and the delivery time only with the area it was chosen in', () => {
    keepDraft({ name: '', paymentMethod: 'bank_transfer', slotId: '12', zoneId: '3' }, 0);
    expect(readDraft(0)).toEqual({ paymentMethod: 'bank_transfer', slot: { slotId: '12', zoneId: '3' } });
    keepDraft({ paymentMethod: 'chapa', slotId: '', zoneId: '3' }, 1);
    expect(readDraft(1)).toEqual({ paymentMethod: 'chapa' });
  });

  it('is cleared with everything else, choices included', () => {
    keepDraft({ paymentMethod: 'cash_on_delivery', slotId: '12', zoneId: '3' }, 0);
    discardDraft();
    expect(readDraft(0)).toEqual({});
  });

  it('keeps nothing when every field is empty', () => {
    keepDraft({ name: 'Abebe' }, 0);
    keepDraft({ name: '' }, 1);
    expect(readDraft(1)).toEqual({});
  });

  it('is gone after "Clear my details" or once the order is sent', () => {
    keepDraft({ name: 'Abebe' }, 0);
    discardDraft();
    expect(readDraft(0)).toEqual({});
  });

  it('is gone after half an hour without typing, also if read again later', () => {
    keepDraft({ name: 'Abebe' }, 0);
    expect(readDraft(DRAFT_IDLE_MS)).toEqual({ name: 'Abebe' });
    expect(readDraft(DRAFT_IDLE_MS + 1)).toEqual({});
    expect(readDraft(0)).toEqual({});
  });

  it('starts the half hour again with each change', () => {
    keepDraft({ name: 'Abebe' }, 0);
    keepDraft({ name: 'Abebe K' }, DRAFT_IDLE_MS);
    expect(readDraft(2 * DRAFT_IDLE_MS)).toEqual({ name: 'Abebe K' });
  });

  it('never keeps anything while a page is rendered on the server', () => {
    vi.unstubAllGlobals();
    keepDraft({ name: 'Abebe' }, 0);
    expect(readDraft(0)).toEqual({});
  });

  it('gives a copy, so changing it changes nothing kept', () => {
    keepDraft({ name: 'Abebe' }, 0);
    readDraft(0).name = 'Someone else';
    expect(readDraft(0)).toEqual({ name: 'Abebe' });
    keepDraft({ slotId: '12', zoneId: '3' }, 0);
    readDraft(0).slot!.slotId = '99';
    expect(readDraft(0)).toEqual({ slot: { slotId: '12', zoneId: '3' } });
  });
});
