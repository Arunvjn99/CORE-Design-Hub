import { describe, expect, it } from 'vitest';
import {
  __setPulseCache,
  mixItems,
  parseFeed,
  pickHighlights,
  plainText,
  refreshPulse,
  relayImage,
  safeUrl,
} from '../src/services/pulse';
import {
  DESIGN_CHALLENGES,
  DESIGN_FACTS,
  dailyChallenge,
  dailyFact,
} from '../src/services/pulse-daily';

const RSS = `<?xml version="1.0"?><rss><channel>
<item><title><![CDATA[Designing <b>calm</b> dashboards &amp; more]]></title>
<link>https://uxdesign.cc/calm-123</link><pubDate>Tue, 15 Dec 2026 08:00:00 GMT</pubDate>
<content:encoded><![CDATA[<p>Hello <img src="https://cdn-images-1.medium.com/max/1024/a.png"> world</p><script>alert(1)</script>]]></content:encoded></item>
<item><title>Bad link</title><link>javascript:alert(1)</link></item>
<item><title>Has media</title><link>https://example.com/b</link><media:thumbnail url="https://img.example.com/b.jpg"/></item>
</channel></rss>`;
const ATOM = `<feed><entry><title>Atom post</title><link href="https://example.org/atom"/><updated>2026-12-14T10:00:00Z</updated><summary>Short</summary></entry></feed>`;

describe('Design pulse feeds', () => {
  it('parses RSS and Atom, strips markup and drops unsafe links', () => {
    const items = parseFeed(RSS);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      title: 'Designing calm dashboards & more',
      url: 'https://uxdesign.cc/calm-123',
      imageUrl: 'https://cdn-images-1.medium.com/max/1024/a.png',
      publishedAt: '2026-12-15T08:00:00.000Z',
    });
    expect(items[0]?.summary).not.toContain('alert');
    expect(items[1]?.imageUrl).toBe('https://img.example.com/b.jpg');
    expect(parseFeed(ATOM)[0]).toMatchObject({
      title: 'Atom post',
      url: 'https://example.org/atom',
    });
  });

  it('only accepts http(s) links without credentials', () => {
    expect(safeUrl('javascript:alert(1)')).toBeNull();
    expect(safeUrl('https://user:pw@example.com')).toBeNull();
    expect(safeUrl('data:text/html,hi')).toBeNull();
    expect(safeUrl('https://example.com/a?b=1')).toBe('https://example.com/a?b=1');
    expect(plainText('a &lt;b&gt; &#8217;c&#x2019;')).toBe('a <b> ’c’');
  });

  it('refreshes from every source, survives failures and picks varied highlights', async () => {
    const fetchFn = (url: string) => {
      if (url.includes('hn.algolia'))
        return Promise.resolve(
          new Response(
            JSON.stringify({
              hits: [
                {
                  title: 'New CSS anchor positioning',
                  url: 'https://hn.example/css',
                  objectID: '1',
                  points: 90,
                  num_comments: 3,
                  created_at: '2026-12-15T09:00:00Z',
                },
                { title: 'Football results', url: 'https://hn.example/foot', objectID: '2' },
              ],
            }),
          ),
        );
      if (url.includes('dev.to')) return Promise.resolve(new Response('[]'));
      if (url.includes('nngroup')) return Promise.reject(new Error('down'));
      return Promise.resolve(
        new Response(RSS.replaceAll('calm-123', `calm-${encodeURIComponent(url)}`)),
      );
    };
    const c = await refreshPulse(fetchFn);
    expect(c.failed).toEqual(['Nielsen Norman Group']);
    expect(c.items.some((i) => i.title === 'New CSS anchor positioning')).toBe(true);
    expect(c.items.some((i) => i.title === 'Football results')).toBe(false);
    expect(c.items.every((i) => !i.image || i.image.startsWith('/api/v1/pulse/img/'))).toBe(true);
    const hl = pickHighlights(c.items);
    expect(hl.length).toBeLessThanOrEqual(5);
    expect(hl[0]?.kind).toBe('case_study');
    expect(new Set(hl.map((h) => h.source)).size).toBe(hl.length);
    const mixed = mixItems(c.items);
    expect(mixed).toHaveLength(c.items.length);
    const firstNoImage = mixed.findIndex((i) => !i.image);
    expect(mixed.slice(firstNoImage).every((i) => !i.image)).toBe(true);
    expect(mixed[0]?.source).not.toBe(mixed[1]?.source);
  });

  it('relays only listed https images of real image types from public hosts', async () => {
    __setPulseCache({
      items: [],
      images: new Map([
        ['aaaaaaaaaaaaaaaa', 'https://93.184.216.34/a.png'],
        ['bbbbbbbbbbbbbbbb', 'https://127.0.0.1/secret'],
        ['cccccccccccccccc', 'https://93.184.216.34/page.html'],
      ]),
      updatedAt: new Date().toISOString(),
      failed: [],
    });
    const fetchFn = (url: string) =>
      Promise.resolve(
        url.endsWith('.png')
          ? new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/png' } })
          : new Response('<html>', { headers: { 'content-type': 'text/html' } }),
      );
    expect((await relayImage('aaaaaaaaaaaaaaaa', fetchFn))?.type).toBe('image/png');
    expect(await relayImage('bbbbbbbbbbbbbbbb', fetchFn)).toBeNull();
    expect(await relayImage('cccccccccccccccc', fetchFn)).toBeNull();
    expect(await relayImage('dddddddddddddddd', fetchFn)).toBeNull();
  });

  it('gives everyone the same fact and challenge for a day, changing daily', () => {
    expect(dailyFact('2026-12-15')).toEqual(dailyFact('2026-12-15'));
    expect(dailyFact('2026-12-15')).not.toEqual(dailyFact('2026-12-16'));
    expect(dailyChallenge('2026-12-15')).not.toEqual(dailyChallenge('2026-12-16'));
    expect(DESIGN_FACTS.length).toBeGreaterThanOrEqual(30);
    expect(DESIGN_CHALLENGES.length).toBeGreaterThanOrEqual(20);
  });
});
