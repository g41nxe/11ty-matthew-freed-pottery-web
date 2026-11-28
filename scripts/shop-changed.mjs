// Has the shop changed since the site was last built? The site shows pieces,
// prices and "Sold out" as they were at build time, and it is built only when
// someone pushes or Matthew saves in the CMS. This script asks the shop the
// way the build does, works out what the pages would show now, and compares
// that with /shop-stand.json on the live site. It triggers nothing itself:
// the workflow .github/workflows/shop-abgleich.yml reads the result and calls
// the Netlify build hook only when something changed.
//
//   node scripts/shop-changed.mjs                  compares with the live site
//   node scripts/shop-changed.mjs --site <url>     compares with another host
//   node scripts/shop-changed.mjs --file <path>    compares with a local build
//                                                  (dist/shop-stand.json)
//
// Exit code 0: the comparison worked; the last line says "geändert" or
// "unverändert", and on GitHub the step output `changed` is "true" or "false".
// Exit code 2: no comparison was possible -- the shop did not answer, it sent
// prices in another currency than Canadian dollars, or the file is missing.
// Then `changed` is "false": without a comparison nothing is built, and the
// run turns red so it does not go unnoticed for weeks.
//
// Needs nothing from node_modules, so the workflow can run it right after the
// checkout without installing anything.
import fs from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
// The same modules the build uses: which pages are asked, how products become
// pieces, which pieces a glaze page shows, and how all of it is fingerprinted.
const shopPieces = require("../src/views/_data/shopPieces.js");
const glazePages = require("../src/views/_data/glazePages.js");
const shopSets = require("../src/views/_data/shopSets.js");
const shopStand = require("../src/lib/shopStand.js");

const args = process.argv.slice(2);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const SITE = (option("--site") || "https://matthewfreed.ca").replace(/\/+$/, "");
const FILE = option("--file");
const VERSUCHE = 3;
const PAUSE_MS = 4000;

// One request, tried again after a pause: a single slow answer at night
// should not make the run fail. The headers are the ones the caller hands in
// and nothing else: for the shop, shopPieces.produkte() decides them, so this
// request is the one the build sends (country parameter, localization cookie).
async function holeJson(url, headers = {}) {
    let letzter;
    for (let versuch = 1; versuch <= VERSUCHE; versuch++) {
        try {
            const antwort = await fetch(url, {
                signal: AbortSignal.timeout(15000),
                headers,
                cache: "no-store",
            });
            if (!antwort.ok) {
                const fehler = new Error(`HTTP ${antwort.status}`);
                fehler.status = antwort.status;
                throw fehler;
            }
            return await antwort.json();
        } catch (fehler) {
            letzter = fehler;
            // A missing file stays missing; asking again only takes time.
            if (fehler.status === 404) break;
            if (versuch < VERSUCHE) await new Promise((fertig) => setTimeout(fertig, PAUSE_MS));
        }
    }
    throw letzter;
}

// What GitHub shows: the step output the workflow decides on, and a summary
// on the page of the run. Locally neither file exists and nothing is written.
function melde(changed, zeilen) {
    if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `changed=${changed}\n`);
    if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, zeilen.join("\n") + "\n");
}

function ohneVergleich(grund) {
    console.log(`Kein Vergleich möglich: ${grund}`);
    console.log("Ergebnis: nichts ausgelöst.");
    if (process.env.GITHUB_ACTIONS) console.log(`::error title=Abgleich mit dem Shop::${grund}`);
    melde(false, ["### Kein Vergleich möglich", "", grund, "", "Es wurde nichts ausgelöst."]);
    process.exit(2);
}

// 1. The shop, as the build asks it.
let produkte;
try {
    produkte = await shopPieces.produkte(holeJson);
} catch (fehler) {
    ohneVergleich(`Der Shop hat nicht geantwortet (${fehler.message}).`);
}
// An empty list is an answer, but not one to build on: the pages would lose
// every piece. The shop has around 200 products.
if (!produkte.length) ohneVergleich("Der Shop hat geantwortet, aber kein einziges Produkt geliefert.");
// Shopify converts prices into the currency of the market it places the caller
// in, and GitHub's runners stand in the United States like Netlify's builders.
// The request pins Canada; if the answer is converted all the same, its prices
// are not the ones the site shows, and every night would look like a change.
// Better no comparison than a build per day.
if (shopPieces.umgerechnet(produkte)) {
    ohneVergleich("Der Shop hat umgerechnete Preise geliefert, nicht kanadische Dollar. Mit ihnen sähe jeder Preis wie eine Änderung aus.");
}

// 2. What the pages would show with that answer.
const seiten = glazePages.mitStuecken(glazePages.seiten, shopPieces.gruppiere(produkte));
const links = shopStand.setLinks(shopSets.visible);
const jetzt = shopStand.datei(
    shopStand.stand(seiten, shopSets.visible, shopStand.ausverkauftLautShop(links, produkte))
);

// 3. What the live site shows.
const quelle = FILE || `${SITE}/shop-stand.json`;
let live;
try {
    live = FILE ? JSON.parse(fs.readFileSync(FILE, "utf8")) : await holeJson(quelle);
} catch (fehler) {
    ohneVergleich(
        fehler.status === 404 || fehler.code === "ENOENT"
            ? `${quelle} gibt es nicht. Die Datei entsteht beim Build; ist der Stand mit dem Abgleich schon veröffentlicht?`
            : `${quelle} war nicht zu lesen (${fehler.message}).`
    );
}
if (!live || typeof live.fingerprint !== "string") ohneVergleich(`${quelle} enthält keinen Fingerabdruck.`);
// The same trouble on the other side: a build that got converted prices shows
// none at all (gruppiere in shopPieces.js). A rebuild would get the same
// answer and change nothing, so it is not worth a build -- but worth a red run.
if (shopStand.ohnePreise(live)) {
    ohneVergleich(`${quelle} führt kein Stück mit Preis: Der Build hat vom Shop umgerechnete Preise bekommen und zeigt deshalb keine. Ein Neubau änderte daran nichts.`);
}

// 4. The comparison.
const kurz = (abdruck) => abdruck.slice(0, 12);
const stuecke = Object.values(jetzt.glazes).reduce((summe, liste) => summe + liste.length, 0);
console.log(`Shop:     ${produkte.length} Produkte, daraus ${stuecke} Stücke auf ${Object.keys(jetzt.glazes).length} Glasurseiten und ${Object.keys(jetzt.homeSoldOut).length} Kacheln der Startseite`);
console.log(`          Fingerabdruck ${kurz(jetzt.fingerprint)}`);
console.log(`Website:  ${quelle}`);
console.log(`          Fingerabdruck ${kurz(live.fingerprint)}`);

// A tile of the home page whose product the shop's list does not hold counts
// as available here. If the build disagrees (it asks each product on its
// own), this would be a difference every night; say so instead of hiding it.
const bekannt = new Set(produkte.map((produkt) => produkt.handle));
const fremd = [...new Set(links.map(shopStand.handleAus).filter((handle) => handle && !bekannt.has(handle)))];
if (fremd.length) {
    console.log(`Hinweis:  ${fremd.length} Kachel(n) der Startseite stehen nicht in der Produktliste des Shops und gelten als verfügbar: ${fremd.join(", ")}`);
}

if (jetzt.fingerprint === live.fingerprint) {
    console.log("Ergebnis: unverändert. Die Website zeigt, was der Shop führt; kein Neubau nötig.");
    melde(false, ["### Unverändert", "", "Die Website zeigt, was der Shop führt. Kein Neubau nötig."]);
    process.exit(0);
}

const zeilen = shopStand.unterschiede(live, jetzt);
if (!zeilen.length) zeilen.push("Der Fingerabdruck weicht ab, ohne dass sich ein einzelner Unterschied benennen lässt.");
console.log(`Geändert (${zeilen.length}):`);
for (const zeile of zeilen) console.log(`  - ${zeile}`);
console.log("Ergebnis: geändert. Ein Neubau bringt die Website auf den Stand des Shops.");
melde(true, [`### Geändert (${zeilen.length})`, "", ...zeilen.map((zeile) => `- ${zeile}`)]);
