# Development

[Back to the README](../README.md)

The extension uses native ES modules without a build step. The Downloads worker includes [vendored SHA-256 modules](../extension/src/vendor/noble-hashes/README.md) under the [MIT license](../extension/src/vendor/noble-hashes/LICENSE). No dependency download is required at runtime. Use `npm install` for the tests.

## Panel language and layout

The panel entry point resolves the stored language before importing the registry. Use the helper in `core/locale.js` for interface text, for example `trUi('Save', 'Enregistrer')`. Keep IDs, message types, selectors and user-provided values independent of the language. Functions serialized into the page cannot use imported helpers. Pass any required labels as arguments.

The home screen keeps `panel:favs` and `panel:recents` separate from `panel:layout` and `panel:language`. The layout stores hidden IDs so new tools are visible by default. Run the dashboard tests when editing groups or shortcuts.

## Adding a tool

1. Write a module in `extension/src/modules/<name>/` that exports `mount(el, ctx)` (and, optionally, `peek(ctx)` for the launcher badge).
2. Add it to `extension/src/core/registry.js`, and to a group in `extension/src/panel/groups.js`.

Keep the logic in `lib/` as pure functions, so it can be tested under Node. Functions injected into a page must be self-contained: no reference to anything outside them.

## Tests

```
npm install
npm test
```

Everything runs under Node: pure functions directly, injected functions in jsdom, Chrome and the network simulated.

| File | Covers |
|---|---|
| `run.mjs` | scraper detectors on the pages of `tests/fixtures/` |
| `scraper-more.mjs` | prices and dates, scrolling (one part is skipped: it needs a page that is not published here) |
| `traffic.mjs` | debugger events (CDP) replayed on a fake IndexedDB, analysis, HAR, code snippets |
| `requests.mjs` | variables, cURL import, sending |
| `api.mjs` | schema inference, paths, API model, discovery, exports without leaking secrets |
| `tech.mjs` | fingerprint database and detection engine |
| `network.mjs` | DNS, SPF/DMARC, ASN, RDAP, certificates |
| `audit.mjs` | SIREN/VAT validation, legal and contact extraction, registry |
| `toolbox.mjs`, `tools4.mjs` | utilities, with the official vectors for MD5, SHA, HMAC, JWT and TOTP; Image studio, home recognition |
| `tools.mjs`, `tools2.mjs`, `tools3.mjs` | the other modules, location of findings, secret levels |
| `tree.mjs` | sitemaps, trees, exports on a fictional site |
| `downloads.test.mjs` | Download ownership, folder routing, filters, deduplication, ETA and local file verification |
| `cleaner-downloads.test.mjs` | URL profiles, site exceptions, queue controls, retries and private downloads |
| `videos.mjs`, `diagnose.mjs` | reading, splitting and assembling streams made in the test; diagnosis |

To try the panel without loading the extension, the test bench simulates the `chrome.*` APIs around a target page:

```
node tests/harness/server.mjs
```

then open http://localhost:5173/tests/harness/outer.html.

The bench does not replace a real Chrome: check there anything that touches `chrome.debugger`, downloads, alarms, notifications or the service worker.

## Structure

```
extension/
  manifest.json
  src/
    background/     service worker: shared debugger, mock, captures, monitoring, emulation, recorder, menus; traffic/ for the CDP capture
    offscreen/      offscreen document (parses the HTML of monitored pages)
    content/        ctx.js: element of the last right click
    core/           module registry, page access, exports, DOM helpers, shared interface (ui.js), element picker
    panel/          launcher, groups and search, Ctrl+K palette
    modules/        one folder per tool: lib/ (pure logic or injected functions) + ui.js
tests/              tests, test pages, test bench
```
