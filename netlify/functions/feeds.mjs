// GET /api/feeds: the latest headlines of every newspaper, as JSON.
// Netlify keeps the answer for 10 minutes and shares it between visitors, so
// each newspaper is asked at most about once in that time.

const FEEDS = [
    { name: 'El País', url: 'https://feeds.elpais.com/mrss-s/pages/ep/site/elpais.com/section/ultimas-noticias/portada' },
    { name: 'El Mundo', url: 'https://e00-elmundo.uecdn.es/rss/portada.xml' },
    { name: 'El Diario', url: 'https://www.eldiario.es/rss' },
    { name: 'El Periódico', url: 'https://www.elperiodico.com/es/cds/rss/?id=board.xml' },
    { name: 'ABC', url: 'https://www.abc.es/rss/2.0/portada/' },
    { name: 'El Español', url: 'https://www.elespanol.com/rss/' },
    { name: '20 Minutos', url: 'https://www.20minutos.es/rss/' }
];

const ITEMS_PER_FEED = 10;
const FEED_TIMEOUT = 8000; // 8 seconds
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function decodeEntities(text) {
    return text.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (match, dec, hex, name) => {
        if (name) return ENTITIES[name] ?? match;
        const code = dec ? parseInt(dec, 10) : parseInt(hex, 16);
        return code <= 0x10ffff ? String.fromCodePoint(code) : match;
    });
}

// The text of a tag inside an <item>, with or without CDATA
function readTag(item, tag) {
    const raw = item.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`))?.[1] ?? '';
    const cdata = raw.match(/<!\[CDATA\[([\s\S]*?)\]\]>/);
    return (cdata ? cdata[1] : decodeEntities(raw)).replace(/\s+/g, ' ').trim();
}

export function parseFeed(xml) {
    const items = [];
    for (const [item] of xml.matchAll(/<item[\s>][\s\S]*?<\/item>/g)) {
        const title = readTag(item, 'title');
        const link = readTag(item, 'link');
        const date = new Date(readTag(item, 'pubDate'));
        if (!title || !/^https?:\/\//.test(link) || isNaN(date)) continue;

        items.push({ title, link, pubDate: date.toISOString() });
        if (items.length === ITEMS_PER_FEED) break;
    }
    return items;
}

async function readFeed({ name, url }) {
    try {
        const response = await fetch(url, {
            headers: { 'User-Agent': 'Titulares/1.0 (RSS reader)' },
            signal: AbortSignal.timeout(FEED_TIMEOUT)
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);

        const items = parseFeed(await response.text());
        if (items.length === 0) throw new Error('no items found');
        return { feed: { name }, items };
    } catch (error) {
        // An empty list tells the page that this source failed
        console.error(`${name}: ${error.message}`);
        return { feed: { name }, items: [] };
    }
}

export default async () => {
    const results = await Promise.all(FEEDS.map(readFeed));

    if (results.every(({ items }) => items.length === 0)) {
        return Response.json(results, { status: 502, headers: { 'Cache-Control': 'no-store' } });
    }

    return Response.json(results, {
        headers: {
            'Cache-Control': 'public, max-age=0, must-revalidate',
            'Netlify-CDN-Cache-Control': 'public, durable, max-age=600, stale-while-revalidate=3600'
        }
    });
};

export const config = { path: '/api/feeds' };
