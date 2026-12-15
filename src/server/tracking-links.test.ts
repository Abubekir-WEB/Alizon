import { beforeEach, describe, expect, it, vi } from 'vitest';
import { trackingLinkId, trackingToken, trackingUrl } from './tracking-links';

describe('tracking link tokens', () => {
  beforeEach(() => {
    vi.stubEnv('APP_SECRET', 'a-test-secret-of-at-least-32-characters!!');
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://shop.example/');
  });

  it('opens the link it was made for', () => {
    for (const id of [1, 35, 36, 123_456_789]) expect(trackingLinkId(trackingToken(id))).toBe(id);
    expect(trackingToken(1)).toMatch(/^1\.[A-Za-z0-9_-]{43}$/);
    expect(trackingUrl('om', 36)).toBe(`https://shop.example/om/t/${trackingToken(36)}`);
  });

  it('refuses a changed, made-up or moved token', () => {
    const token = trackingToken(42);
    const [id, mac] = token.split('.');
    expect(trackingLinkId(`${(43).toString(36)}.${mac}`)).toBeNull();
    expect(trackingLinkId(`${id}.${mac.slice(0, -1)}${mac.endsWith('A') ? 'B' : 'A'}`)).toBeNull();
    expect(trackingLinkId(`${id}.${'A'.repeat(43)}`)).toBeNull();
    expect(trackingLinkId('')).toBeNull();
    expect(trackingLinkId(`0.${mac}`)).toBeNull();
    expect(trackingLinkId(`${token}x`)).toBeNull();
  });

  it('stops working when APP_SECRET changes', () => {
    const token = trackingToken(7);
    vi.stubEnv('APP_SECRET', 'another-test-secret-of-32-characters-or-more');
    expect(trackingLinkId(token)).toBeNull();
  });
});
