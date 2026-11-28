import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";

const require = createRequire(import.meta.url);
const shopSnapshot = require("../src/lib/shopSnapshot.js");
const shopPieces = require("../src/views/_data/shopPieces.js");
const glazePages = require("../src/views/_data/glazePages.js");

// What the shop sends on /collections/all/products.json, cut down to what
// the pages use.
const produkt = (handle, werte = {}) => ({
    title: `Piece ${handle}`,
    handle,
    tags: ["Jericho"],
    images: [{ src: "https://cdn.shopify.com/bild.jpg", alt: "" }],
    variants: [{ price: "40.00", available: true }],
    published_at: "2024-02-03T00:00:00-08:00",
    ...werte,
});
const ausverkauft = (preis = "40.00") => ({ variants: [{ price: preis, available: false }] });

// Six Jericho pieces with a date each, two of them sold out, and one piece of
// another glaze. Every date differs, so the order on the page never depends
// on the order of the answer.
const shop = () => [
    produkt("teapot", { published_at: "2026-01-01" }),
    produkt("mug", { published_at: "2025-01-01" }),
    produkt("vase", { published_at: "2024-01-01" }),
    produkt("bowl", { published_at: "2023-01-01" }),
    produkt("plate", { published_at: "2022-01-01", ...ausverkauft() }),
    produkt("tray", { published_at: "2021-01-01", ...ausverkauft() }),
    produkt("cup", { tags: ["Tofino"], published_at: "2020-01-01" }),
];

const seiten = () => [{ name: "Jericho", slug: "jericho" }, { name: "Tofino", slug: "Tofino" }, { name: "Skaha", slug: "skaha" }];
const link = (handle) => `https://shop.matthewfreed.net/products/${handle}`;
const sets = () => [
    { name: "Jericho", items: ["teapot", "plate", "mug", "vase", "tray"].map((h) => ({ cta: { url: link(h) } })) },
];

// The whole way the nightly script goes: products -> pieces per glaze ->
// what a page shows -> the stand and its fingerprint.
const standAus = (produkte, dieSets = sets()) => {
    const mitStuecken = glazePages.mitStuecken(seiten(), shopPieces.gruppiere(produkte));
    const soldOut = shopSnapshot.ausverkauftLautShop(shopSnapshot.setLinks(dieSets), produkte);
    return shopSnapshot.stand(mitStuecken, dieSets, soldOut);
};
const abdruck = (produkte, dieSets) => shopSnapshot.fingerabdruck(standAus(produkte, dieSets));

test("the same shop gives the same fingerprint", () => {
    assert.equal(abdruck(shop()), abdruck(shop()));
    assert.match(abdruck(shop()), /^[0-9a-f]{64}$/);
});

test("a piece that sold changes the fingerprint", () => {
    const danach = shop().map((p) => (p.handle === "mug" ? { ...p, ...ausverkauft() } : p));
    assert.notEqual(abdruck(danach), abdruck(shop()));
});

test("a new price changes the fingerprint", () => {
    const danach = shop().map((p) => (p.handle === "mug" ? { ...p, variants: [{ price: "45.00", available: true }] } : p));
    assert.notEqual(abdruck(danach), abdruck(shop()));
});

test("a new piece changes the fingerprint", () => {
    const danach = [...shop(), produkt("pitcher", { published_at: "2026-06-01" })];
    assert.notEqual(abdruck(danach), abdruck(shop()));
});

test("a renamed piece changes the fingerprint", () => {
    const danach = shop().map((p) => (p.handle === "mug" ? { ...p, title: "Belly Mug" } : p));
    assert.notEqual(abdruck(danach), abdruck(shop()));
});

test("the order in which the shop answers does not change the fingerprint", () => {
    const umgekehrt = shop().reverse();
    const gemischt = [3, 0, 6, 2, 5, 1, 4].map((i) => shop()[i]);
    assert.equal(abdruck(umgekehrt), abdruck(shop()));
    assert.equal(abdruck(gemischt), abdruck(shop()));
});

// Four Jericho pieces are available, so the sold-out plate and tray are not
// on the glaze page at all (glazePages.js): a new price on one of them is
// nothing a visitor could see.
test("what no page shows does not change the fingerprint", () => {
    const anderesFoto = shop().map((p) => ({ ...p, images: [{ src: "https://cdn.shopify.com/neu.jpg", alt: "New photo" }] }));
    assert.equal(abdruck(anderesFoto), abdruck(shop()), "a new photo alone is no reason to rebuild");

    const ohneTag = [...shop(), produkt("apron", { tags: ["Merch"] })];
    assert.equal(abdruck(ohneTag), abdruck(shop()), "a product of no glaze is on no page");

    const preisVersteckt = shop().map((p) => (p.handle === "tray" ? { ...p, ...ausverkauft("99.00") } : p));
    assert.equal(abdruck(preisVersteckt), abdruck(shop()), "a sold-out piece that is not shown changed its price");
});

// The home page labels the first four tiles of every visible set and nothing
// else: the fifth item and hidden sets are not rendered (current-firing.njk).
test("the home page counts the first four tiles of the sets handed in", () => {
    const stand = standAus(shop());
    assert.deepEqual(stand.homeSoldOut, { mug: false, plate: true, teapot: false, vase: false });

    // "tray" is the fifth tile: it selling again changes nothing anyone sees.
    const fuenfte = shop().map((p) => (p.handle === "tray" ? produkt("tray", { published_at: "2021-01-01" }) : p));
    assert.deepEqual(standAus(fuenfte).homeSoldOut, stand.homeSoldOut);
});

test("a sold-out tile on the home page changes the fingerprint even where the glaze page stays the same", () => {
    // The Tofino set shows a piece that carries no glaze tag, so only the
    // home page knows it.
    const nurStartseite = [{ name: "Tofino", items: [{ cta: { url: link("lamp") } }] }];
    const vorher = [...shop(), produkt("lamp", { tags: [] })];
    const danach = [...shop(), produkt("lamp", { tags: [], ...ausverkauft() })];
    assert.deepEqual(standAus(vorher, nurStartseite).glazes, standAus(danach, nurStartseite).glazes);
    assert.notEqual(abdruck(danach, nurStartseite), abdruck(vorher, nurStartseite));
});

test("the template's rule of four is the one the fingerprint uses", () => {
    const vorlage = fs.readFileSync(path.join("src", "views", "_includes", "partials", "current-firing.njk"), "utf8");
    assert.ok(
        vorlage.includes(`shop_set.items.slice(0, ${shopSnapshot.KACHELN_JE_SET})`),
        "current-firing.njk shows a different number of tiles than shopSnapshot.js counts"
    );
    assert.ok(vorlage.includes("shopSets.visible"), "current-firing.njk no longer renders the visible sets only");
});

// Build (soldOut.js) and nightly run both take the labels of the home page
// from this function; test/sold-out.test.mjs checks that they agree.
test("sold out according to the product list: shop link -> true, nothing for the rest", () => {
    const urls = [link("teapot"), link("plate"), link("gone"), "https://shop.matthewfreed.net/collections/all/Tofino"];
    assert.deepEqual(shopSnapshot.ausverkauftLautShop(urls, shop()), { [link("plate")]: true });
});

test("a link with tracking parameters still finds its product", () => {
    assert.equal(shopSnapshot.handleAus(link("teapot") + "?utm_source=x#top"), "teapot");
    assert.equal(shopSnapshot.handleAus("https://shop.matthewfreed.net/collections/all/Tofino"), "");
});

test("the published file carries the fingerprint of its own content", () => {
    const stand = standAus(shop());
    const { fingerprint, ...rest } = shopSnapshot.datei(stand);
    assert.equal(fingerprint, shopSnapshot.fingerabdruck(stand));
    assert.equal(shopSnapshot.fingerabdruck(rest), fingerprint, "the file can be checked against itself");
    // Survives the trip through JSON, which is how the script reads it.
    const { fingerprint: gelesen, ...gelesenerRest } = JSON.parse(JSON.stringify(shopSnapshot.datei(stand)));
    assert.equal(shopSnapshot.fingerabdruck(gelesenerRest), gelesen);
});

test("a glaze without pieces is part of the stand, with an empty list", () => {
    assert.deepEqual(standAus(shop()).glazes.Skaha, []);
});

test("the differences are named piece by piece", () => {
    const danach = shop()
        .filter((p) => p.handle !== "vase")
        .map((p) => (p.handle === "mug" ? { ...p, variants: [{ price: "45.00", available: true }] } : p))
        .map((p) => (p.handle === "teapot" ? { ...p, ...ausverkauft() } : p));
    const zeilen = shopSnapshot.unterschiede(standAus(shop()), standAus(danach));
    assert.deepEqual(zeilen, [
        // With the vase gone and the teapot sold only two are available, so
        // sold-out pieces fill the row up to four: the teapot stays, the
        // plate joins, and the tray is still one too many.
        "Jericho: „Piece mug“ kostet $45 statt $40",
        "Jericho: neu auf der Seite: „Piece plate“ ($40, ausverkauft)",
        "Jericho: „Piece teapot“ ist jetzt ausverkauft",
        "Jericho: „Piece vase“ steht nicht mehr auf der Seite",
        "Startseite: teapot ist jetzt ausverkauft",
    ]);
    assert.deepEqual(shopSnapshot.unterschiede(standAus(shop()), standAus(shop())), []);
});

test("a file in another format is reported as such, not compared piece by piece", () => {
    const zeilen = shopSnapshot.unterschiede({ version: 0, glazes: {} }, standAus(shop()));
    assert.equal(zeilen.length, 1);
    assert.match(zeilen[0], /anderes Format/);
});

// --- The parts of the build this feature leans on ---------------------------

test("the build publishes the stand at /shop-snapshot.json, outside the sitemap", () => {
    const { data, content } = matter(fs.readFileSync(path.join("src", "views", "shop-snapshot.njk"), "utf8"));
    assert.equal(data.permalink, "/shop-snapshot.json");
    assert.equal(data.eleventyExcludeFromCollections, true);
    assert.match(content, /glazePages \| shopSnapshot\(shopSets\.visible, soldOut\)/);
});

test("the shop is asked page by page until a page comes back empty", async () => {
    const gefragt = [];
    const kopfzeilen = [];
    const hole = async (url, headers) => {
        gefragt.push(url);
        kopfzeilen.push(headers);
        const seite = Number(new URL(url).searchParams.get("page"));
        return { products: seite <= 2 ? [produkt(`p${seite}`)] : [] };
    };
    const alle = await shopPieces.produkte(hole);
    assert.deepEqual(alle.map((p) => p.handle), ["p1", "p2"]);
    assert.equal(gefragt.length, 3);
    assert.ok(gefragt.every((url) => url.startsWith("https://shop.matthewfreed.net/collections/all/products.json?limit=250&page=")));
    // Whoever fetches -- the build's cache or the nightly script -- is handed
    // the Canadian market with every page, so both get the same currency.
    assert.ok(gefragt.every((url) => new URL(url).searchParams.get("country") === "CA"));
    assert.ok(kopfzeilen.every((headers) => headers && headers.Cookie === "localization=CA; cart_currency=CAD"));
});

// Shopify converts prices for a caller it places outside Canada, and both
// Netlify and GitHub's runners stand in the United States. The nightly script
// must send the request the build sends and must not compare converted prices:
// every price would differ, every night.
test("the nightly script asks as the build does and refuses converted prices", () => {
    const skript = fs.readFileSync(path.join("scripts", "shop-changed.mjs"), "utf8").replace(/\r\n/g, "\n");
    assert.ok(skript.includes("shopPieces.produkte(holeJson)"), "the script builds its own request to the shop");
    assert.ok(/async function holeJson\(url, headers = \{\}\)[\s\S]*?\n {16}headers,\n/.test(skript), "the script does not pass on the headers it is handed");
    assert.ok(!/user-agent["']|localization=|country=/i.test(skript), "the script sets request details of its own instead of taking them from shopPieces.js");
    assert.ok(skript.includes("if (shopPieces.umgerechnet(produkte))"), "the script compares converted prices");
    assert.ok(skript.includes("if (shopSnapshot.ohnePreise(live))"), "the script rebuilds for a site whose build got converted prices");
});

test("a stand without a single price is recognised, an empty one is not", () => {
    const stand = standAus(shop());
    assert.equal(shopSnapshot.ohnePreise(stand), false);
    // What a build publishes that got US dollars: the pieces, no prices.
    const umgerechnet = shop().map((p, i) => ({ ...p, variants: [{ price: `${20 + i}.37`, available: p.variants[0].available }] }));
    assert.equal(shopPieces.umgerechnet(umgerechnet), true);
    assert.equal(shopSnapshot.ohnePreise(standAus(umgerechnet)), true);
    assert.equal(shopSnapshot.ohnePreise({ version: 1, glazes: { Skaha: [] }, homeSoldOut: {} }), false);
    assert.equal(shopSnapshot.ohnePreise(JSON.parse(JSON.stringify(shopSnapshot.datei(standAus(umgerechnet))))), true);
});

// A build started by the nightly run must not reuse the shop's answer from a
// build an hour ago: it would publish the old pieces and the old stand, and
// the next night would rebuild again for the same change.
test("a build started through a build hook asks the shop anew", () => {
    assert.equal(shopPieces.cacheDauer({}), "1h");
    assert.equal(shopPieces.cacheDauer({ INCOMING_HOOK_TITLE: "Täglicher Abgleich" }), "1m");
});

// "Neubau auch ohne Änderung auslösen" is there to test the build hook, and
// the first time it is needed is before the live site has /shop-snapshot.json:
// the comparison fails then, and a step after a failed step is skipped unless
// its condition says otherwise. A red run without the tick must not build.
test("forcing a rebuild works after a failed comparison, a plain red run builds nothing", () => {
    const yaml = require("js-yaml");
    const workflow = yaml.load(fs.readFileSync(path.join(".github", "workflows", "shop-abgleich.yml"), "utf8"));
    const schritte = workflow.jobs.abgleich.steps;
    const vergleich = schritte.find((schritt) => schritt.id === "abgleich");
    const hook = schritte.find((schritt) => (schritt.run || "").includes("NETLIFY_BUILD_HOOK"));
    assert.equal(vergleich.run, "node scripts/shop-changed.mjs");
    assert.equal(
        hook.if,
        "${{ !cancelled() && (steps.abgleich.outputs.changed == 'true' || inputs.erzwingen) }}"
    );
    // Without a comparison the script itself reports changed=false, so only
    // the tick is left to start a build.
    const skript = fs.readFileSync(path.join("scripts", "shop-changed.mjs"), "utf8");
    assert.match(skript, /function ohneVergleich\(grund\) \{[\s\S]*?melde\(false,[\s\S]*?process\.exit\(2\);/);
});

// The workflow runs the script right after the checkout, without npm install.
test("the nightly script needs nothing from node_modules", () => {
    const ohneAbhaengigkeit = (datei) => {
        const quelle = fs.readFileSync(datei, "utf8");
        const oben = quelle.split("\n").filter((zeile) => /^(const|import) .*(require\(|from )/.test(zeile));
        for (const zeile of oben) {
            assert.match(zeile, /["'](node:|\.\.?\/)/, `${datei} loads a package at the top: ${zeile.trim()}`);
        }
    };
    for (const datei of ["scripts/shop-changed.mjs", "src/lib/shopSnapshot.js", "src/views/_data/shopPieces.js", "src/views/_data/glazePages.js", "src/views/_data/shopSets.js"]) {
        ohneAbhaengigkeit(datei);
    }
});
