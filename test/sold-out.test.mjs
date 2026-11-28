import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

const require = createRequire(import.meta.url);
const soldOut = require("../src/views/_data/soldOut.js");
const { check } = soldOut;
const shopSets = require("../src/views/_data/shopSets.js");
const shopSnapshot = require("../src/lib/shopSnapshot.js");

// A stand-in for the shop's product list: handle -> available, or a shop
// that does not answer.
const shop = (answers) => async () => {
    if (answers === "fail") throw new Error("network down");
    return Object.entries(answers).map(([handle, available]) => ({ handle, variants: [{ price: "40.00", available }] }));
};

const url = (handle) => `https://shop.example.com/products/${handle}`;

// console.warn is part of the behaviour when the shop is down; keep it out of
// the test output.
const quiet = async (run) => {
    const warn = console.warn;
    const said = [];
    console.warn = (text) => said.push(text);
    try {
        return [await run(), said];
    } finally {
        console.warn = warn;
    }
};

test("marks sold-out items and leaves available ones alone", async () => {
    const result = await check([url("teapot"), url("mug")], shop({ teapot: false, mug: true }));
    assert.deepEqual(result, { [url("teapot")]: true });
});

test("a piece counts as available as long as one variant is", async () => {
    const produkte = async () => [{ handle: "bowl", variants: [{ available: false }, { available: true }] }];
    assert.deepEqual(await check([url("bowl")], produkte), {});
});

test("a product the shop does not list gets no label", async () => {
    assert.deepEqual(await check([url("vase"), url("tray")], shop({ teapot: false })), {});
});

// The build must not fail because the shop is down, and it must not invent
// labels either: no answer, no label.
test("a shop that does not answer leaves every item without a label", async () => {
    const [result, said] = await quiet(() => check([url("teapot")], shop("fail")));
    assert.deepEqual(result, {});
    assert.equal(said.length, 1);
    assert.match(said[0], /Der Shop hat nicht geantwortet/);
});

test("the label is keyed by the link as the CMS holds it, also for collection-style links", async () => {
    const link = "https://shop.example.com/collections/all/products/bowl?variant=1";
    assert.deepEqual(await check([link], shop({ bowl: false })), { [link]: true });
});

test("links that are not products are skipped", async () => {
    const result = await check(["https://shop.example.com/collections/all/Tofino"], shop({ Tofino: false }));
    assert.deepEqual(result, {});
});

// One request per item used to be sent, some twenty-eight at once, and the
// shop throttled part of them. The list is asked once, however many items.
test("the shop is asked once for the whole list, not once per item", async () => {
    let asked = 0;
    const produkte = async () => {
        asked++;
        return [{ handle: "a", variants: [{ available: false }] }];
    };
    await check(["a", "b", "c", "d"].map(url), produkte);
    assert.equal(asked, 1);

    const quelle = fs.readFileSync(path.join("src", "views", "_data", "soldOut.js"), "utf8");
    assert.ok(!/fetch\(|\.js`/.test(quelle), "soldOut.js sends requests of its own again");
    assert.ok(quelle.includes("shopPieces.produkte"), "soldOut.js no longer reads the product list the glaze pages use");
});

// The nightly run (scripts/shop-changed.mjs) works out the labels of the home
// page from the product list. If the build came to another answer for the
// same list, every night would look like a change and start a build. Both
// sides go through the real shop sets here: the build asks for every item of
// every set, the script only for the tiles a visitor sees.
test("build and nightly script come to the same labels for the same product list", async () => {
    const alleLinks = shopSets.all.flatMap((set) => (set.items || []).map((item) => item.cta && item.cta.url).filter(Boolean));
    const handles = [...new Set(alleLinks.map(shopSnapshot.handleAus).filter(Boolean))];
    assert.ok(handles.length >= 8, "the shop sets hold too few pieces for this test to say anything");
    // Every third piece sold out, every fifth missing from the shop's list.
    const produkte = handles
        .filter((_, i) => i % 5 !== 4)
        .map((handle, i) => ({ handle, variants: [{ price: "40.00", available: i % 3 !== 0 }] }));

    // The build: soldOut.js with its own selection of links, then the stand.
    const imBuild = await check([...new Set(alleLinks)], async () => produkte);
    const standBuild = shopSnapshot.stand([], shopSets.visible, imBuild);

    // The script, as scripts/shop-changed.mjs does it.
    const imSkript = shopSnapshot.ausverkauftLautShop(shopSnapshot.setLinks(shopSets.visible), produkte);
    const standSkript = shopSnapshot.stand([], shopSets.visible, imSkript);

    assert.deepEqual(standBuild.homeSoldOut, standSkript.homeSoldOut);
    assert.equal(shopSnapshot.fingerabdruck(standBuild), shopSnapshot.fingerabdruck(standSkript));
    assert.ok(Object.values(standBuild.homeSoldOut).includes(true), "no tile is sold out, the comparison shows nothing");
    assert.ok(Object.values(standBuild.homeSoldOut).includes(false), "every tile is sold out, the comparison shows nothing");
});

test("the data file asks for the items of every set through the same check", async () => {
    const quelle = fs.readFileSync(path.join("src", "views", "_data", "soldOut.js"), "utf8");
    assert.ok(quelle.includes('require("../../lib/shopSnapshot.js")'), "soldOut.js works out the label with a function of its own");
    assert.equal(typeof soldOut, "function");
});
