// What the site shows from the shop, reduced to what a visitor could notice:
// per glaze page the pieces with handle, title, price and availability, and
// for the home page whether a shop-set tile carries "Sold out".
//
// The build publishes this as /shop-snapshot.json (src/views/shop-snapshot.njk),
// and scripts/shop-changed.mjs works out the same thing from the shop once a
// day and compares. Both go through this one module, so "has anything
// changed" can never mean two different things. Nothing in here asks the
// network or reads a file: data in, data out.
//
// Not part of it: photos and their descriptions. A new photo of the same
// piece waits for the next build that happens anyway.
const crypto = require("node:crypto");

// Counted up whenever the shape below changes. The number is part of the
// fingerprint, so the first nightly run after such a change sees a difference
// and rebuilds once, and the live file is in the new shape again.
const VERSION = 1;

// current-firing.njk renders the first four items of a set and no more.
const KACHELN_JE_SET = 4;

// The handle is what follows /products/, whatever stands before or after it.
const handleAus = (url) => (String(url == null ? "" : url).match(/\/products\/([^/?#]+)/) || [])[1] || "";

// Plain comparison, not localeCompare: Netlify and GitHub's runner must put
// the same strings in the same order whatever their locale is.
const nachSchluessel = (schluessel) => (a, b) => (a[schluessel] < b[schluessel] ? -1 : a[schluessel] > b[schluessel] ? 1 : 0);

// The shop links behind the tiles a visitor can see on the home page: the
// sets handed in (the visible ones, shopSets.visible), four items each.
function setLinks(sets) {
    return (sets || []).flatMap((set) =>
        (set.items || []).slice(0, KACHELN_JE_SET).map((item) => item && item.cta && item.cta.url).filter(Boolean)
    );
}

// Which of these shop links lead to a sold-out piece, worked out from the
// shop's product list: shop link -> true. The build takes the labels of the
// home page from here (_data/soldOut.js) and so does the nightly comparison,
// so both always come to the same answer for the same list. A link whose
// product the list does not hold gets no label.
function ausverkauftLautShop(urls, produkte) {
    const verfuegbar = new Map(
        (produkte || []).map((produkt) => [produkt.handle, (produkt.variants || []).some((v) => v.available)])
    );
    const soldOut = {};
    for (const url of urls) {
        if (verfuegbar.get(handleAus(url)) === false) soldOut[url] = true;
    }
    return soldOut;
}

// seiten: the glaze pages with their pieces (glazePages.js, mitStuecken).
// sets: the visible shop sets. soldOut: shop link -> true, as the home page
// template reads it. Everything is sorted by name or handle, because the
// order in which the shop happens to answer is not something a page shows.
function stand(seiten, sets, soldOut) {
    const glazes = {};
    for (const seite of [...(seiten || [])].sort(nachSchluessel("name"))) {
        glazes[seite.name] = (seite.pieces || [])
            .map((stueck) => ({
                handle: stueck.handle,
                title: stueck.title,
                price: stueck.price,
                available: Boolean(stueck.available),
            }))
            .sort(nachSchluessel("handle"));
    }

    const homeSoldOut = {};
    const links = setLinks(sets).filter(handleAus).sort((a, b) => (handleAus(a) < handleAus(b) ? -1 : 1));
    for (const url of links) homeSoldOut[handleAus(url)] = Boolean((soldOut || {})[url]);

    return { version: VERSION, glazes, homeSoldOut };
}

// A build that got its prices in another currency than Canadian dollars shows
// none (gruppiere in _data/shopPieces.js), and its stand says so: pieces, but
// not one price among them. The shop has no piece without a price.
function ohnePreise(einStand) {
    const stuecke = Object.values((einStand && einStand.glazes) || {}).flat();
    return stuecke.length > 0 && stuecke.every((stueck) => !stueck.price);
}

// Objects with their keys in a fixed order, so the same content always
// becomes the same text, however the object was put together.
const kanonisch = (wert) => {
    if (Array.isArray(wert)) return wert.map(kanonisch);
    if (wert && typeof wert === "object") {
        return Object.fromEntries(Object.keys(wert).sort().map((k) => [k, kanonisch(wert[k])]));
    }
    return wert;
};

function fingerabdruck(einStand) {
    return crypto.createHash("sha256").update(JSON.stringify(kanonisch(einStand))).digest("hex");
}

// The published file: the fingerprint to compare, and the details behind it
// so the nightly run can say what changed, not only that something did.
function datei(einStand) {
    return { fingerprint: fingerabdruck(einStand), ...einStand };
}

// What differs between the stand on the live site and the one worked out
// from the shop, as sentences for the log of the nightly run (German, like
// everything Dan reads there).
function unterschiede(alt, neu) {
    if (!alt || alt.version !== neu.version) {
        return [`Die Datei auf der Website hat ein anderes Format (Version ${alt && alt.version} statt ${neu.version}).`];
    }
    const zeilen = [];

    const glasuren = [...new Set([...Object.keys(alt.glazes || {}), ...Object.keys(neu.glazes || {})])].sort();
    for (const glasur of glasuren) {
        const vorher = new Map(((alt.glazes || {})[glasur] || []).map((s) => [s.handle, s]));
        const jetzt = new Map(((neu.glazes || {})[glasur] || []).map((s) => [s.handle, s]));
        for (const [handle, stueck] of jetzt) {
            const war = vorher.get(handle);
            if (!war) {
                zeilen.push(`${glasur}: neu auf der Seite: „${stueck.title}“ (${stueck.price || "ohne Preis"}${stueck.available ? "" : ", ausverkauft"})`);
                continue;
            }
            if (war.available !== stueck.available) {
                zeilen.push(`${glasur}: „${stueck.title}“ ist ${stueck.available ? "wieder zu haben" : "jetzt ausverkauft"}`);
            }
            if (war.price !== stueck.price) {
                zeilen.push(`${glasur}: „${stueck.title}“ kostet ${stueck.price || "nichts mehr"} statt ${war.price || "nichts"}`);
            }
            if (war.title !== stueck.title) {
                zeilen.push(`${glasur}: „${war.title}“ heißt jetzt „${stueck.title}“`);
            }
        }
        for (const [handle, stueck] of vorher) {
            if (!jetzt.has(handle)) zeilen.push(`${glasur}: „${stueck.title}“ steht nicht mehr auf der Seite`);
        }
    }

    const vorher = alt.homeSoldOut || {};
    const jetzt = neu.homeSoldOut || {};
    for (const handle of [...new Set([...Object.keys(vorher), ...Object.keys(jetzt)])].sort()) {
        if (!(handle in vorher)) {
            zeilen.push(`Startseite: neue Kachel ${handle}${jetzt[handle] ? " (ausverkauft)" : ""}`);
        } else if (!(handle in jetzt)) {
            zeilen.push(`Startseite: die Kachel ${handle} gibt es nicht mehr`);
        } else if (vorher[handle] !== jetzt[handle]) {
            zeilen.push(`Startseite: ${handle} ${jetzt[handle] ? "ist jetzt ausverkauft" : "ist wieder zu haben"}`);
        }
    }
    return zeilen;
}

module.exports = { VERSION, KACHELN_JE_SET, handleAus, setLinks, ausverkauftLautShop, stand, ohnePreise, fingerabdruck, datei, unterschiede };
