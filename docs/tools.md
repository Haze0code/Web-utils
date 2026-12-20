# Tools in detail

[Back to the README](../README.md)

| Tool | What it does |
|---|---|
| Scraper | lists, tables, JSON-LD, microdata, embedded JSON, links, images (CSS backgrounds included), emails; custom selector (CSS / XPath, picked visually, columns of your choice) and pagination by URL pattern ({page}); automatic scrolling (infinite scroll, virtualized lists, inner scrolling areas, "load more"), pagination, normalized columns (numeric prices, ISO dates); CSV / JSON / clipboard export; photos of the results: thumbnails in the table, gallery, viewer (open the photo or the linked page, copy, edit, find in the page), batch or ZIP download with the table |
| Traffic | request capture through Chrome's debugger (current tab or all tabs): full headers, bodies, timings, redirects, WebSocket, iframes; Requests / Domains (third parties) / Endpoints views; filters, saved filters; copy as cURL / fetch / Python; HAR 1.2 and JSON export with secrets masked; comparison with the previous session, "Simulate in Mock", Server-Sent Events messages |
| Requests | HTTP call builder (method, params, headers, JSON / text / form body, Bearer / Basic / API key auth), `{{name}}` and dynamic variables, formatted response, history (50), saved requests, cURL import, copy as cURL / fetch / Python, replay from Traffic; environments, response tests (status, time, body, header, JSONPath), comparison with the previous response, import / export of Postman collections and environments |
| Technologies | more than 100 technologies (CMS, e-commerce, frameworks, libraries, analytics and advertising, consent, server, CDN…) with version, confidence level and evidence; implied technologies; overview of the security headers; CSV / JSON export |
| Network | DNS (A, AAAA, CNAME, MX, NS, TXT, SOA, CAA), IPs with hosting network (ASN, country, PTR), domain registration (RDAP), SPF / DMARC, certificates and subdomains (Certificate Transparency) with a check of those that answer, points of attention, JSON / CSV export |
| Audit | company profile from its site: identity (JSON-LD, meta), legal information (SIREN / SIRET / VAT validated by their check digits, RCS, capital, publication director, host), official French registry, contacts and social networks, technical side, domain, checklist, points of attention, Markdown / JSON export |
| API | understand a site's API from captured traffic: grouped endpoints (learned `/users/{userId}` paths), parameters, request and response schemas deduced from examples, pagination, rate limits, cache, protocols (REST, GraphQL, JSON-RPC, tRPC, SOAP), authentication (Bearer / JWT, API keys, cookies, CSRF); discovery without capture; documentation search (OpenAPI / Swagger, WordPress, OpenID Connect, GraphQL introspection) compared with the real API; export to OpenAPI 3 (JSON / YAML), Postman, TypeScript types, JavaScript client; client code per endpoint (fetch, axios, Python), comparison with the previous capture, light robustness test (GET) |
| Toolbox | local utilities: JWT (decode, verify HMAC, create), Base64, URL, JSON (format, JSONPath), regex, hashes (MD5, SHA, HMAC, files), dates and timestamps, generators (UUID v4/v7, passwords, tokens), text diff, IPv4/IPv6 CIDR, User-Agent decoder, QR codes; JSON / YAML / CSV conversion, SQL / HTML / XML / CSS formatting, escapes, cron in plain English, HTTP codes, Unix permissions, 2FA codes, SSH and RSA keys, AES encryption, text tools, tracker-free links, test data |
| Cookies | reading (this page, whole site, third parties, partitioned), classification (session, security, analytics, advertising…), attribute audit (Secure, HttpOnly, SameSite, prefixes, lifetime), JWT decoding, editing, adding, deleting, JSON / cookies.txt import, JSON / cookies.txt / header / curl export, live update |
| Storage | localStorage and sessionStorage (read, edit, delete, import / export), IndexedDB (databases, tables, samples), Cache API, service workers, quota; tokens and emails spotted |
| Security | headers (HSTS, CSP analyzed directive by directive, X-Frame-Options…), mixed content, forms, SRI, iframes, secrets exposed in the code (AWS, Stripe, GitHub, Slack, OpenAI…, values masked), vulnerable or outdated libraries, security.txt, score |
| SEO | title, description, canonical, robots, language, Open Graph, Twitter, hreflang, heading outline, structured data (JSON-LD, missing fields), robots.txt (is this page blocked?), sitemaps, Google and social network previews, score |
| Performance | carbon footprint per visit (Sustainable Web Design model, rated A+ to F), Core Web Vitals of the visit (LCP, CLS, INP, FCP, TTFB), loading stages, weight by type and third-party share, blocking resources, images too heavy or too large, long tasks, waterfall, CSV export |
| Accessibility | automatic WCAG checks (alt texts, names, labels, contrast, blocked zoom, headings, ARIA, keyboard, iframes, videos), element outlined in the page, contrast tester |
| Design | palette, fonts, sizes, weights, line heights, spacing, radii, shadows, CSS variables; token export as CSS, JSON or Tailwind configuration; "Create" part: gradient, shadow, fluid size (clamp), type scale, shades, tried live on an element of the page |
| Media | player for the page's video or music (title, artist, cover, playback, next track, volume, speed, loop), picture-in-picture; images (srcset, CSS backgrounds, lazy loading), videos, audio, icons, fonts, inline SVG; preview, filters, batch download to Downloads/web-utils, CSV list; current frame of a video |
| URL cleaner | Compare, restore and copy cleaned links. Set a profile, per-host exceptions and automatic cleanup for navigation or copied text. |
| Downloads | Transfer progress, queue controls, searchable history, CSV export, optional folders and local file verification |
| Videos | finds the videos of the page and its frames (files, HLS and DASH streams), choice of quality and language, download to a single MP4 or sound only as M4A, subtitles; reads a .m3u8, .mpd or .mp4 address; diagnosis when a video cannot be downloaded |
| Image studio | batch conversion to WebP / JPG / PNG, maximum width, height or weight, proportions, manual crop, rotation; full favicon set; 1200 × 630 share image; reading and lossless removal of hidden data (EXIF, GPS); slimmed-down SVG, as PNG, CSS or React component; still frames from a video |
| Links | inventory (internal, external, subdomains, email, anchors, nofollow), check for broken links and redirects, anchors without a target, links without text, tree, CSV export |
| Forms | fields and validation rules, filling in with fictional test data, revealing hidden fields, highlighting, "Open in Requests" (request prepared, not sent) |
| WebSocket / SSE | real-time connections captured by Traffic, live messages, filters by type, likely protocol (Socket.IO, GraphQL, STOMP…), export, console to connect and replay a message |
| Mock | rules by URL (contains, pattern, regex), method and type: simulated response, blocking, network error, delay, changes to the headers sent, redirect; log and counters; import / export of rules |
| Capture | visible part, full page or chosen element; annotations (frame, arrow, pencil, text, pixelated masking); dressing up (browser or phone frame, background, rounded corners); PNG, WebP, JPG, PDF or clipboard; video recording of a tab, a window or the screen |
| Archive | versions of the page or the domain in the Wayback Machine, by year, opening a version, comparing its text with the current page, archiving the current version |
| Monitor | periodic re-reading of a page (15 min to 1 week), area chosen by selector or in the page, notification and history of changes, alerts to Discord, Slack or any address |
| Report | Technologies, Security, SEO, Performance and Accessibility in one click, standalone HTML report printable to PDF |
| Emulation | device (iPhone, Pixel, iPad… or custom), slow network or offline, slowed-down processor, position, language, time zone, dark or light mode, reduced motion, forced colors, print, color-blind or blurred vision, JavaScript off |
| Site scripts | your CSS added on every load of a site (and its subdomains), ready-to-use examples; your JavaScript through chrome.userScripts (to allow in the extension's details) |
| Edit page | editable page text, hide elements by clicking, keep only one, find and replace, export of the modified HTML |
| Overlay | transparent mockup image (opacity, offset, difference mode), column grid and baseline, ruler (size, margins, padding, distances), color picker |
| Recorder | records clicks, typing, choices and navigation (never passwords), step-by-step replay, step editing, Playwright (JS, Python) and Puppeteer export, saved scenarios |
| Crawler | walks the site from a page and its sitemap (500 pages at most, at your pace), record per page, global findings (errors, duplicates, titles, slowness, depth…), CSV export and HTML report |
| Site tree | full map of a site from its sitemap (nested indexes, .gz) and its links; tree by address or by clicks, search, page titles; diagram; pages with errors, orphaned or contradictory; export as web page, PNG, SVG, CSV, text, Markdown, mind map, Mermaid, JSON and a new sitemap.xml |
| JS code | page scripts, build tool, libraries and versions, API addresses and secrets in the code, exposed source maps (original files, npm packages, ZIP download) |
| GraphQL | introspection, schema browsing, query generated in one click with its variables, sending, SDL export, handover to Requests |
| GDPR | consent manager, banner buttons (refusal on the first level), trackers and tracking cookies, legal links, cold test (no cookies, before any choice) |
| Markdown | main content, whole page or selection as Markdown (headings, lists, tables, code, images, links), with a YAML header |
| History | how each site's SEO, Security, Performance, Accessibility and GDPR scores change, curves, CSV export |
| Notes | notes and bookmarks per site, search across all notes, Markdown export |
| Settings | automatic analysis, backup and restore (merge or replace) of the extension's data |

## Home: drop, paste, favorites

Drop a file or paste some text on the home screen: the extension recognizes the content (image, video, JSON, YAML, CSV, cURL, link, JWT, SQL,
cron, IP address…) and suggests the right tools, already filled in. The star marks a tool as a favorite; the last five opened stay close at hand.

Tools are grouped by use. **Ctrl+K** opens a command palette from any screen. Shortcut to open the panel: **Alt+Shift+W** (can be changed in chrome://extensions/shortcuts).

## Automatic analysis

**Analyze automatically** is off by default. Videos can follow this choice, always scan or wait for a manual request. The size estimate has a separate switch. Automatic URL cleanup and cookie choices can run while the side panel is closed.

## Profiles, activity and backups

The home profile selector saves the previous layout and favorites before switching. Recent tools, language, permissions and privacy controls are shared. **Activity** shows download and checksum progress, alerts and notification status. Its history combines up to 50 saved videos, 100 URL cleanups and 100 consent attempts. Search and forget entries independently of Chrome’s history. A persistent banner is marked for review. A requested rejection records an attempted click.

**Settings** estimates local storage by group, excluding IndexedDB and downloaded files. Preview added, changed and removed keys before replacing. Replacement removes omitted groups. Merge combines favorites, site exceptions and note versions. Settings imports keep a temporary recovery journal until the active services have applied the changes. Keep a separate backup before replacing data.

Pause cleanup on the source domain to preserve outgoing links and selections. Exclude it to protect links to that destination too. Chrome navigation rules for outgoing clicks also match subdomains of the initiating domain.

## Where are the problems?

In Security, SEO, Performance, Accessibility, GDPR, JS code, Crawler and Report, each finding that can says **where** it is. The "Where?" button lists the locations: page element (with "Show in the page", which scrolls to it and outlines it in red for a few seconds), file and line number with an excerpt (sensitive values masked), address. A "→" link leads to the tool for digging deeper. Beyond five findings, a filter by severity appears.

Scores are indicative, computed from the findings (critical −15, to fix −6, advice −2).

## Secrets: three levels

- **Critical**: a real server secret that grants access (AWS, Stripe sk_, GitHub, Slack, OpenAI, Anthropic, SendGrid, private key, database connection string, Supabase service_role key). To revoke.
- **To fix**: hard-coded password or secret, token tied to a user, webhook.
- **Advice**: public key made for the browser (Google AIza, used by YouTube, Maps or Firebase; Stripe pk_; Mapbox; Sentry DSN; Supabase anon; any "apiKey"). It only needs to be restricted by site in the provider's console.

Values are never displayed in full, neither in the panel nor in the reports. Exports from Cookies, Storage and Settings do contain the real values.

## Scraper: good to know

- **Scrolling**: on by default for lists and tables. The panel scrolls the page and each inner scrolling area, reads the rows at every step (essential for virtualized lists, which remove from the DOM what leaves the screen), clicks "load more" while it works, then puts the page back. Maximum duration can be set (60 s by default); "Stop" interrupts cleanly.
- **Images**: `<img>` (lazy-load, `srcset`, `<picture>`), video posters and CSS background images (`background-image`, `data-bg`).
- **Columns**: named after their content (`price`, `date`, `title`, `rating`, `availability`, `booking_url`…). Links repeated in a card are merged; rare columns are offered but unchecked.
- **Normalized columns** (option): `price_value` and `price_currency` ("From $1,299.90" → 1299.9 USD), `date_start`, `date_end`, `date_time` ("March 3-5, 2026" → 2026-03-03 / 2026-03-05). French and English dates and prices are recognized. Without a year in the text, the date stays `MM-DD`: the year is not guessed. In `01/02/2026`, the day is read first. Original values are kept.

## Photos: good to know

- Images are read by the panel; if the site refuses, the open page reads them instead. The real file type decides the extension.
- "Original version" tries the address without the size written in it (WordPress, Shopify, Cloudinary, Wikimedia, Next.js, w / h parameters). If that fails, the displayed image is kept. A signed address is never changed.
- The Scraper's ZIP contains the table as CSV, with the image file name next to each row.
- EXIF removal: the pixels and the color profile do not change. The orientation is kept, otherwise the photo would show on its side.
- Animated GIF: only the first frame is converted. Chrome cannot create AVIF.

## Site tree: good to know

- "Quick" only reads the sitemap (50,000 addresses at most); without a sitemap, it follows the links of 40 pages. "Full" visits the pages, 200 by default and 2,000 at most, one request per page.
- `/a`, `/a/` and variants with trackers (`utm_`…) count as a single page. Subdomains are listed separately.
- "By clicks" places each page under the first one that leads to it from the start. Links added by JavaScript after loading are not seen.
- Orphan pages are only reported if the whole site was visited.

## URL cleaner

Find **URL cleaner** in **Tools** or search with Ctrl+K. Paste a URL or text, or use the active tab address. **Copy result** keeps the surrounding text. **Share list** removes the surrounding text and deduplicates URLs after cleaning.

| Profile | Fields removed |
|---|---|
| Light | Common trackers such as `utm_source` and `gclid` |
| Standard | Light plus known affiliate fields and site-specific tags such as YouTube’s `si` |
| Strict (new installs) | Standard plus `source`, `ref`, `referrer`, `referral`, `medium` and `campaign` |
| Custom | Standard plus up to 40 exact, case-sensitive names and an optional switch for the generic fields |

In **Custom**, enter names such as `partner, ref_code, ad.id` and choose **Save parameters**. Use letters A–Z, digits, underscores, dots or hyphens, up to 48 characters per name. The cleaner protects recognized signature and authentication fields.

### When cleanup runs

New installs enable navigation, dynamic replacement and copy cleanup. Updates keep existing choices. The dynamic option follows the navigation switch.

- **Dynamic replacement** handles page links and JavaScript URL changes without adding a history entry. It preserves the current page state and skips recognized signed links and changes to other destinations. **Exclude this site** disables automatic cleanup on the exact hostname. **Restore and exclude this site** reloads the matching original URL and adds the hostname to exceptions. Re-enable it under **Site exceptions**.
- **Undo** keeps one original and cleaned address pair for each action type in Chrome session storage per tab. Closing the tab clears those pairs. Private tabs skip undo and action logging.

- **Navigation** is optional. Chrome removes known fields on new top-level HTTP or HTTPS GET requests. It leaves page resources, form submissions using POST and encoded parameter names alone. The preview can additionally unwrap supported redirect links and clean some tracking fragments.
- **Copy selection** is optional. Select text on an ordinary web page and press Ctrl+C. When links change, the result is copied as plain text. The option does not monitor the clipboard or intercept the browser address bar. Refresh tabs opened before the extension was installed or reloaded.
- **Context menu** works independently. Right-click a link and choose **Web-utils → Copy cleaned link**.

For example, Strict changes `https://shop.example/item?id=7&source=chatgpt&ref=next` to `https://shop.example/item?id=7`. If the site needs `ref` for navigation, paste the original and choose **Always keep here** next to `ref`. The result then ends in `?id=7&ref=next`. The exception applies only to `shop.example`. Remove it under **Site exceptions**. To restore a field just once, uncheck **Remove**.

**History** records up to 100 navigation and copy cleanups. It lists hostnames, field names, cleanup method, time and redirect removal. Previewing a link alone does not create an entry. Use **Clear history** to delete these records without changing exceptions.

## Minimum cookie consent

**GDPR → Minimum cookies** runs automatically on ordinary web pages. It first looks for explicit rejection, then necessary cookies only, then preferences where all visible choices can be identified. It turns off recognized optional categories and selects explicit opt-outs. Contractual terms, forms and ambiguous choices require manual review.

The detector recognizes common OneTrust, Didomi, Cookiebot and Quantcast containers and a selection of localized button labels. Custom dialogs, unsupported languages and some embedded frames may need manual interaction. It does not modify browser permissions or revoke past decisions.

Use **Pause for 1 hour** or exclude an exact hostname. The cold test suppresses automated clicks in its tab during the audit. The optional local action history shows up to 100 attempted decisions by hostname, time and action type. A click does not establish that the site honored the choice.

## Downloads

Open **Extract → Downloads** or choose **All downloads** in Videos. The manager filters Chrome’s latest 500 records to downloads created by Web-utils, and combines them with video tasks and the last 50 completed videos. It merges matching Chrome IDs. Private windows show only active private transfers. Clearing video history leaves Chrome records and local files intact.

- The summary displays combined progress, speed and estimated remaining time where available. Unknown sizes or paused transfers can prevent a reliable estimate. Pause, resume and stop are available where supported. **Move to front** prioritizes a queued video without interrupting running transfers.
- Filter by name, domain, state, category, extension, date and minimum size. The saved volume and CSV export reflect the filtered list. The export excludes full source URLs and local paths. Domain information can be missing for generated files.
- Under **File organization**, enable type-specific subfolders such as `Web-utils/Images` and `Web-utils/Documents`. This applies only to future downloads. Existing relative folders are preserved within each category. Update the Windows host to 0.11 for yt-dlp videos and their accompanying subtitles.
- **Possible duplicates** flags matching names and sizes, including Chrome’s numbered copies. **Verify files** compares SHA-256 digests for files you select locally. Optionally enter an expected digest. Version 0.13 removes the old 128 MiB cap. The extension reads one file at a time in 4 MiB blocks using a dedicated worker. No file is deleted or uploaded.

Keep the panel open while checking files. Switching tools preserves the computation, selected files and results. Clear the selection to release them. Closing the panel ends verification. Background transfers are independent.

The displayed total is historical. Chrome can report a file as present or missing. Native files have unknown availability. Incomplete videos, missing subtitles and other warnings have separate filters and CSV labels. While sources remain in memory, retry a partial video or just the failed browser-managed subtitle tracks. Reopen the source after a restart. Native and segmented transfers require a fresh start.
- **Show in folder** is available for files managed by Chrome. The extension records the source hostname for new video jobs and uses the existing Chrome history for other downloads.

## Videos: good to know

YouTube session access is off by default. In **Videos → Video preferences**, you can allow a manual check or download from a YouTube tab to retry after a sign-in request. This gives the local yt-dlp host access to your session cookies in memory. Automatic estimates and private tabs are excluded. The permission and cookies are excluded from settings backups.

- Image and sound are copied as is, without re-encoding: fast and lossless. The assembler (`modules/videos/lib`) reads MPEG-TS (H.264, AAC) and fragmented MP4, and writes a classic MP4. A rare format is kept as `.ts`, which VLC can read.
- The extension assembles segments in temporary storage and removes the temporary file afterward. Downloads continue with the side panel closed. Keep Chrome running. Some sites need the source tab to remain open.
- Install the optional [Windows yt-dlp host](../extension/native-host/README.md) to check a page video's size, set a maximum resolution, and save selected subtitle tracks as separate files.
- New videos and subtitles go to Downloads by default. Chrome-managed downloads use Chrome's configured download location.
- The built-in assembler works with unencrypted recorded streams. Download only content you are authorized to save.
- A stream is only found once the player has requested it: start playback, then search again.

### Video preferences and batch downloads

- **Video preferences** saves a preferred resolution, HLS and DASH audio language, and separate subtitle languages such as `fr, en`. **Save and apply** updates detected sources.
- **yt-dlp format** defaults to Automatic. MP4 and MKV require the 0.10 native host and FFmpeg. Remuxing preserves the tracks without re-encoding and requires compatible codecs.
- **File size** can be checked automatically for a detected video page or a single embedded player when opening Videos. Automatic checks never request YouTube session cookies. The quality menu shows available estimates per resolution limit. Disable the option to check manually. Pasted addresses require a manual check.
- **Download batch** queues selected files or streams from the first 20 displayed sources. The total counts known sizes and flags missing estimates. Locked and live sources are excluded.
- **Duplicate checks** compare a digest of the source and selected options with active downloads and local history. Use **Download again** to repeat a completed transfer. Changed URLs can prevent matches.
- **Recovery** reconnects to direct files already handed to Chrome using the browser download ID. A paused transfer stays paused when Chrome supports it. If Chrome cancelled the transfer, use **Restart from beginning**. Expired URLs and separate subtitles may require reopening the source.

The background detector remembers the last 30 media responses per tab in session memory, reusing only entries from the last 30 minutes for the current document. Navigation and tab closure clear the cache. Recovery records omit source URLs and subtitle links. Private browsing skips background caching, recovery and history. Keep Chrome open for jobs still waiting in the queue, assembled HLS and DASH streams and yt-dlp transfers.

### Download queue

Open **Download settings** to choose 1–4 simultaneous transfers and 0–3 retries after temporary network failures. Both default to 2. Completion and failure notifications are optional. A retry may start from the beginning. Authentication failures and cancellations do not trigger automatic retries.

**Pause** frees a slot. **Resume** uses the next available slot in queue order. Chrome handles direct files, the stream assembler waits at a segment boundary and an updated yt-dlp host waits at a progress callback. A block already in flight can finish. Pause is unavailable during final assembly. **Cancel** removes a waiting transfer from the queue. **Retry** restarts a stopped or failed job while its source is still available in memory.

**Download history** retains the last 50 completed downloads with their time, file size, available resolution and saved subtitle filenames. Clearing history leaves the files on disk. Private downloads are excluded from persistent history and notifications.

### Diagnosis

It runs on its own when a video is unreadable, protected or live, and on request.

- **Format**: read from the first bytes, because the extension and the announced type are sometimes wrong.
- **Protection**: keys in HLS lists, `ContentProtection` in DASH streams, `pssh` and `schm` boxes in files. Named systems: Widevine, PlayReady, FairPlay, Clear Key, Primetime, Marlin, Verimatrix, WisePlay.
- **Network**: 401, 402, 403, 404, 410, 429 (with the requested delay), 451, 5xx, no response, page sent instead of the video.
- **Expired link**: deadline read in the address (simple parameter, Akamai, Amazon S3, CloudFront, JWT).
- The tool observes and explains. It requests no key or license and does not try to lift a protection. The copied report contains neither tokens nor address parameters.

## Capture, emulation and recording: good to know

- **Shared debugger**: Traffic, Mock, Emulation and Capture (full page, element) go through a single attach point (`background/debug-hub.js`); Chrome shows its "debugging" banner while one of them is active. DevTools open on the tab prevents the attach.
- **Video recording** uses Chrome's sharing picker: no extra permission. Closing the panel stops it and loses the video.
- **Picture-in-picture** requires a gesture in the page; the extension goes through the debugger (banner shown for a moment).
- **Mock** acts at the request stage (real responses are not modified) and stops if the service worker restarts; reload the page after turning it on.
- **Context menu**: copy an element's CSS selector, capture it, scrape the table or list under the cursor, open a link in Requests. A small content script only remembers the element of the last right click.

## API module: good to know

- **Three sources**: the traffic captured by the Traffic module (the richest: only it gives the bodies, hence the schemas), the page analysis (calls already made, API addresses found in the code: unconfirmed) and the documentation search.
- **Schemas are deduced from examples**: a field seen once may be optional, an enumeration rests on a few values. The exported OpenAPI describes what was seen, not the whole API.
- **Documentation search, after consent**: about twenty GET requests without cookies to the analyzed site (`/openapi.json`, `/swagger.json`, `/v3/api-docs`…) and, for GraphQL, a read query `{ __typename }` then an introspection. No fuzzing, no authentication bypass.
- **Robustness test**: 12 GET variants at most, only to be used on a site you are allowed to test.
- **No secret exported**: tokens, passwords, cookies, keys and JWTs are masked in the examples, schemas, Postman collections and OpenAPI.

## Traffic and Requests: good to know

- Traffic uses `chrome.debugger`. Closing Chrome's banner pauses the capture.
- Data stays in IndexedDB on your machine; retention: 10,000 requests per session, 3 sessions.
- Bodies are only kept for text types, up to 1 MB. Exports mask cookies, tokens and API keys by default, but not secrets inside a body.
- Requests sends calls from the panel with the extension's host permission: CORS does not apply.
- `fetch` forbids some headers (Cookie, Origin, Referer, User-Agent, Sec-*): they are ignored and the panel says so. `Set-Cookie` headers cannot be read.
- History and saved requests, credentials included, are stored unencrypted in `chrome.storage.local`. Response bodies are not kept.

## Toolbox: good to know

- Everything happens in the panel: no network request, nothing is sent or saved (only the last opened tool is remembered).
- Decoding a JWT is not verifying it: the signature is only checked for HS256, HS384 and HS512, with the secret you enter.
- Regexes run in a Worker with a 1.5 s limit: a pattern with catastrophic backtracking is interrupted instead of freezing the panel.
- MD5 and SHA-1 are for compatibility only.
- Ed25519 keys need Chrome 137; before that, use SSH RSA. Neither keys, 2FA secrets nor passwords are saved.
- `.wuenc` files: "WUE1", salt (16 bytes), vector (12), then AES-256-GCM. Key derived from the password with PBKDF2-SHA-256, 600,000 rounds.
- YAML reader: common use (anchors, blocks, inline lists). Custom tags and complex keys are refused with the line number.
- JSONPath covers the common subset (`$ . .. [] * [a,b] [i:j:k] [?()]` with comparisons, `&&`, `||`, `!`); no script functions.

## Audit module: good to know

- The company registry is the French one: foreign sites will have no registry record.
- It downloads up to 5 pages of the site (legal notice, contact, about, terms) and probes `robots.txt`, the sitemap and `security.txt`, without cookies.
- After consent, it queries `recherche-entreprises.api.gouv.fr` with the SIREN found on the site, plus the Network module's services with the domain name.
- A number is only kept if it is valid; invalid numbers are reported.
- Points of attention are automatic findings to check: this is not legal advice.
- The profile may name the directors published in the registry: use it in compliance with the GDPR.

## Network module: good to know

- A browser can neither send DNS queries nor read a TLS certificate: the module queries public services. **The domain name** (never the full URL or the cookies) is sent to Cloudflare DNS (Google DNS as a backup), crt.sh and rdap.org. A consent screen appears on first use; consent can be withdrawn.
- The certificates shown are those issued for the domain, not necessarily the one served right now. crt.sh is often slow or overloaded.
- Subdomains come from certificates: those without a public certificate do not appear, and some listed names may no longer exist.

## Technologies module: good to know

- The analysis reads the tab's code and global variables and sends one request to the page's URL, without cookies, to read the server headers.
- The fingerprint database is in `extension/src/modules/tech/lib/techs.js`: adding a technology = adding an entry.
- HttpOnly cookies and `Set-Cookie` are not visible: some server-side detections may be missing.

## Other requests sent

- **Archive** only queries archive.org after a click.
- **Security** and **SEO** read the site's scripts, /.well-known/security.txt, /robots.txt and the sitemap, without cookies.
- **Links** sends one request per checked link (400 at most); **Crawler** one per page, without cookies by default. Only explore sites you are allowed to analyze.
- **Monitor** reads the page without cookies and without running its JavaScript: choose an area present in the HTML.
