/**
 * The tour's sound: one player, reused, and one spare element that preloads the
 * next clip only (slow connections). Nothing plays unless play() is called,
 * which the tour does only after a tap. A muted tour, a refused play() (no tap
 * in this page yet, iOS) or a missing file just means captions only.
 */
type Player = { src: string; preload: string; play(): Promise<void>; pause(): void };

export function createTourAudio(make: () => Player = () => new Audio()) {
  let player: Player | undefined;
  let spare: Player | undefined;
  return {
    /** Resolves true if the clip plays, false if it doesn't (never throws). */
    async play(src: string, muted: boolean): Promise<boolean> {
      player?.pause();
      if (muted) return false;
      try {
        player ??= make();
        player.src = src;
        await player.play();
        return true;
      } catch {
        return false;
      }
    },
    preload(src: string) {
      spare ??= make();
      spare.preload = 'auto';
      if (spare.src !== src) spare.src = src;
    },
    stop() {
      player?.pause();
    },
  };
}
