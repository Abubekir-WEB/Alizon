import { describe, expect, it, vi } from 'vitest';
import { createTourAudio } from './tour-audio';

function fakePlayer(play: () => Promise<void> = async () => {}) {
  return { src: '', preload: 'none', play: vi.fn(play), pause: vi.fn() };
}

describe('tour audio', () => {
  it('makes no sound until play() is called', () => {
    const made: ReturnType<typeof fakePlayer>[] = [];
    const audio = createTourAudio(() => {
      const player = fakePlayer();
      made.push(player);
      return player;
    });
    audio.preload('/audio/en/search.mp3');
    audio.stop();
    expect(made.every((player) => player.play.mock.calls.length === 0)).toBe(true);
  });

  it('preloads only the clip it is given, on a spare element', () => {
    const spare = fakePlayer();
    const audio = createTourAudio(() => spare);
    audio.preload('/audio/en/cart.mp3');
    expect(spare).toMatchObject({ preload: 'auto', src: '/audio/en/cart.mp3' });
  });

  it('plays a clip and reports it', async () => {
    const player = fakePlayer();
    const audio = createTourAudio(() => player);
    await expect(audio.play('/audio/om/search.mp3', false)).resolves.toBe(true);
    expect(player.src).toBe('/audio/om/search.mp3');
  });

  it('stays silent when muted', async () => {
    const make = vi.fn(() => fakePlayer());
    await expect(createTourAudio(make).play('/audio/am/search.mp3', true)).resolves.toBe(false);
    expect(make).not.toHaveBeenCalled();
  });

  it('falls back to captions when the browser refuses or the file is missing', async () => {
    const refused = createTourAudio(() => fakePlayer(() => Promise.reject(new DOMException('no tap yet', 'NotAllowedError'))));
    await expect(refused.play('/audio/en/search.mp3', false)).resolves.toBe(false);
    const missing = createTourAudio(() => fakePlayer(() => Promise.reject(new DOMException('404', 'NotSupportedError'))));
    await expect(missing.play('/audio/en/nope.mp3', false)).resolves.toBe(false);
    const broken = createTourAudio(() => {
      throw new Error('no Audio in this browser');
    });
    await expect(broken.play('/audio/en/search.mp3', false)).resolves.toBe(false);
  });
});
