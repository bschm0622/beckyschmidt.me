// Server-only: caching for the search-engine summaries on /admin (Google Search Console, Bing Webmaster
// Tools). Both APIs take a second or two and their numbers lag a day or more, so a summary that's no
// longer fresh is shown as it is while a newer one loads for next time.
import { waitUntil } from "cloudflare:workers";
import type { Row } from "@/lib/analytics/stats";

export interface SearchSummary {
    clicks: number;
    impressions: number;
    /** Average position in results, weighted by impressions; null with no impressions. */
    position: number | null;
    /** Top searches by impressions; `detail` holds clicks, only when there were some. */
    queries: Row[];
    /** Latest day with data, YYYY-MM-DD in the engine's own day; null when there's none. */
    through: string | null;
    error?: string;
}

/** How long a summary counts as fresh. */
const FRESH_MS = 30 * 60_000;
/** Past fresh, a summary up to this old is still shown while a newer one loads in the background. */
const STALE_MS = 12 * 60 * 60_000;

type Cached = { at: number; data: SearchSummary };
/** This isolate's copy. Isolates come and go, so summaries also live in the data center's cache (`shared`). */
const memory = new Map<string, Cached>();
const refreshing = new Map<string, Promise<SearchSummary>>();

// A key the Worker never serves; the Cache API only needs a URL to file entries under.
const sharedKey = (key: string) => `https://search-summary.cache/${encodeURIComponent(key)}`;
const shared = async () => {
    try {
        return await caches.open("search-summary");
    } catch {
        return null; // No Cache API (some dev setups): fall back to memory only.
    }
};

async function readShared(key: string): Promise<Cached | null> {
    const response = await (await shared())?.match(sharedKey(key)).catch(() => undefined);
    return response ? ((await response.json()) as Cached) : null;
}

async function writeShared(key: string, entry: Cached) {
    const response = new Response(JSON.stringify(entry), {
        headers: { "Content-Type": "application/json", "Cache-Control": `max-age=${STALE_MS / 1000}` },
    });
    await (await shared())?.put(sharedKey(key), response).catch(() => {});
}

/**
 * The summary filed under `key`, from cache when it's fresh enough, else from `load`. A stale one is
 * returned at once while `load` runs in the background; one load per key at a time. Summaries with an
 * `error` are never cached, so a fix shows up on the next load.
 */
export async function cachedSummary(key: string, load: () => Promise<SearchSummary>): Promise<SearchSummary> {
    let cached = memory.get(key);
    if (!cached || Date.now() - cached.at >= FRESH_MS) {
        const stored = await readShared(key);
        if (stored && (!cached || stored.at > cached.at)) memory.set(key, (cached = stored));
    }
    const age = cached ? Date.now() - cached.at : Infinity;
    if (cached && age < FRESH_MS) return cached.data;
    if (cached && age < STALE_MS) {
        waitUntil(refresh(key, load).catch(() => {}));
        return cached.data;
    }
    return refresh(key, load);
}

function refresh(key: string, load: () => Promise<SearchSummary>): Promise<SearchSummary> {
    let pending = refreshing.get(key);
    if (!pending) {
        pending = load().then(async (data) => {
            if (!data.error) {
                const entry = { at: Date.now(), data };
                memory.set(key, entry);
                await writeShared(key, entry);
            }
            return data;
        }).finally(() => refreshing.delete(key));
        refreshing.set(key, pending);
    }
    return pending;
}

export const emptySummary = (): SearchSummary => ({ clicks: 0, impressions: 0, position: null, queries: [], through: null });

/** A search's row for a top-searches list: impressions as the count, clicks beside it when there were some. */
export const queryRow = (label: string, impressions: number, clicks: number): Row => ({
    label,
    count: impressions,
    detail: clicks ? `${clicks.toLocaleString("en-US")} ${clicks === 1 ? "click" : "clicks"}` : undefined,
});
