// Server-only: Bing Webmaster Tools numbers for /admin. One API key (BING_WEBMASTER_KEY, from Bing's
// Settings → API access) reads every site verified in Becky's Bing account.
//
// Bing has no date range to ask for: each call returns everything it keeps (about six months).
// Clicks and impressions come by day (UTC), a couple of days behind. Top searches come in weekly
// buckets, each dated the day after the seven days it covers.
import { getSecret } from "astro:env/server";
import { cachedSummary, emptySummary, queryRow, type SearchSummary } from "@/lib/analytics/search-cache";

const API = "https://ssl.bing.com/webmaster/api.svc/json";
const DAY = 86_400_000;

let sites: { Url: string; IsVerified: boolean }[] | null = null;

async function bing<T>(method: string, params: Record<string, string> = {}): Promise<T> {
    const query = new URLSearchParams({ ...params, apikey: getSecret("BING_WEBMASTER_KEY")! });
    const response = await fetch(`${API}/${method}?${query}`);
    if (!response.ok) throw new Error(`Bing Webmaster Tools ${response.status}`);
    return ((await response.json()) as { d: T }).d;
}

/**
 * The verified site in Bing for `host`. A miss re-reads the list, so a site verified later shows up
 * without a restart.
 */
async function siteFor(host: string, fresh = false): Promise<string | undefined> {
    if (fresh || !sites) sites = await bing<{ Url: string; IsVerified: boolean }[]>("GetUserSites");
    const bare = host.replace(/^www\./, "");
    const match = sites.find((s) => s.IsVerified && new URL(s.Url).hostname.replace(/^www\./, "") === bare);
    return match?.Url ?? (fresh ? undefined : siteFor(host, true));
}

/** Bing's dates come as "/Date(1795478400000)/" (midnight UTC). */
const time = (date: string) => Number(/-?\d+/.exec(date)?.[0]);
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/**
 * Clicks, impressions, position and top searches for the last `days` UTC days. Null when no key is
 * configured; failures come back as `error` so one site can't break the page.
 */
export async function bingSummary(host: string, days: number): Promise<SearchSummary | null> {
    if (!getSecret("BING_WEBMASTER_KEY")) return null;
    return cachedSummary(`bing|${host}|${days}`, () => load(host, days));
}

async function load(host: string, days: number): Promise<SearchSummary> {
    const empty = emptySummary();
    try {
        const siteUrl = await siteFor(host);
        if (!siteUrl) return { ...empty, error: "This site isn't verified in Bing Webmaster Tools." };

        type Traffic = { Date: string; Clicks: number; Impressions: number };
        type Query = Traffic & { Query: string; AvgImpressionPosition: number };
        const [byDay, byQuery] = await Promise.all([
            bing<Traffic[]>("GetRankAndTrafficStats", { siteUrl }),
            bing<Query[]>("GetQueryStats", { siteUrl }),
        ]);

        const today = Date.parse(`${isoDay(Date.now())}T00:00:00Z`);
        const since = today - (days - 1) * DAY;
        const dayRows = byDay.filter((r) => time(r.Date) >= since);
        // A week counts when its last day (the day before its date) falls in the range.
        const weekRows = byQuery.filter((r) => time(r.Date) - DAY >= since);

        const searches = new Map<string, { impressions: number; clicks: number }>();
        for (const r of weekRows) {
            const s = searches.get(r.Query) ?? { impressions: 0, clicks: 0 };
            s.impressions += r.Impressions;
            s.clicks += r.Clicks;
            searches.set(r.Query, s);
        }
        // Position only comes with searches; weight each week's average by its impressions.
        const ranked = weekRows.filter((r) => r.Impressions > 0 && r.AvgImpressionPosition > 0);
        const rankedImpressions = ranked.reduce((sum, r) => sum + r.Impressions, 0);
        const latest = Math.max(...byDay.map((r) => time(r.Date)));

        return {
            clicks: dayRows.reduce((sum, r) => sum + r.Clicks, 0),
            impressions: dayRows.reduce((sum, r) => sum + r.Impressions, 0),
            position: rankedImpressions
                ? ranked.reduce((sum, r) => sum + r.AvgImpressionPosition * r.Impressions, 0) / rankedImpressions
                : null,
            queries: [...searches]
                .sort(([, a], [, b]) => b.impressions - a.impressions || b.clicks - a.clicks)
                .slice(0, 5)
                .map(([label, s]) => queryRow(label, s.impressions, s.clicks)),
            // The latest day Bing has processed, even when it's before the range (as on Today).
            through: Number.isFinite(latest) ? isoDay(latest) : null,
        };
    } catch (err) {
        return { ...empty, error: err instanceof Error ? err.message : "Bing Webmaster Tools failed" };
    }
}
