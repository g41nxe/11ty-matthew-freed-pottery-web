const shopSets = require("./shopSets.js");
const shopPieces = require("./shopPieces.js");
const { ausverkauftLautShop } = require("../../lib/shopSnapshot.js");

// Which items in the shop sets are sold out, asked from the shop at build
// time: the shop sends no CORS header, so the browser cannot ask it itself.
// The result maps an item's shop link to `true`. The label is as fresh as the
// last build.
//
// The answer comes from the shop's product list -- the one request the glaze
// pages are built from (shopPieces.js), cached and pinned to the Canadian
// market -- and through the same function the nightly comparison uses
// (scripts/shop-changed.mjs). It used to be one request per item, some
// twenty-eight at once and none of them repeated, and the shop throttles a
// burst like that ("local_rate_limited"). A throttled request meant "no
// label", so a build could publish a sold-out piece as available; the nightly
// run, reading the product list, then saw a difference and started a build,
// night after night, without the label ever getting better. One source, one
// function: what the build shows and what the nightly run expects cannot
// drift apart.
//
// A shop that does not answer leaves every item without a label, and the
// build goes on. `ladeProdukte` is the seam for the tests.
async function check(urls, ladeProdukte = shopPieces.produkte) {
    try {
        return ausverkauftLautShop(urls, await ladeProdukte());
    } catch (fehler) {
        console.warn(`[soldOut] Der Shop hat nicht geantwortet, die Startseite zeigt kein "Sold out": ${fehler.message}`);
        return {};
    }
}

module.exports = async function () {
    const urls = shopSets.all.flatMap((set) => (set.items || []).map((item) => item.cta && item.cta.url).filter(Boolean));
    return check([...new Set(urls)]);
};
module.exports.check = check;
