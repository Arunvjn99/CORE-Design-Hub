import { createHash } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import type { PulseItem, PulseKind } from '@hub/contracts';
import type { FetchLike } from '../integrations/azure';

/**
 * Design pulse: free, key-less public feeds about UI, UX, case studies, AI and tech. Everything read
 * from a feed is untrusted text: titles are stripped of markup, links must be http(s), and images are
 * only ever served through our relay (and only images we found in these feeds).
 */
interface Source {
  name: string;
  url: string;
  kind: PulseKind;
  format: 'rss' | 'devto' | 'hn';
  /** Most items to keep from this source. */
  take: number;
}

export const PULSE_SOURCES: Source[] = [
  { name: 'UX Collective', url: 'https://uxdesign.cc/feed', kind: 'trend', format: 'rss', take: 5 },
  {
    name: 'Smashing Magazine',
    url: 'https://www.smashingmagazine.com/feed/',
    kind: 'trend',
    format: 'rss',
    take: 4,
  },
  {
    name: 'Medium · UX case studies',
    url: 'https://medium.com/feed/tag/ux-case-study',
    kind: 'case_study',
    format: 'rss',
    take: 5,
  },
  { name: 'UX Planet', url: 'https://uxplanet.org/feed', kind: 'trend', format: 'rss', take: 3 },
  {
    name: 'Nielsen Norman Group',
    url: 'https://www.nngroup.com/feed/rss/',
    kind: 'research',
    format: 'rss',
    take: 4,
  },
  {
    name: 'DEV · UX',
    url: 'https://dev.to/api/articles?tag=ux&top=7&per_page=6',
    kind: 'trend',
    format: 'devto',
    take: 3,
  },
  {
    name: 'DEV · AI',
    url: 'https://dev.to/api/articles?tag=ai&top=1&per_page=6',
    kind: 'ai',
    format: 'devto',
    take: 3,
  },
  {
    name: 'The Verge · AI',
    url: 'https://www.theverge.com/rss/ai-artificial-intelligence/index.xml',
    kind: 'ai',
    format: 'rss',
    take: 4,
  },
  { name: 'Sidebar', url: 'https://sidebar.io/feed.xml', kind: 'trend', format: 'rss', take: 4 },
  {
    name: 'Hacker News',
    url: 'https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=40',
    kind: 'tech',
    format: 'hn',
    take: 4,
  },
];

/** Hacker News is general: keep only design, front-end and AI stories. */
const HN_TOPICS =
  /\b(design|ui|ux|figma|css|typograph|font|accessib|frontend|front-end|react|browser|ai|llm|gpt|claude|gemini|model|agent|neural|openai|anthropic)\b/i;

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
};
export function plainText(raw: string | null | undefined, max = 300): string {
  if (!raw) return '';
  const text = raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n: string) => ENTITIES[n.toLowerCase()] ?? m)
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

export function safeUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(plainText(raw, 2000).replace(/\s/g, ''));
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    if (u.username || u.password) return null;
    return u.toString();
  } catch {
    return null;
  }
}

const tag = (block: string, name: string): string | null => {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i').exec(block);
  return m?.[1] ?? null;
};
const attr = (block: string, name: string, attribute: string): string | null => {
  const m = new RegExp(`<${name}\\b[^>]*\\b${attribute}=["']([^"']+)["']`, 'i').exec(block);
  return m?.[1] ?? null;
};

interface RawItem {
  title: string;
  url: string;
  publishedAt: string | null;
  imageUrl: string | null;
  summary: string | null;
}

/** RSS 2.0 and Atom, without a dependency. Malformed items are skipped. */
export function parseFeed(xml: string): RawItem[] {
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>|<entry[\s>][\s\S]*?<\/entry>/gi) ?? [];
  const out: RawItem[] = [];
  for (const b of blocks.slice(0, 60)) {
    const title = plainText(tag(b, 'title'), 200);
    const link =
      safeUrl(tag(b, 'link')) ??
      safeUrl(attr(b, 'link', 'href')) ??
      safeUrl(tag(b, 'guid')) ??
      null;
    if (!title || !link) continue;
    const body =
      tag(b, 'content:encoded') ?? tag(b, 'content') ?? tag(b, 'description') ?? tag(b, 'summary');
    const decoded = (body ?? '')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"');
    const imageUrl =
      safeUrl(attr(b, 'media:thumbnail', 'url')) ??
      safeUrl(attr(b, 'media:content', 'url')) ??
      (/<enclosure[^>]+type=["']image/i.test(b) ? safeUrl(attr(b, 'enclosure', 'url')) : null) ??
      safeUrl(attr(decoded, 'img', 'src'));
    const date = tag(b, 'pubDate') ?? tag(b, 'published') ?? tag(b, 'updated') ?? tag(b, 'dc:date');
    const parsed = date ? Date.parse(plainText(date, 60)) : NaN;
    out.push({
      title,
      url: link,
      publishedAt: Number.isFinite(parsed) ? new Date(parsed).toISOString() : null,
      imageUrl: imageUrl && !/\.(svg)(\?|$)/i.test(imageUrl) ? imageUrl : null,
      summary: plainText(body, 220) || null,
    });
  }
  return out;
}

function parseDevto(json: unknown): RawItem[] {
  if (!Array.isArray(json)) return [];
  return json.flatMap((a: Record<string, unknown>) => {
    const title = plainText(typeof a['title'] === 'string' ? a['title'] : '', 200);
    const url = safeUrl(typeof a['url'] === 'string' ? a['url'] : null);
    if (!title || !url) return [];
    const img = a['cover_image'] ?? a['social_image'];
    const date = typeof a['published_at'] === 'string' ? Date.parse(a['published_at']) : NaN;
    return [
      {
        title,
        url,
        publishedAt: Number.isFinite(date) ? new Date(date).toISOString() : null,
        imageUrl: safeUrl(typeof img === 'string' ? img : null),
        summary:
          plainText(typeof a['description'] === 'string' ? a['description'] : '', 220) || null,
      },
    ];
  });
}

function parseHn(json: unknown): RawItem[] {
  const hits = (json as { hits?: Record<string, unknown>[] } | null)?.hits ?? [];
  return hits.flatMap((h) => {
    const title = plainText(typeof h['title'] === 'string' ? h['title'] : '', 200);
    const url =
      safeUrl(typeof h['url'] === 'string' ? h['url'] : null) ??
      safeUrl(`https://news.ycombinator.com/item?id=${String(h['objectID'] ?? '')}`);
    if (!title || !url || !HN_TOPICS.test(title)) return [];
    const date = typeof h['created_at'] === 'string' ? Date.parse(h['created_at']) : NaN;
    return [
      {
        title,
        url,
        publishedAt: Number.isFinite(date) ? new Date(date).toISOString() : null,
        imageUrl: null,
        summary: `${String(h['points'] ?? 0)} points · ${String(h['num_comments'] ?? 0)} comments on Hacker News`,
      },
    ];
  });
}

const idOf = (url: string) => createHash('sha256').update(url).digest('hex').slice(0, 16);

export interface PulseCache {
  items: PulseItem[];
  /** id → original image URL; the relay serves only these. */
  images: Map<string, string>;
  updatedAt: string | null;
  failed: string[];
}

const TTL_MS = 2 * 60 * 60 * 1000;
let cache: PulseCache = { items: [], images: new Map(), updatedAt: null, failed: [] };
let refreshing: Promise<PulseCache> | null = null;

export async function refreshPulse(fetchFn: FetchLike = fetch): Promise<PulseCache> {
  const results = await Promise.all(
    PULSE_SOURCES.map(async (s) => {
      try {
        const res = await fetchFn(s.url, {
          redirect: 'follow',
          signal: AbortSignal.timeout(12_000),
          headers: {
            'user-agent': 'CoreDesignHub/1.0 (feed reader)',
            accept:
              s.format === 'rss'
                ? 'application/rss+xml, application/xml, text/xml'
                : 'application/json',
          },
        });
        if (!res.ok) throw new Error(String(res.status));
        const text = (await res.text()).slice(0, 3_000_000);
        const raw =
          s.format === 'rss'
            ? parseFeed(text)
            : s.format === 'devto'
              ? parseDevto(JSON.parse(text))
              : parseHn(JSON.parse(text));
        return { s, raw: raw.slice(0, s.take), ok: true };
      } catch {
        return { s, raw: [] as RawItem[], ok: false };
      }
    }),
  );
  const images = new Map<string, string>();
  const seen = new Set<string>();
  const items: PulseItem[] = [];
  for (const { s, raw } of results)
    for (const r of raw) {
      if (seen.has(r.url)) continue;
      seen.add(r.url);
      const id = idOf(r.url);
      if (r.imageUrl) images.set(id, r.imageUrl);
      items.push({
        id,
        title: r.title,
        url: r.url,
        source: s.name,
        kind: s.kind,
        publishedAt: r.publishedAt,
        image: r.imageUrl ? `/api/v1/pulse/img/${id}` : null,
        summary: r.summary,
      });
    }
  items.sort((a, b) => (b.publishedAt ?? '').localeCompare(a.publishedAt ?? ''));
  const next: PulseCache = {
    items,
    images,
    updatedAt: new Date().toISOString(),
    failed: results.filter((r) => !r.ok).map((r) => r.s.name),
  };
  // Keep the previous items if every source failed (e.g. the network was down for a moment).
  if (items.length > 0 || cache.items.length === 0) cache = next;
  return cache;
}

/** The cached pulse; refreshed in the background once it is older than two hours. */
export async function getPulse(fetchFn: FetchLike = fetch): Promise<PulseCache> {
  const age = cache.updatedAt ? Date.now() - Date.parse(cache.updatedAt) : Infinity;
  if (age > TTL_MS && !refreshing)
    refreshing = refreshPulse(fetchFn).finally(() => {
      refreshing = null;
    });
  if (cache.items.length === 0 && refreshing) await refreshing;
  return cache;
}

/** Up to five carousel stories: newest with pictures, a case study first when there is one. */
export function pickHighlights(items: PulseItem[]): PulseItem[] {
  const withImage = items.filter((i) => i.image);
  const firstCase = withImage.find((i) => i.kind === 'case_study');
  const out: PulseItem[] = firstCase ? [firstCase] : [];
  const sources = new Set(out.map((i) => i.source));
  for (const i of withImage) {
    if (out.length >= 5) break;
    if (out.includes(i) || sources.has(i.source)) continue;
    out.push(i);
    sources.add(i.source);
  }
  for (const i of withImage) {
    if (out.length >= 5) break;
    if (!out.includes(i)) out.push(i);
  }
  return out;
}

/** The "All" list: sources take turns (newest first within each), cards with pictures first. */
export function mixItems(items: PulseItem[]): PulseItem[] {
  const bySource = new Map<string, PulseItem[]>();
  for (const i of items) bySource.set(i.source, [...(bySource.get(i.source) ?? []), i]);
  const queues = [...bySource.values()];
  const mixed: PulseItem[] = [];
  while (queues.some((q) => q.length > 0))
    for (const q of queues) {
      const next = q.shift();
      if (next) mixed.push(next);
    }
  return [...mixed.filter((i) => i.image), ...mixed.filter((i) => !i.image)];
}

/* ───────── Image relay ───────── */

const PRIVATE = [
  /^10\./,
  /^127\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^192\.168\./,
  /^0\./,
  /^::1$/,
  /^f[cd]/i,
  /^fe80/i,
];
async function isPublicHost(host: string): Promise<boolean> {
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return false;
  const addrs = isIP(host)
    ? [{ address: host }]
    : await lookup(host, { all: true }).catch(() => []);
  return addrs.length > 0 && addrs.every((a) => !PRIVATE.some((re) => re.test(a.address)));
}

const IMAGE_TYPES = /^image\/(png|jpe?g|webp|gif|avif)$/i;
const MAX_IMAGE = 2_500_000;
const imageCache = new Map<string, { type: string; body: Buffer }>();

/** Fetches one listed thumbnail: https only, public hosts only, real image types, size-capped. */
export async function relayImage(
  id: string,
  fetchFn: FetchLike = fetch,
): Promise<{ type: string; body: Buffer } | null> {
  const hit = imageCache.get(id);
  if (hit) return hit;
  let url = cache.images.get(id);
  if (!url) return null;
  for (let hop = 0; hop < 3; hop++) {
    const u = new URL(url);
    if (u.protocol !== 'https:' || !(await isPublicHost(u.hostname))) return null;
    const res: Response | null = await fetchFn(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(10_000),
      headers: { 'user-agent': 'CoreDesignHub/1.0 (thumbnail)', accept: 'image/*' },
    }).catch(() => null);
    if (!res) return null;
    if (res.status >= 300 && res.status < 400) {
      const loc: string | null = res.headers.get('location');
      if (!loc) return null;
      url = new URL(loc, url).toString();
      continue;
    }
    const type = (res.headers.get('content-type') ?? '').split(';')[0]?.trim() ?? '';
    if (!res.ok || !IMAGE_TYPES.test(type)) return null;
    if (Number(res.headers.get('content-length') ?? 0) > MAX_IMAGE) return null;
    const body = Buffer.from(await res.arrayBuffer());
    if (body.length > MAX_IMAGE) return null;
    const out = { type, body };
    imageCache.set(id, out);
    if (imageCache.size > 40) imageCache.delete(imageCache.keys().next().value as string);
    return out;
  }
  return null;
}

/** For tests. */
export const __setPulseCache = (c: PulseCache) => {
  cache = c;
  imageCache.clear();
};
