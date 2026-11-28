# Matthew Freed Pottery

Website des Töpferstudios von Matthew Freed in Vancouver: [matthewfreed.ca](https://matthewfreed.ca). Der Shop liegt getrennt auf Shopify ([shop.matthewfreed.net](https://shop.matthewfreed.net)).

Matthew pflegt die Inhalte selbst im CMS unter [matthewfreed.ca/admin/](https://matthewfreed.ca/admin/). Dan betreut die Technik.

## Aufbau

| Teil | Technik |
|---|---|
| Seitengenerator | [Eleventy 3](https://www.11ty.dev/), Templates in Nunjucks |
| CMS | [TinaCMS](https://tina.io/) über TinaCloud (seit `v2.1.0`, vorher Decap), siehe ADR 0001 |
| Styles | Tailwind CSS 4 über PostCSS |
| Bilder | `@11ty/eleventy-img` über den Shortcode `{% img %}`: AVIF, WebP und JPG in acht Breiten |
| Hosting | Netlify, Build bei jedem Push auf `main` |
| Formulare | Netlify Forms (Kontaktseite, mit reCAPTCHA) |

```
src/
  views/            Seiten (Markdown mit Front Matter, von Tina gepflegt)
    _data/          Daten: Termine, Galerie, globale Einstellungen, Sold-out-Abfrage
    _includes/      Layouts und Partials
  images/           Medienordner von Tina (Originale, auch unter /images/ ausgeliefert)
  assets/           Favicons, eigene Schriften (Fraunces, Karla)
  javascript/       Browser-Skripte, ausgeliefert unter /js/
  styles/main.css   Tailwind-Einstieg
tina/               Tina-Schema: config.ts, collections/, fields/
scripts/            Hilfsskripte (siehe unten)
test/               Tests mit node:test
docs/               ADRs, Feature-Tickets, Specs und Pläne
_archive/           alte Daten aus der Decap-Zeit
```

Die Filter in `.eleventy.js` sind absichtlich nachsichtig: Fehlt in einem CMS-Eintrag ein Bild, ein Alt-Text oder ein Datum, bricht der Build nicht ab. Der Eintrag fällt weg oder bekommt einen Standardtext, und das Build-Log nennt die Seite.

Fachbegriffe wie Market, Event und Shop set stehen in [`CONTEXT.md`](CONTEXT.md).

## Befehle

Node-Version steht in `.nvmrc`. Zuerst `npm install`.

| Befehl | Zweck |
|---|---|
| `npm run dev` | Tina-Entwicklungsserver plus Eleventy mit Live-Neuladen, Admin unter `/admin/` |
| `npm run build` | Produktions-Build wie auf Netlify, mit Tina-Admin (braucht `TINA_TOKEN`) |
| `npm run build:site` | nur die Website, ohne Tina |
| `npm test` | alle Tests in `test/` |
| `npm run typecheck` | TypeScript-Prüfung des Tina-Schemas |
| `npm run shop:check` | vergleicht die Shop-Artikel der Startseite mit dem Shop, schreibt `reports/shop-check.html` |
| `npm run map:preview` | erzeugt das Kartenbild der Kontaktseite neu aus OpenStreetMap (nach einem Umzug) |
| `npm run tina:roundtrip` | liest ein Tina-Dokument und speichert es zurück; der Inhalt muss gleich bleiben (braucht `npm run dev`) |
| `npm run go-live -- check` | Probelauf des Livegang-Skripts (Skill `tina-livegang`) |

## Umgebungsvariablen

Werden auf Netlify gesetzt, nie ins Repo geschrieben.

| Variable | Wofür |
|---|---|
| `TINA_TOKEN` | Lesezugriff von TinaCloud beim Build |
| `NEXT_PUBLIC_TINA_CLIENT_ID` | TinaCloud-Projekt, hat einen Standardwert in `tina/config.ts` |
| `HEAD` / `GITHUB_BRANCH` | Branch, den Tina bearbeitet. Netlify setzt `HEAD`, lokal gilt `GITHUB_BRANCH` oder `main` |
| `COMMIT_REF` | von Netlify gesetzt, erscheint in `/build.txt` |
| `UMAMI_WEBSITE_ID` | Umami-Messung (siehe unten). Auf Netlify nicht als geheim markieren, sonst landet der Wert als Sternchen im HTML |
| `UMAMI_SCRIPT_URL` | optional, Adresse des Umami-Skripts. Standard ist `https://cloud.umami.is/script.js` |

## Konventionen

- Commit-Nachrichten auf Deutsch im Format `typ(bereich): …`. Code-Kommentare und Testnamen auf Englisch, Inhalte der Website ebenfalls.
- Commits, die die Website nicht ändern (Doku, Skripte, Tests), bekommen `[skip netlify]`, damit keine Build-Minuten verbraucht werden.
- Keine Dienste von Google beim Seitenaufruf: Schriften kommen von der eigenen Seite, die Karte ist ein Bild mit Link. Ein Test prüft das (`test/no-google-on-load.test.mjs`). reCAPTCHA im Kontaktformular bleibt die einzige Ausnahme (Ticket 0005).
- Releases sind annotierte Tags im Schema `vMAJOR.MINOR.PATCH` auf `main`. Vor einem Release wird der bisherige Live-Stand getaggt, damit er wiederherstellbar bleibt. Reine Build-Korrekturen ohne sichtbare Änderung bekommen keinen Tag.
- Größere Entscheidungen werden als ADR unter `docs/adr/` festgehalten, Ideen für später als Ticket unter `docs/feature/`.
- Wer das Tina-Schema unter `tina/collections/` ändert, muss `tina/tina-lock.json` mitliefern. TinaCloud liest das Schema aus dieser Datei, nicht aus dem TypeScript; fehlt die Änderung dort, bricht `tinacms build` auf Netlify mit `ERR_CLOUD_CHECK_FAILED` ab. Geschrieben wird die Datei nur von `tinacms dev`, nicht von `tinacms build`. Ohne laufenden Dev-Server lässt sie sich nach einem `npx tinacms build --skip-cloud-checks` aus den drei erzeugten Dateien zusammensetzen: `{ schema, lookup, graphql }` aus `tina/__generated__/_schema.json`, `_lookup.json` und `_graphql.json`.
- Vor dem Push einer Schema-Änderung lohnt `npm run build` statt `npm run build:site`: nur der volle Befehl ruft `tinacms build` auf und findet solche Fehler lokal.

## Stand

Letztes Release: `v2.5.0` (28.11.2026).

- **Tina-Migration:** live seit `v2.1.0`, siehe [Checkliste](docs/superpowers/plans/2026-09-17-tina-umstellung-checkliste.md).
- **Ohne Google beim Seitenaufruf** (Ticket 0005): live seit `v2.3.0`.
- **Messung von Klicks und Verkäufen:** live seit `v2.4.0` (ADR 0004). Die Messung kommt ohne Cookies und ohne Banner aus: Jeder Shop-Link bekommt UTM-Parameter mit seiner Platzierung, dazu zählt Umami Cloud sechs Ereignisse (`firing-shown`, `firing-seen`, `shop-click`, `directions`, `glaze-slider`, `contact-sent`). Die erste Auswertung steht ab dem 25.10.2026 an, siehe [Plan](docs/superpowers/plans/2026-09-17-klicks-und-verkaeufe.md).
- **Eigene Seite je Glasur:** live seit `v2.5.0` (ADR 0006). Jede der sechzehn Glasuren hat eine Seite unter `/collections/<name>/`. Ihre Stücke kommen beim Build aus dem Shop, zugeordnet über das Shopify-Tag: alle verfügbaren, ausverkaufte nur zum Auffüllen auf vier. Die Reihe endet mit der Marktkachel und dem nächsten Markt. Im CMS liegen Glasuren und die Texte ihrer Seiten unter „Collections · Glazes“. Vor einem Release zeigt `npm run shop:check`, ob jede Glasur ihr Tag im Shop findet.
