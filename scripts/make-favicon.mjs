// Makes src/app/favicon.ico (16, 32 and 48 px) from src/app/icon.svg, for
// browsers and tools that ask for /favicon.ico instead of reading
// <link rel="icon">. Run it after changing icon.svg:
//   node scripts/make-favicon.mjs
// The SVG is drawn by the installed Chrome through Playwright (already a dev
// dependency), and the PNG images are stored in an .ico container.
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const sizes = [16, 32, 48];
const svg = readFileSync(new URL('../src/app/icon.svg', import.meta.url));
const src = `data:image/svg+xml;base64,${svg.toString('base64')}`;

const pngs = [];
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  for (const size of sizes) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(
      `<style>html,body{margin:0;background:transparent}</style><img src="${src}" width="${size}" height="${size}" alt="">`,
    );
    const image = page.locator('img');
    await image.evaluate((img) => img.decode());
    pngs.push(await image.screenshot({ omitBackground: true }));
  }
} finally {
  await browser.close();
}

// ICO layout: a 6-byte header, one 16-byte entry per image, then the PNG files.
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0); // reserved
header.writeUInt16LE(1, 2); // 1 = icon
header.writeUInt16LE(pngs.length, 4);
let offset = header.length + 16 * pngs.length;
const entries = pngs.map((png, i) => {
  const entry = Buffer.alloc(16);
  entry.writeUInt8(sizes[i], 0); // width in px
  entry.writeUInt8(sizes[i], 1); // height in px
  entry.writeUInt8(0, 2); // no palette
  entry.writeUInt8(0, 3); // reserved
  entry.writeUInt16LE(1, 4); // color planes
  entry.writeUInt16LE(32, 6); // bits per pixel
  entry.writeUInt32LE(png.length, 8);
  entry.writeUInt32LE(offset, 12);
  offset += png.length;
  return entry;
});

writeFileSync(new URL('../src/app/favicon.ico', import.meta.url), Buffer.concat([header, ...entries, ...pngs]));
console.log(`src/app/favicon.ico: ${sizes.join(', ')} px, ${offset} bytes`);
