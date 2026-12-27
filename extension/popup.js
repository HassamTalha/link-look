import { bestIcon, findings, report, squareCrop, weight } from './checks.js';
import { lookAt, readShownPage } from './look.js';

const $ = (id) => document.getElementById(id);

const GLOBE =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" role="img" aria-label="A plain globe"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/></svg>';

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function verdict(text, state = '') {
  $('verdict').textContent = text;
  $('verdict').dataset.state = state;
}

function showGoogle(page) {
  const icon = bestIcon(page.icons);
  if (icon) $('google-icon').append(el('img', { src: icon.url, alt: 'Your icon' }));
  else $('google-icon').innerHTML = GLOBE;
  const { host, pathname } = new URL(page.url);
  const steps = pathname.split('/').filter(Boolean).map(readable);
  $('google-name').textContent = page.siteName;
  $('google-address').textContent = [host, ...steps].join(' › ');
  $('google-headline').textContent = page.title || page.url;
  $('google-text').textContent = page.description || 'Google picks some text from the page.';
  const picture = [page.searchImage, page.image].find((image) => image?.loaded);
  if (picture) $('google-picture').append(el('img', { src: picture.url, alt: '' }));
}

function readable(step) {
  try {
    return decodeURIComponent(step);
  } catch {
    return step;
  }
}

function showCard({ image, ...page }) {
  $('card-headline').textContent = page.shareTitle || page.url;
  $('card-text').textContent = page.shareDescription;
  $('card-site').textContent = new URL(page.url).host;
  if (!image?.loaded) {
    $('proof').textContent = 'No picture';
    return;
  }
  const picture = el('img', { src: image.url, alt: 'Your share picture' });
  $('proof').append(picture);
  const facts = [
    image.width && `${image.width} × ${image.height}`,
    image.format?.toUpperCase(),
    image.bytes && weight(image.bytes),
  ].filter(Boolean);
  const { left, top, width, height } = squareCrop(image.width, image.height);
  const cut = width < 0.99 || height < 0.99;
  if (cut) {
    const kept = el('div', { className: 'kept' }, ...Array.from({ length: 4 }, () => el('i')));
    // Very tall pictures are shown smaller than the box, so measure the picture itself.
    const place = () => {
      const scale = Math.min(
        picture.clientWidth / image.width,
        picture.clientHeight / image.height,
      );
      const w = image.width * scale;
      const h = image.height * scale;
      Object.assign(kept.style, {
        left: `${(picture.clientWidth - w) / 2 + left * w}px`,
        top: `${picture.offsetTop + (picture.clientHeight - h) / 2 + top * h}px`,
        width: `${width * w}px`,
        height: `${height * h}px`,
      });
    };
    $('proof').append(kept);
    new ResizeObserver(place).observe(picture);
  }
  $('legend').textContent = [
    cut && 'Small square previews keep only the part between the marks.',
    image.localCopyOf && 'This is your local copy.',
    `${facts.join(', ')}.`,
  ]
    .filter(Boolean)
    .join(' ');
}

function showFindings(found) {
  $('todo').hidden = !found.length;
  for (const { level, title, why, code } of found) {
    const item = el('li', { className: level }, el('h3', { textContent: title }), el('p', { textContent: why }));
    if (code) {
      const button = el('button', { type: 'button', textContent: 'Copy' });
      button.setAttribute('aria-label', `Copy the code for: ${title}`);
      button.onclick = () => copy(button, code);
      item.append(el('div', { className: 'code' }, el('code', { textContent: code }), button));
    }
    $('findings').append(item);
  }
  const fixes = found.filter(({ level }) => level === 'fix').length;
  const checks = found.length - fixes;
  const things = (n) => `${n} ${n === 1 ? 'thing' : 'things'}`;
  if (fixes) verdict(`${things(fixes)} to fix`, 'fix');
  else if (checks) verdict(`Good, with ${things(checks)} to check`);
  else verdict('This link looks good', 'good');
}

async function copy(button, text) {
  const label = button.textContent;
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = 'Copied';
  } catch {
    button.textContent = 'Not copied';
  }
  $('said').textContent = button.textContent;
  setTimeout(() => {
    button.textContent = label;
    $('said').textContent = '';
  }, 1500);
}

async function start() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let page;
  try {
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: readShownPage,
    });
    if (!/^https?:/.test(result.url)) throw new Error('Not a web page');
    $('address').textContent = result.url;
    page = await lookAt(result);
  } catch (error) {
    console.error(error);
    verdict('This page cannot be checked');
    $('address').textContent =
      'Open a normal web page, then try again. The browser keeps extensions out of its own pages and its store.';
    return;
  }
  const found = findings(page);
  showGoogle(page);
  showCard(page);
  $('copy').onclick = () => copy($('copy'), report(page, found));
  $('result').hidden = false;
  showFindings(found);
}

await start();
document.querySelector('main').removeAttribute('aria-busy');
