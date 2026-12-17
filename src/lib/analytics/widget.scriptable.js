// Becky's sites: a home screen widget for Scriptable (scriptable.app), from beckyschmidt.me/admin/widget.
// Shows today's visitors. For the last 7 days instead, long-press the widget, tap Edit Widget, and type 7d
// as the Parameter.

const SITE = "__SITE__";
const KEY = "__KEY__";

const range = (args.widgetParameter || "").trim().toLowerCase() === "7d" ? "7d" : "today";
const fm = FileManager.local();
const cached = (name) => fm.joinPath(fm.cacheDirectory(), `becky-sites-${name}`);

const color = (light, dark) => Color.dynamic(new Color(light), new Color(dark));
const TEXT = color("#000000", "#ffffff");
const MUTED = color("#6e6e73", "#8e8e93");
const UP = color("#248a3d", "#30d158");
const DOWN = color("#d70015", "#ff453a");
const RULE = color("#d1d1d6", "#38383a");

/** The numbers, saved after each fetch so the widget still shows the last ones when the phone is offline. */
async function load() {
    const path = cached(`${range}.json`);
    try {
        const request = new Request(`${SITE}/api/widget?range=${range}`);
        request.headers = { Authorization: `Bearer ${KEY}` };
        request.timeoutInterval = 20;
        const data = await request.loadJSON();
        if (request.response.statusCode !== 200) throw new Error(data.error || `HTTP ${request.response.statusCode}`);
        data.fetched = Date.now();
        fm.writeString(path, JSON.stringify(data));
        return { data, offline: false };
    } catch (error) {
        if (fm.fileExists(path)) return { data: JSON.parse(fm.readString(path)), offline: true };
        throw error;
    }
}

/** Each site's icon, fetched once a week. */
async function icon(site) {
    const path = cached(`icon-${site.id}.png`);
    const fresh = fm.fileExists(path) && Date.now() - fm.modificationDate(path).getTime() < 7 * 86_400_000;
    if (!fresh) {
        try {
            fm.writeImage(path, await new Request(site.icon).loadImage());
        } catch {}
    }
    return fm.fileExists(path) ? fm.readImage(path) : null;
}

function addText(stack, value, { font = Font.systemFont(13), textColor = TEXT } = {}) {
    const text = stack.addText(value);
    text.font = font;
    text.textColor = textColor;
    text.lineLimit = 1;
    return text;
}

function addIcon(stack, site, image, side) {
    if (image) {
        const img = stack.addImage(image);
        img.imageSize = new Size(side, side);
        img.cornerRadius = 4;
        return;
    }
    const dot = stack.addStack();
    dot.size = new Size(side, side);
    dot.cornerRadius = 4;
    dot.backgroundColor = new Color(site.accent || "#8e8e93");
}

/** The change from the previous span as an arrow and percent, in a fixed-width cell so they line up. */
function trend(stack, change, { width = 44, size = 11 } = {}) {
    const cell = stack.addStack();
    cell.size = new Size(width, 0);
    cell.addSpacer();
    if (change !== null) {
        const arrow = change > 0 ? "↑" : change < 0 ? "↓" : "";
        addText(cell, `${arrow}${Math.abs(change)}%`, {
            font: Font.systemFont(size),
            textColor: change > 0 ? UP : change < 0 ? DOWN : MUTED,
        }).minimumScaleFactor = 0.7;
    }
}

function header(widget, data, offline, { total = true } = {}) {
    const head = widget.addStack();
    head.centerAlignContent();
    addText(head, data.label, { font: Font.semiboldSystemFont(12) });
    const visitors = data.sites.reduce((sum, s) => sum + s.visitors, 0);
    if (total) addText(head, ` · ${visitors.toLocaleString("en-US")} visitors`, { font: Font.systemFont(12), textColor: MUTED });
    head.addSpacer();
    const time = new DateFormatter();
    time.useShortTimeStyle();
    const when = time.string(new Date(data.fetched));
    addText(head, total ? (offline ? `offline · ${when}` : when) : visitors.toLocaleString("en-US"), {
        font: Font.systemFont(12),
        textColor: MUTED,
    });
    widget.addSpacer(10);
}

/**
 * Sites in two columns, top to bottom then left to right; `cell` fills one site's half of a row. Rows are
 * spaced by the widget, like the large layout's, so they spread down its full height.
 */
function columns(widget, data, images, cell, gap) {
    const half = Math.ceil(data.sites.length / 2);
    for (let r = 0; r < half; r++) {
        if (r) widget.addSpacer();
        const row = widget.addStack();
        [r, r + half].forEach((i, c) => {
            if (c) row.addSpacer(gap);
            const box = row.addStack();
            box.centerAlignContent();
            if (data.sites[i]) cell(box, data.sites[i], images[i]);
            else box.addSpacer();
        });
    }
}

async function build() {
    const family = config.widgetFamily || "large";
    const widget = new ListWidget();
    widget.backgroundColor = color("#ffffff", "#1c1c1e");
    widget.setPadding(16, 16, 16, 16);
    widget.url = `${SITE}/admin?range=${range}`;
    widget.refreshAfterDate = new Date(Date.now() + 15 * 60_000);

    let loaded;
    try {
        loaded = await load();
    } catch (error) {
        addText(widget, "Couldn't load your sites", { font: Font.semiboldSystemFont(13) });
        widget.addSpacer(4);
        addText(widget, String(error.message || error), { font: Font.systemFont(11), textColor: MUTED }).lineLimit = 3;
        return widget;
    }
    const { data, offline } = loaded;
    const images = await Promise.all(data.sites.map(icon));

    if (family.startsWith("accessory")) {
        // Lock screen: the total across all sites.
        const total = data.sites.reduce((sum, s) => sum + s.visitors, 0);
        addText(widget, `${total.toLocaleString("en-US")} visitors`, { font: Font.semiboldSystemFont(14) });
        addText(widget, data.label, { font: Font.systemFont(12) });
        return widget;
    }

    if (family === "small") {
        // Icons and visitors only, in two columns; the header carries the total.
        header(widget, data, offline, { total: false });
        columns(widget, data, images, (row, site, image) => {
            addIcon(row, site, image, 15);
            row.addSpacer(7);
            addText(row, site.visitors.toLocaleString("en-US"), { font: Font.semiboldSystemFont(13) });
            row.addSpacer();
        }, 10);
        return widget;
    }

    if (family === "medium") {
        // Icons, visitors and their change, in two columns.
        header(widget, data, offline);
        columns(widget, data, images, (row, site, image) => {
            addIcon(row, site, image, 16);
            row.addSpacer(7);
            addText(row, site.visitors.toLocaleString("en-US"), { font: Font.semiboldSystemFont(15) });
            row.addSpacer();
            trend(row, site.change);
        }, 18);
        return widget;
    }

    // Large (and iPad's extra large): one roomy row per site, busiest first, with its name, visitors and change.
    header(widget, data, offline);
    const ranked = data.sites.map((site, i) => ({ site, image: images[i] })).sort((a, b) => b.site.visitors - a.site.visitors);
    ranked.forEach(({ site, image }, i) => {
        if (i) widget.addSpacer();
        const row = widget.addStack();
        row.centerAlignContent();
        addIcon(row, site, image, 18);
        row.addSpacer(10);
        addText(row, site.name, { font: Font.systemFont(15) }).minimumScaleFactor = 0.8;
        row.addSpacer();
        addText(row, site.visitors.toLocaleString("en-US"), { font: Font.semiboldSystemFont(15) });
        trend(row, site.change, { width: 50, size: 12 });
    });
    return widget;
}

const widget = await build();
if (config.runsInWidget) Script.setWidget(widget);
else await widget.presentLarge();
Script.complete();
