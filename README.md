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
| Hosting | Netlify, Build bei jedem Push auf `main` und einmal täglich, wenn sich der Shop geändert hat (siehe unten) |
| Formulare | Netlify Forms (Kontaktseite, mit reCAPTCHA) |

```
src/
  views/            Seiten (Markdown mit Front Matter, von Tina gepflegt)
    _data/          Daten: Termine, Galerie, globale Einstellungen, Stücke und Sold-out aus dem Shop
    _includes/      Layouts und Partials
  images/           Medienordner von Tina (Originale, auch unter /images/ ausgeliefert)
  assets/           Favicons, eigene Schriften (Fraunces, Karla)
  javascript/       Browser-Skripte, ausgeliefert unter /js/
  styles/main.css   Tailwind-Einstieg
  lib/              Code, den Build und Skripte teilen (Fingerabdruck des Shop-Stands)
.github/workflows/  der tägliche Abgleich mit dem Shop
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
| `npm run shop:changed` | prüft, ob der Shop etwas anderes führt, als die Live-Seite zeigt (der tägliche Abgleich, von Hand) |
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

## Täglicher Abgleich mit dem Shop

Stücke, Preise und „Sold out“ der sechzehn Glasurseiten und das Sold-out-Label der Startseite liest die Website beim Build aus dem Shop (ADR 0006). Gebaut wird aber nur bei einem Push oder wenn Matthew im CMS speichert. Damit die Seiten nach einem Markttag nicht alt bleiben, vergleicht ein GitHub-Actions-Lauf einmal in der Nacht Shop und Website und baut nur dann neu, wenn sich etwas geändert hat. Ein ruhiger Tag kostet keine Build-Minute.

So arbeitet er:

1. **Der Build** veröffentlicht neben der Website die Datei [`/shop-snapshot.json`](https://matthewfreed.ca/shop-snapshot.json): je Glasurseite die gezeigten Stücke mit Handle, Titel, Preis und Verfügbarkeit, dazu für die sichtbaren Shop-Sets der Startseite, welche der vier Kacheln „Sold out“ tragen, und über allem ein Fingerabdruck (SHA-256).
2. **Das Skript** `scripts/shop-changed.mjs` fragt den Shop wie der Build (`/collections/all/products.json`, seitenweise), berechnet daraus denselben Stand und vergleicht dessen Fingerabdruck mit dem der Live-Datei. Weicht er ab, nennt es die Unterschiede Stück für Stück.
3. **Der Workflow** `.github/workflows/shop-abgleich.yml` läuft täglich um 10:17 UTC (02:17 in Vancouver, im Sommer 03:17), führt das Skript aus und ruft nur bei einer Änderung den Netlify-Build-Hook auf. Der Deploy heißt in Netlify „Täglicher Abgleich mit dem Shop“.

Build und Skript rechnen mit demselben Modul (`src/lib/shopSnapshot.js`) und denselben Regeln (`shopPieces.js`, `glazePages.js`), damit „geändert“ für beide dasselbe heißt. Das gilt auch für das Sold-out-Label der Startseite: `soldOut.js` liest es aus derselben Produktliste und mit derselben Funktion wie das Skript, nicht mehr mit einer Anfrage je Stück. Der Shop drosselt viele gleichzeitige Anfragen; ein gedrosseltes Stück stand dann als verfügbar auf der Seite, und der Abgleich hätte dafür jede Nacht einen Build ausgelöst. Nicht im Fingerabdruck stehen Fotos und Bildbeschreibungen: Ein neues Foto wartet auf den nächsten Build, der ohnehin kommt.

Shopify rechnet Preise in die Währung des Marktes um, in dem es den Anfragenden vermutet, und GitHubs Runner stehen wie Netlify in den USA. Das Skript baut deshalb keine eigene Anfrage, sondern benutzt `produkte()` aus `shopPieces.js`: dieselbe Adresse mit `country=CA` und dasselbe Länder-Cookie wie der Build. Kommen trotzdem umgerechnete Preise zurück, oder zeigt die Website keine Preise, weil schon der Build umgerechnete bekam, vergleicht es nicht: Jeder Preis sähe sonst jede Nacht wie eine Änderung aus.

Antwortet der Shop nicht, liefert er kein einziges Produkt, kommen die Preise nicht in kanadischen Dollar oder fehlt die Datei auf der Website, wird nichts ausgelöst. Der Lauf endet dann rot und nennt den Grund, und GitHub meldet ihn wie jeden fehlgeschlagenen Lauf (Mail, sofern die Benachrichtigungen für Actions eingeschaltet sind). Ein Build, den ein Build-Hook gestartet hat, fragt den Shop frisch statt aus dem Stunden-Cache (`cacheDauer` in `shopPieces.js`), sonst ginge der alte Stand noch einmal online.

**Einmal einrichten** (beides macht Dan, die Hook-Adresse ist ein Geheimnis und gehört nicht ins Repository):

1. Netlify: *Project configuration → Build & deploy → Continuous deployment → Build hooks → Add build hook*. Name etwa „Shop-Abgleich“, Branch `main`. Die angezeigte Adresse (`https://api.netlify.com/build_hooks/…`) kopieren.
2. GitHub: *Settings → Secrets and variables → Actions → New repository secret*. Name `NETLIFY_BUILD_HOOK`, Wert die Adresse, ohne Parameter dahinter.

Fehlt das Secret, endet der Lauf grün mit dem Hinweis, dass kein Neubau ausgelöst wurde.

**Von Hand starten:** GitHub → *Actions → Täglicher Abgleich mit dem Shop → Run workflow*. Das Häkchen „Neubau auch ohne Änderung auslösen“ ruft den Hook in jedem Fall auf, auch wenn der Vergleich scheitert (etwa solange die Live-Seite noch keine `/shop-snapshot.json` hat; der Lauf bleibt dann rot). Es ist zum Testen der Einrichtung gedacht und kostet einen Build. Die Seite des Laufs zeigt, was sich geändert hat. Lokal geht derselbe Vergleich ohne Auslösen:

```
npm run shop:changed                                # gegen die Live-Seite
npm run shop:changed -- --file dist/shop-snapshot.json # gegen einen lokalen Build
```

**Abschalten:** GitHub → *Actions → Täglicher Abgleich mit dem Shop → ⋯ → Disable workflow*, ohne Code zu ändern. Wieder einschalten an derselben Stelle. Wer nur das Auslösen stoppen will, löscht das Secret: Der Vergleich läuft dann weiter und baut nichts.

Zu wissen: GitHub startet geplante Läufe bei Last verspätet. In einem öffentlichen Repository schaltet es sie nach 60 Tagen ohne Aktivität ab; Matthews Speichern im CMS zählt als Aktivität. Steht der Workflow unter *Actions* als abgeschaltet da, genügt „Enable workflow“.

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
