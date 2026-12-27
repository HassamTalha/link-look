// Collects what a search engine or a chat app would find on the page.
// Requests go only to the page's own site and to the pictures it names.

import {
  formatFromBytes, formatFromUrl, isIconRel, isLocalHost, primaryImage, robotsAllow,
} from './checks.js';

/** Runs inside the page. It must not use anything from outside itself. */
export function readShownPage() {
  return { url: location.href, html: document.documentElement.outerHTML };
}

function readTags(html, url) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const meta = (...names) => {
    for (const name of names) {
      const tag = doc.querySelector(`meta[property="${name}" i], meta[name="${name}" i]`);
      const content = tag?.getAttribute('content')?.trim();
      if (content) return content;
    }
    return '';
  };
  // Addresses count from <base>, when there is one.
  const base = absolute(doc.querySelector('base[href]')?.getAttribute('href'), url) ?? url;
  return {
    title: doc.title.trim(),
    shareTitle: meta('og:title', 'twitter:title'),
    description: meta('description', 'og:description'),
    shareDescription: meta('og:description', 'twitter:description', 'description'),
    siteName: meta('og:site_name'),
    image: meta('og:image', 'og:image:url', 'og:image:secure_url', 'twitter:image'),
    searchImage: primaryImage(
      [...doc.querySelectorAll('script[type="application/ld+json" i]')].map((tag) => tag.textContent),
    ),
    noindex: /\b(noindex|none)\b/i.test(`${meta('robots')},${meta('googlebot')}`),
    canonical: absolute(doc.querySelector('link[rel="canonical" i]')?.getAttribute('href'), base),
    icons: [...doc.querySelectorAll('link[rel][href]')]
      .filter((link) => isIconRel(link.getAttribute('rel')))
      .map((link) => absolute(link.getAttribute('href'), base))
      // "data:," is a common way to say: no icon, please.
      .filter((address) => address && !/^data:[^,]*,$/.test(address)),
    base,
  };
}

function absolute(address, base) {
  try {
    return address ? new URL(address, base).href : null;
  } catch {
    return null;
  }
}

/** Without cookies, because that is how a crawler comes along. */
async function get(url) {
  try {
    const answer = await fetch(url, {
      credentials: 'omit',
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });
    return answer.ok ? answer : null;
  } catch {
    return null;
  }
}

async function getPage(url) {
  const answer = await get(url);
  if (!answer || !/html/i.test(answer.headers.get('content-type') ?? '')) return null;
  const html = await answer.text();
  const lastTag = [...html.matchAll(/<meta[^>]+og:(title|description|image)["'\s][^>]*>/gi)].at(-1);
  return {
    ...readTags(html, answer.url),
    tagsEnd: lastTag ? lastTag.index + lastTag[0].length : 0,
    noindexHeader: /\b(noindex|none)\b/i.test(answer.headers.get('x-robots-tag') ?? ''),
  };
}

function measure(url) {
  return new Promise((resolve) => {
    const image = new Image();
    const timer = setTimeout(() => resolve(null), 8000);
    image.onload = () => {
      clearTimeout(timer);
      resolve({ width: image.naturalWidth, height: image.naturalHeight });
    };
    image.onerror = () => {
      clearTimeout(timer);
      resolve(null);
    };
    image.src = url;
  });
}

async function lookAtPicture(url) {
  // Reading the file only works on the page's own site. Showing it always works.
  const [size, answer] = await Promise.all([measure(url), get(url)]);
  const bytes = answer ? new Uint8Array(await answer.arrayBuffer()) : null;
  return {
    url,
    loaded: Boolean(size),
    width: size?.width ?? 0,
    height: size?.height ?? 0,
    format: (bytes && formatFromBytes(bytes)) ?? formatFromUrl(url),
    bytes: bytes?.length ?? 0,
  };
}

async function lookAtNamedImage(address, base, url, isLocal) {
  const full = absolute(address, base);
  if (!full) return null;
  const relative = !/^https?:/i.test(address);
  // While you build, the picture is often not online yet. Try your own copy first.
  if (isLocal && new URL(full).origin !== new URL(url).origin) {
    const { pathname, search } = new URL(full);
    const mine = await lookAtPicture(new URL(pathname + search, url).href);
    if (mine.loaded) return { ...mine, relative, localCopyOf: full };
  }
  return { ...(await lookAtPicture(full)), relative };
}

export async function lookAt({ url, html }) {
  const { origin, pathname, hostname } = new URL(url);
  const isLocal = isLocalHost(hostname);
  const shown = readTags(html, url);
  const [sent, home, robotsFile] = await Promise.all([
    getPage(url),
    pathname === '/' ? null : getPage(`${origin}/`),
    get(`${origin}/robots.txt`),
  ]);
  const isText = /text\/plain/i.test(robotsFile?.headers.get('content-type') ?? '');
  const robots = isText ? await robotsFile.text() : '';
  const allowed = (address, agents) =>
    new URL(address).origin !== origin ||
    robotsAllow(robots, address.slice(origin.length), agents);

  // Google takes the icon from the home page, whichever page you are on.
  const homeTags = home ?? (pathname === '/' ? (sent?.icons.length ? sent : shown) : shown);
  const tags = shown.image ? shown : (sent ?? shown);
  const [icons, image, searchImage] = await Promise.all([
    Promise.all(
      [...new Set(homeTags.icons)].map(async (address) => ({
        ...(await lookAtPicture(address)),
        blocked:
          !address.startsWith('data:') && !allowed(address, ['googlebot-image', 'googlebot']),
      })),
    ),
    lookAtNamedImage(tags.image, tags.base, url, isLocal),
    lookAtNamedImage(shown.searchImage, shown.base, url, isLocal),
  ]);

  return {
    url,
    isLocal,
    title: shown.title,
    shareTitle: shown.shareTitle || shown.title,
    description: shown.description,
    shareDescription: shown.shareDescription,
    siteName: homeTags.siteName || shown.siteName || hostname.replace(/^www\./, ''),
    noindex: shown.noindex || Boolean(sent?.noindex || sent?.noindexHeader),
    homeBlocked: !robotsAllow(robots, '/', ['googlebot']),
    canonical: shown.canonical,
    shown,
    sent,
    icons,
    image,
    searchImage,
  };
}
