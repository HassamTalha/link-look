// The rules. No browser calls in here, so everything can be tested with plain Node.

/** https://developers.google.com/search/docs/appearance/favicon-in-search */
export const GOOGLE_ICON_FORMATS = ['bmp', 'gif', 'ico', 'jpeg', 'png', 'ppm', 'tiff'];

const ICON_RELS = ['icon', 'shortcut icon', 'apple-touch-icon', 'apple-touch-icon-precomposed'];

export const isIconRel = (rel) => ICON_RELS.includes(rel.trim().toLowerCase().replace(/\s+/g, ' '));

/** Names the format from the first bytes, because file names and servers can be wrong. */
export function formatFromBytes(bytes) {
  const starts = (...wanted) => wanted.every((byte, i) => bytes[i] === byte);
  const text = String.fromCharCode(...bytes.slice(0, 1024));
  if (starts(0x89, 0x50, 0x4e, 0x47)) return 'png';
  if (starts(0xff, 0xd8, 0xff)) return 'jpeg';
  if (text.startsWith('GIF8')) return 'gif';
  if (starts(0x00, 0x00, 0x01, 0x00)) return 'ico';
  if (text.startsWith('RIFF') && text.slice(8, 12) === 'WEBP') return 'webp';
  if (text.slice(4, 8) === 'ftyp' && /^avi[fs]/.test(text.slice(8, 12))) return 'avif';
  if (starts(0x49, 0x49, 0x2a, 0x00) || starts(0x4d, 0x4d, 0x00, 0x2a)) return 'tiff';
  if (/^P[36]\s/.test(text)) return 'ppm';
  if (text.startsWith('BM')) return 'bmp';
  if (/<svg[\s>]/i.test(text)) return 'svg';
  return null;
}

/** The second best guess, for files on other servers that we may show but not read. */
export function formatFromUrl(url) {
  const data = /^data:image\/([a-z]+)/i.exec(url);
  const name = data ? data[1] : /\.([a-z0-9]+)$/i.exec(new URL(url).pathname)?.[1];
  const format = name?.toLowerCase();
  if (format === 'jpg') return 'jpeg';
  if (format === 'tif') return 'tiff';
  return format ?? null;
}

/**
 * Whether robots.txt lets a crawler fetch a path. The first agent that has its own
 * group counts, then "*". The longest matching rule wins, and Allow wins a tie.
 */
export function robotsAllow(robots, path, agents) {
  const groups = [];
  let group = null;
  for (const line of robots.split(/\r?\n/)) {
    const [, key, value] = /^\s*([a-z-]+)\s*:\s*(.*?)\s*(?:#.*)?$/i.exec(line) ?? [];
    if (!key) continue;
    const name = key.toLowerCase();
    if (name === 'user-agent') {
      if (!group || group.rules.length) groups.push((group = { agents: [], rules: [] }));
      group.agents.push(value.toLowerCase());
    } else if (group && (name === 'allow' || name === 'disallow') && value) {
      group.rules.push({ allow: name === 'allow', path: value });
    }
  }
  const agent = [...agents, '*'].find((name) => groups.some((g) => g.agents.includes(name)));
  const rules = groups.filter((g) => g.agents.includes(agent)).flatMap((g) => g.rules);
  const matching = rules
    .filter((rule) => pathPattern(rule.path).test(path))
    .sort((a, b) => b.path.length - a.path.length || b.allow - a.allow);
  return matching[0]?.allow ?? true;
}

function pathPattern(path) {
  const escaped = path.replace(/[.+?^{}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped.replace(/\$(?!$)/g, '\\$')}`);
}

/**
 * The picture a page names for search engines with primaryImageOfPage, or null.
 * https://developers.google.com/search/docs/appearance/google-images
 */
export function primaryImage(blocks) {
  const seen = [];
  const collect = (value) => {
    if (!value || typeof value !== 'object') return;
    if (!Array.isArray(value)) seen.push(value);
    Object.values(value).forEach(collect);
  };
  for (const block of blocks) {
    try {
      collect(JSON.parse(block));
    } catch {
      // Broken structured data counts for nothing in a search engine either.
    }
  }
  let image = seen.find((thing) => thing.primaryImageOfPage)?.primaryImageOfPage;
  if (Array.isArray(image)) [image] = image;
  if (image?.['@id'] && !image.url && !image.contentUrl) {
    image = seen.find((thing) => thing['@id'] === image['@id'] && (thing.url || thing.contentUrl)) ?? image;
  }
  const address = typeof image === 'string' ? image : (image?.contentUrl ?? image?.url);
  return typeof address === 'string' ? address : null;
}

/** Why Google cannot use this icon, or null when it can. */
export function iconProblem(icon) {
  if (!icon.loaded) return 'did not open';
  if (icon.blocked) return 'is blocked by robots.txt';
  if (icon.format && !GOOGLE_ICON_FORMATS.includes(icon.format)) {
    return `is ${an(icon.format.toUpperCase())} file, which Google does not use`;
  }
  // An SVG can have any size, so size only counts for the formats above.
  if (icon.width !== icon.height) return `is ${icon.width} × ${icon.height}, not square`;
  if (icon.width < 8) return 'is smaller than 8 × 8';
  return null;
}

const an = (word) => `${/^[AEFHILMNORSX]/.test(word) ? 'an' : 'a'} ${word}`;

/** The icon Google can work with best, or null when it would show its globe. */
export const bestIcon = (icons) =>
  icons.filter((icon) => !iconProblem(icon)).sort((a, b) => b.width - a.width)[0] ?? null;

/** The part of a picture that is left when it is cut to a square from the middle. */
export function squareCrop(width, height) {
  const side = Math.min(width, height);
  return {
    left: (width - side) / 2 / width,
    top: (height - side) / 2 / height,
    width: side / width,
    height: side / height,
  };
}

/** https://developers.facebook.com/documentation/business-messaging/whatsapp/link-previews */
export const WHATSAPP_READS = 300_000;

/** Everything worth telling, the most serious first. */
export function findings(page) {
  return [...listing(page), ...text(page), ...icons(page), ...picture(page)].sort(
    (a, b) => (a.level === 'fix' ? 0 : 1) - (b.level === 'fix' ? 0 : 1),
  );
}

function* listing(page) {
  if (page.noindex) {
    yield {
      level: 'fix',
      title: 'Google is told not to list this page',
      why: 'The page has a "noindex" rule. Remove it if you want people to find the page.',
    };
  }
  if (page.homeBlocked) {
    yield {
      level: 'fix',
      title: 'robots.txt keeps Google away from your home page',
      why: 'Google reads your icon and site name there.',
    };
  }
  if (page.canonical && !page.isLocal && new URL(page.canonical).host !== new URL(page.url).host) {
    yield {
      level: 'check',
      title: 'The page names another site as the original',
      why: `Google may list ${page.canonical} instead of this page.`,
    };
  }
}

function* text(page) {
  const late = [
    ['title', 'title'],
    ['description', 'description'],
    ['image', 'share picture'],
  ].filter(([key]) => page.sent && !page.sent[key] && page.shown[key]);
  if (late.length) {
    yield {
      level: 'fix',
      title: `Your ${list(late.map(([, name]) => name))} only ${late.length > 1 ? 'appear' : 'appears'} after JavaScript runs`,
      why: 'Many chat apps read the page exactly as your server sends it, and run no JavaScript. Put these tags in the HTML itself.',
    };
  }
  if (page.sent?.tagsEnd > WHATSAPP_READS) {
    yield {
      level: 'fix',
      title: 'Your share tags come too late in the page',
      why: `WhatsApp reads only the first 300 KB, and yours end after ${weight(page.sent.tagsEnd)}. Move them to the top of the head.`,
    };
  }
  if (!page.title) {
    yield {
      level: 'fix',
      title: 'The page has no title',
      why: 'It is the big line in every preview.',
      code: '<title>What this page is about</title>',
    };
  }
  if (!page.description) {
    yield {
      level: 'check',
      title: 'The page has no description',
      why: 'Google and chat apps pick a random piece of text instead.',
      code: '<meta name="description" content="One or two plain sentences.">',
    };
  }
}

const list = (words) =>
  words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;

function* icons(page) {
  const code = '<link rel="icon" href="/icon-96.png" type="image/png" sizes="96x96">';
  if (!page.icons.length) {
    yield {
      level: 'fix',
      title: 'Your home page names no icon',
      why: 'Google shows a plain globe next to your name.',
      code,
    };
    return;
  }
  const best = bestIcon(page.icons);
  if (!best) {
    yield {
      level: 'fix',
      title: 'Google cannot use your icon',
      why: `${page.icons.map((icon) => `${fileName(icon.url)} ${iconProblem(icon)}`).join('. ')}. Google shows a plain globe instead. Add a square PNG of 96 × 96 on your home page.`,
      code,
    };
  } else if (best.width <= 48) {
    yield {
      level: 'check',
      title: `Your icon is only ${best.width} × ${best.height}`,
      why: 'Google can use it, but recommends more than 48 × 48 so that it looks sharp.',
      code,
    };
  }
}

export function fileName(url) {
  if (url.startsWith('data:')) return 'The icon inside the page';
  return new URL(url).pathname.split('/').pop() || url;
}

const shareTag = (path, { url, isLocal }) =>
  `<meta property="og:image" content="${new URL(path, isLocal ? 'https://your-site.example' : url).href}">`;

function* picture(page) {
  const { image } = page;
  if (!image) {
    yield {
      level: 'fix',
      title: 'There is no share picture',
      why: 'Your link shows up as plain text in chats. Use a picture of 1200 × 630.',
      code: shareTag('/share.jpg', page),
    };
    return;
  }
  if (image.relative) {
    yield {
      level: 'fix',
      title: 'The share picture needs its full address',
      why: 'Many apps cannot open a short address like this one.',
      code: shareTag(new URL(image.url).pathname, page),
    };
  }
  if (!page.isLocal && isLocalHost(new URL(image.url).hostname)) {
    yield {
      level: 'fix',
      title: 'The share picture points to your own computer',
      why: `${image.url} opens for you, but for nobody else.`,
    };
  }
  if (!image.loaded) {
    yield {
      level: 'fix',
      title: 'The share picture did not open',
      why: `${image.url} gave no picture.`,
    };
    return;
  }
  if (image.format === 'svg') {
    yield {
      level: 'check',
      title: 'The share picture is an SVG file',
      why: 'Not every app can show one. A JPG or PNG is the safe choice.',
    };
  } else if (image.width < 300 || image.width > image.height * 4) {
    yield {
      level: 'fix',
      title: `The share picture is ${image.width} × ${image.height}`,
      why: 'WhatsApp wants at least 300 pixels in width, and no more than four times as wide as high.',
    };
  } else if (image.width < 1200 || image.height < 627) {
    yield {
      level: 'check',
      title: `The share picture is ${image.width} × ${image.height}`,
      why: 'LinkedIn asks for at least 1200 × 627. A smaller one may turn into a thumbnail.',
    };
  }
  if (image.bytes >= 600_000) {
    yield {
      level: 'fix',
      title: `The share picture weighs ${weight(image.bytes)}`,
      why: 'WhatsApp wants less than 600 KB, or it may leave the picture out.',
    };
  }
}

export const weight = (bytes) =>
  bytes < 1e6 ? `${Math.round(bytes / 1000)} KB` : `${(bytes / 1e6).toFixed(1)} MB`;

export const isLocalHost = (host) =>
  /^(localhost|127(\.\d+){3}|\[::1\]|0\.0\.0\.0|10(\.\d+){3}|192\.168(\.\d+){2})$/.test(host) ||
  /\.(localhost|local|test)$/.test(host);

/** What "Copy report" puts on the clipboard. */
export function report(page, found) {
  const lines = [`Link Look: ${page.url}`, ''];
  if (!found.length) lines.push('Nothing to fix.');
  for (const { level, title, why, code } of found) {
    lines.push(`- ${level === 'fix' ? 'Fix' : 'Check'}: ${title}. ${why}`);
    if (code) lines.push(`  \`${code}\``);
  }
  return lines.join('\n');
}
