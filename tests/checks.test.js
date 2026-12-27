import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  bestIcon, findings, formatFromBytes, formatFromUrl, iconProblem, isIconRel, isLocalHost,
  primaryImage, report, robotsAllow, squareCrop,
} from '../extension/checks.js';

const icon = (more) => ({
  url: 'https://a.example/icon.png', loaded: true, format: 'png', width: 96, height: 96, ...more,
});
const page = (more) => ({
  url: 'https://a.example/',
  isLocal: false,
  title: 'A',
  description: 'B',
  shown: { title: 'A', description: 'B', image: 'x' },
  sent: { title: 'A', description: 'B', image: 'x', tagsEnd: 900 },
  icons: [icon()],
  image: { url: 'https://a.example/s.jpg', loaded: true, format: 'jpeg', width: 1200, height: 630, bytes: 90_000 },
  ...more,
});
const titles = (more) => findings(page(more)).map(({ title }) => title);

test('a healthy page has nothing to fix', () => {
  assert.deepEqual(findings(page()), []);
  assert.match(report(page(), []), /Nothing to fix/);
});

test('reads the format from the file, not from its name', () => {
  const read = (path) => formatFromBytes(readFileSync(new URL(`site/${path}`, import.meta.url)));
  assert.equal(read('good/icon.png'), 'png');
  assert.equal(read('good/share.jpg'), 'jpeg');
  assert.equal(read('broken/icon.svg'), 'svg');
  assert.equal(formatFromBytes([0, 0, 1, 0]), 'ico');
  assert.equal(formatFromBytes([...'RIFF0000WEBP'].map((c) => c.charCodeAt())), 'webp');
  assert.equal(formatFromBytes([]), null);
  assert.equal(formatFromUrl('https://a.example/x.JPG?v=2'), 'jpeg');
  assert.equal(formatFromUrl('data:image/svg+xml,x'), 'svg');
  assert.equal(formatFromUrl('https://a.example/picture'), null);
});

test('knows which icons Google can use', () => {
  assert.equal(iconProblem(icon()), null);
  assert.match(iconProblem(icon({ format: 'svg' })), /an SVG file/);
  assert.match(iconProblem(icon({ format: 'webp' })), /a WEBP file/);
  assert.match(iconProblem(icon({ width: 90 })), /not square/);
  assert.match(iconProblem(icon({ loaded: false })), /did not open/);
  assert.match(iconProblem(icon({ blocked: true })), /robots/);
  assert.equal(bestIcon([icon({ width: 32, height: 32 }), icon(), icon({ format: 'svg' })]).width, 96);
  assert.ok(isIconRel('Shortcut  Icon') && isIconRel('apple-touch-icon') && !isIconRel('mask-icon'));
});

test('warns about the globe, a small icon and no icon', () => {
  assert.deepEqual(titles({ icons: [icon({ format: 'svg' })] }), ['Google cannot use your icon']);
  assert.deepEqual(titles({ icons: [icon({ width: 32, height: 32 })] }), ['Your icon is only 32 × 32']);
  assert.deepEqual(titles({ icons: [] }), ['Your home page names no icon']);
});

test('follows robots.txt the way Google does', () => {
  const robots = 'User-agent: *\nDisallow: /\n\nUser-agent: Googlebot # ours\nDisallow: /img/*.png$\nAllow: /img/icon.png\nDisallow:';
  const agents = ['googlebot-image', 'googlebot'];
  assert.equal(robotsAllow(robots, '/', agents), true);
  assert.equal(robotsAllow(robots, '/img/a.png', agents), false);
  assert.equal(robotsAllow(robots, '/img/a.png?x', agents), true);
  assert.equal(robotsAllow(robots, '/img/icon.png', agents), true);
  assert.equal(robotsAllow(robots, '/', ['other']), false);
  assert.equal(robotsAllow('', '/', agents), true);
  assert.equal(robotsAllow('User-agent: a\nUser-agent: googlebot\nDisallow: /x', '/x', agents), false);
});

test('notices tags that only JavaScript adds', () => {
  const [found] = findings(page({ sent: { title: '', description: '', image: 'x', tagsEnd: 1 } }));
  assert.equal(found.title, 'Your title and description only appear after JavaScript runs');
  assert.deepEqual(titles({ sent: null }), []);
});

test('checks the share picture', () => {
  const image = (more) => ({ image: { ...page().image, ...more } });
  assert.deepEqual(titles({ image: null }), ['There is no share picture']);
  assert.match(titles(image({ loaded: false }))[0], /did not open/);
  assert.match(titles(image({ bytes: 1_240_000 }))[0], /weighs 1\.2 MB/);
  assert.match(titles(image({ width: 280, height: 280 }))[0], /280 × 280/);
  assert.match(titles(image({ relative: true }))[0], /full address/);
  assert.match(titles(image({ url: 'http://localhost:3000/s.jpg' }))[0], /your own computer/);
  assert.match(titles({ sent: { ...page().sent, tagsEnd: 400_000 } })[0], /too late/);
});

test('cuts a square from the middle', () => {
  assert.deepEqual(squareCrop(1200, 600), { left: 0.25, top: 0, width: 0.5, height: 1 });
  assert.deepEqual(squareCrop(600, 1200), { left: 0, top: 0.25, width: 1, height: 0.5 });
  assert.deepEqual(squareCrop(5, 5), { left: 0, top: 0, width: 1, height: 1 });
});

test('finds the picture a page names for Google', () => {
  const find = (...data) => primaryImage(data.map((block) => JSON.stringify(block)));
  assert.equal(find({ '@graph': [{ primaryImageOfPage: { '@id': '#a' } }, { '@id': '#a', url: '/a.jpg' }] }), '/a.jpg');
  assert.equal(find({ primaryImageOfPage: '/b.jpg' }), '/b.jpg');
  assert.equal(find({ primaryImageOfPage: [{ contentUrl: '/c.jpg', url: '/page' }] }), '/c.jpg');
  assert.equal(find({ image: '/d.jpg' }), null);
  assert.equal(primaryImage(['{ broken']), null);
});

test('never suggests a local address', () => {
  const [found] = findings(page({ url: 'http://localhost:3000/', isLocal: true, image: null }));
  assert.match(found.code, /https:\/\/your-site\.example\/share\.jpg/);
});

test('puts what must be fixed first', () => {
  const levels = findings(page({ description: '', noindex: true, image: null })).map(({ level }) => level);
  assert.deepEqual(levels, ['fix', 'fix', 'check']);
});

test('knows a local address', () => {
  for (const host of ['localhost', 'my.localhost', '127.0.0.1', '192.168.1.20', '[::1]']) assert.ok(isLocalHost(host), host);
  for (const host of ['a.example', 'localhost.com', '11.0.0.1']) assert.ok(!isLocalHost(host), host);
});
