import { Alata, Instrument_Sans, Noto_Sans_Ethiopic, Spline_Sans_Mono } from 'next/font/google';

// The Stitch fonts (DESIGN.md §6). next/font downloads them at build time and serves them from
// this site: no request to Google from shoppers. Each sets a CSS variable that the font tokens in
// globals.css read; metric-matched fallbacks keep the layout still while a file loads.
// Latin pages load about 80 KB of fonts; Noto Sans Ethiopic (about 194 KB) only on Amharic pages,
// where globals.css puts it first (it is never named on other pages, so never downloaded there).

export const alata = Alata({ weight: '400', subsets: ['latin'], display: 'swap', variable: '--font-alata' });

/** Variable font: weights 400–600 in one file. */
export const instrumentSans = Instrument_Sans({ subsets: ['latin'], display: 'swap', variable: '--font-instrument' });

/** Prices only (`mono-price`, weight 600). */
export const splineSansMono = Spline_Sans_Mono({
  weight: '600',
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-spline-mono',
});

export const notoSansEthiopic = Noto_Sans_Ethiopic({
  subsets: ['ethiopic'],
  display: 'swap',
  preload: false,
  variable: '--font-ethiopic',
});

/** For <html className>: defines the four variables. */
export const fontVariables = [alata, instrumentSans, splineSansMono, notoSansEthiopic].map((font) => font.variable).join(' ');
