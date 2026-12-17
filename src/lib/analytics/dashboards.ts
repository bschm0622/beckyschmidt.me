// Server-only: the sites whose full dashboard lives at /admin/analytics. This site and the two that run
// the same tracker on the same D1 schema (welldesignedsites, CEO Paycheck, Cosmetology School Guide, Find Montessori Floor Beds, Quick Tip Calculator); each keeps recording its own
// visits, and this only ever reads (SELECTs) their databases. BiblePlan and Remote PM Jobs are built
// differently and keep their own dashboards.
import { env } from "cloudflare:workers";

/** A family of click events named `${prefix}<detail>`, shown as its own list and as a step in a visit. */
export interface ClickKind {
    prefix: string;
    title: string;
    step: (detail: string, target: string | null) => { text: string; meta?: string };
}

export interface Dashboard {
    id: string;
    name: string;
    icon: string;
    host: string;
    /** The site's brand color, for the dashboard's bars; none keeps this site's neutral gray. */
    accent?: string;
    db: () => D1Database;
    /**
     * What counts as a person. This site drops bots before they're stored, so it reads `pageviews`;
     * the others keep bots and filter them through their `people` view.
     */
    table: "pageviews" | "people";
    clicks: ClickKind[];
    /** Plain words for other click events, by name. */
    clickNames: Record<string, string>;
    /** Whether the site records searches in its own search box as "search" events. */
    searches: boolean;
}

/** Quick Tip Calculator's calculator entries: `calc:<calculator>` clicks whose target is the numbers entered, as JSON. */
function tipCalculatorEntry(calculator: string, target: string | null): { text: string; meta?: string } {
    const names: Record<string, string> = {
        tip: "the tip calculator",
        "tax-tip": "the tax and tip calculator",
        steps: "the step-by-step calculator",
        "tip-out": "the tip-out calculator",
        "tip-pool": "the tip pool calculator",
    };
    const text = `Used ${names[calculator] ?? `the ${calculator} calculator`}`;
    let d: Record<string, any>;
    try {
        d = JSON.parse(target ?? "");
    } catch {
        return { text, meta: target ?? undefined };
    }
    const cur = typeof d.currency === "string" ? d.currency : "$";
    const money = (v: unknown, sign = "$") => (typeof v === "number" ? `${sign}${v.toFixed(2)}` : String(v));
    const people = (n: unknown) => (typeof n === "number" && n > 1 ? `split ${n} ways` : null);
    const join = (parts: (string | null | false | undefined)[], result: string) => `${parts.filter(Boolean).join(" · ")} → ${result}`;
    switch (calculator) {
        case "tip":
            return { text, meta: join([`${money(d.bill, cur)} bill`, `${d.tip} tip`, people(d.people), d.roundUp && "rounded up"], `${money(d.total, cur)} total`) };
        case "tax-tip":
            return {
                text,
                meta: join([`${money(d.subtotal)} subtotal`, `${typeof d.tax === "number" ? money(d.tax) : d.tax} tax`, `${d.tip} tip`, people(d.people)], `${money(d.total)} total`),
            };
        case "steps":
            return {
                text,
                meta: d.mode === "price" ? `${money(d.a)} total with a ${d.b}% tip → ${d.answer} before tip`
                    : d.mode === "percent" ? `${money(d.b)} tip on ${money(d.a)} → ${d.answer}`
                    : `${d.b}% of ${money(d.a)} → ${d.answer} tip`,
            };
        case "tip-out": {
            const rate = typeof d.rate === "number" ? `${d.rate}%` : Object.entries(d.rate ?? {}).map(([k, v]) => `${k} ${v}%`).join(", ");
            return { text, meta: join([`${rate} of ${money(d.base)} ${d.basis}`, d.tips > 0 && d.basis !== "tips" && `${money(d.tips)} in tips`], `${money(d.tipout)} tip-out`) };
        }
        case "tip-pool":
            return {
                text,
                meta: `${money(d.total)} among ${d.people} ${d.people === 1 ? "person" : "people"} (${(d.hours ?? []).join(", ")} hrs${d.points ? `; points ${d.points.join(", ")}` : ""})`,
            };
        default:
            return { text, meta: target ?? undefined };
    }
}

export const DASHBOARDS: Dashboard[] = [
    {
        id: "beckyschmidt",
        name: "Personal site",
        icon: "/favicon.svg",
        host: "beckyschmidt.me",
        db: () => env.DB,
        table: "pageviews",
        clicks: [],
        clickNames: { "theme-toggle": "Toggled the theme", "search-open": "Opened search" },
        searches: true,
    },
    {
        id: "welldesignedsites",
        name: "Well Designed Sites",
        icon: "/project-icons/welldesignedsites.svg",
        host: "welldesignedsites.com",
        accent: "#0b7a6a",
        db: () => env.WDS_DB,
        table: "people",
        clicks: [
            { prefix: "open:", title: "Sites opened", step: (d) => ({ text: `Opened ${d}` }) },
            { prefix: "visit:", title: "Visit site clicks", step: (d) => ({ text: `Visited ${d}` }) },
            { prefix: "download:", title: "Screenshot downloads", step: (d) => ({ text: `Downloaded the ${d} screenshot` }) },
            { prefix: "check:", title: "Tool checks", step: (d, target) => ({ text: `Checked ${target ?? "a site"}`, meta: d }) },
        ],
        clickNames: { "badge-copy": "Copied the badge code" },
        searches: false,
    },
    {
        id: "ceopaycheck",
        name: "CEO Paycheck",
        icon: "/project-icons/ceopaycheck.svg",
        host: "ceopaycheck.com",
        accent: "#3f8f5a",
        db: () => env.CP_DB,
        table: "people",
        clicks: [
            {
                prefix: "search:",
                title: "Lookups",
                step: (d, target) => ({ text: `Looked up ${d}`, meta: target ? `typed "${target}"` : undefined }),
            },
            { prefix: "search-miss:", title: "Searches with no match", step: (d) => ({ text: `Searched "${d}", no match` }) },
        ],
        clickNames: {},
        searches: false,
    },
    {
        id: "cosmetologyschoolguide",
        name: "Cosmetology School Guide",
        icon: "/project-icons/cosmetologyschoolguide.svg",
        host: "cosmetologyschoolguide.com",
        accent: "#005e70",
        db: () => env.CSG_DB,
        table: "people",
        clicks: [],
        clickNames: {},
        searches: false,
    },
    {
        id: "findmontessorifloorbeds",
        name: "Find Montessori Floor Beds",
        icon: "/project-icons/findmontessorifloorbeds.svg",
        host: "findmontessorifloorbeds.com",
        accent: "#53687c",
        db: () => env.FMFB_DB,
        table: "people",
        clicks: [],
        clickNames: {},
        searches: false,
    },
    {
        id: "quicktipcalculator",
        name: "Quick Tip Calculator",
        icon: "/project-icons/quicktipcalculator.svg",
        host: "quick-tip-calculator.com",
        accent: "#00bc99",
        db: () => env.QTC_DB,
        table: "people",
        clicks: [
            { prefix: "calc:", title: "Calculator entries", step: tipCalculatorEntry },
            { prefix: "faq:", title: "FAQ questions opened", step: (d) => ({ text: `Opened the FAQ "${d}"` }) },
            { prefix: "error:", title: "JavaScript errors", step: (d, target) => ({ text: `Hit an error: ${d}`, meta: target ?? undefined }) },
        ],
        clickNames: {},
        searches: false,
    },
];

export const dashboardFor = (id: string | null) => DASHBOARDS.find((d) => d.id === id) ?? DASHBOARDS[0];
