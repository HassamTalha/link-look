// Presses the real toolbar button in a real Chromium, so the tests run with exactly
// the permission that people give: this one tab, when they click.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { startChromium } from './chromium.js';
import { serve } from './site.js';

const path = (name) => fileURLToPath(new URL(name, import.meta.url));
let browser;
let good;
let broken;

before(async () => {
  [browser, good, broken] = await Promise.all([
    startChromium(path('../extension')), serve(path('site/good')), serve(path('site/broken')),
  ]);
});

after(async () => {
  good?.close();
  broken?.close();
  await browser?.close();
});

test('a good page on localhost', async () => {
  const popup = await browser.look(good.url);
  assert.equal(await popup.text('h1'), 'This link looks good');
  assert.equal(await popup.text('#google-name'), 'Little Bakery');
  assert.equal(await popup.count('#google-icon img'), 1);
  assert.match(await popup.text('#legend'), /local copy.*1200 × 630, JPEG/);
  await popup.until('document.querySelector(".kept").offsetWidth > 0');
  const [width, height] = await popup.run(
    '(({ width, height }) => [width, height])(document.querySelector(".kept").getBoundingClientRect())',
  );
  assert.ok(Math.abs(width - height) < 1, `${width} × ${height} is a square`);
  await popup.close();
});

test('a broken page', async () => {
  const popup = await browser.look(broken.url);
  assert.equal(await popup.text('h1'), '3 things to fix');
  const text = await popup.text('#findings');
  assert.match(text, /title and description only appear after JavaScript/);
  assert.match(text, /icon\.svg is an SVG file.*touch\.png is blocked by robots\.txt/);
  assert.match(text, /needs its full address/);
  assert.match(text, /share picture is 640 × 200/);
  assert.equal(await popup.count('#google-icon svg'), 1, 'shows the globe');
  assert.match(await popup.text('#google-headline'), /<img src=x/, 'text from the page stays text');
  await popup.close();
});

test('comes along without cookies, like a crawler', () => {
  const own = [...good.requests, ...broken.requests].filter(({ pathname }) => pathname === '/robots.txt');
  assert.equal(own.length, 2);
  assert.ok(own.every(({ cookie }) => !cookie));
});
