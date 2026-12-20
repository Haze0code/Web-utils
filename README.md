# Web-utils

A Chrome extension that brings 42 web tools together in a side panel: analyze a page, extract its data, follow its
requests, edit its images, download its videos.

## What's new in 0.14.0

- Choose Developer, Privacy, Media or Office on the home screen. Each profile keeps its own layout and favorites. Personal restores your starting layout. Try searching for “compare two files” or “compress a picture”.
- Open **Activity** for tasks, alerts, searchable history and diagnostics. Check the updated Windows host, yt-dlp, FFmpeg and FFprobe without submitting a link. Forget an individual entry without deleting files.
- Notes preserve conflicting versions across panels. **Settings** shows storage by group, previews imports and rolls back failed restores. Imported cleanup rules and queue limits take effect immediately.
- Video detection, automatic estimates and optional YouTube sign-in are separate settings. Downloads distinguish missing segments and subtitles, including in CSV exports. SHA-256 checks continue when switching tools while the panel stays open.

## Install

The extension is not on the Chrome Web Store. It needs Chrome 125 or later.

1. Download the project: **Code** button, then **Download ZIP**, and unzip it.
2. Open `chrome://extensions` and turn on **Developer mode**, at the top right.
3. Click **Load unpacked** and choose the `extension/` folder.
4. Click the Web-utils icon: the panel opens.

The browser extension needs no build. The optional [Windows yt-dlp host](extension/native-host/README.md) handles downloads from sites supported by yt-dlp.

## Customize the home screen

Choose **Customize** beside the title to switch between English, French and the browser language. The panel defaults to English when the browser language is unsupported. **Apply** saves locally. Changing language reloads the panel. Some diagnostic output and external service messages retain their original language.

- Hide tools, reorder sections, collapse groups, switch to a compact list or hide the recent tools and drop area. Hiding the drop area also stops home-screen paste detection.
- Star a tool to pin it. Reorder favorites with the arrows. **Alt+1** through **Alt+9** open the first nine visible favorites while the panel has focus. Shortcuts ignore text fields and can be turned off.
- Hidden tools do not appear in home search or automatic home previews. **Ctrl+K** still opens them. Background features keep their own settings.
- Resetting the layout preserves favorites and language. Settings backups include these preferences when the home group is selected.

## The tools

`Ctrl+K` opens the search from any screen. On the home screen, drop a file or paste some text: the extension suggests the right tool.

### Analyze the page

- **Report**: full page report in one click
- **Crawler**: crawl the whole site and audit every page
- **Site tree**: full map of a site, as a tree or a diagram
- **Technologies**: site stack, versions and trackers
- **SEO**: tags, headings, structured data, robots and sitemap
- **Performance**: Core Web Vitals, weight, blocking resources
- **Accessibility**: contrast, alt text, labels, ARIA
- **Security**: headers, CSP, exposed secrets, vulnerable libraries
- **GDPR**: consent, banner, trackers before opt-in
- **Design**: colors, fonts, CSS tokens, gradients and shadows
- **JS code**: bundles, libraries, exposed source maps
- **Audit**: company profile built from its website

### Extract

- **Scraper**: extract lists, tables and structured data from the page
- **Markdown**: the page as clean Markdown
- **Media**: player, picture-in-picture, images, videos, SVG, downloads
- **Downloads** tracks transfers, filters history, organizes new files and checks SHA-256 digests locally, including large videos. You can track progress, cancel a check and copy the result.
- **Videos** detects videos and queues downloads with quality, audio and subtitle options.
- **Links**: broken links, redirects and tree view
- **Forms**: fields, hidden fields, test data filling

### Network and API

- **Traffic**: capture and analyze network requests
- **Requests**: build and replay API calls
- **API**: endpoints, schemas, authentication, documentation
- **GraphQL**: schema, explorer and query sending
- **WebSocket / SSE**: live real-time messages, sending and replay
- **Mock**: simulate, block or slow down requests
- **Network**: DNS, certificates, subdomains, IP

### Browser

- **Cookies**: read, edit, audit and export cookies
- **Storage**: localStorage, IndexedDB, caches and service workers
- **Capture**: full page, element or video, with annotations
- **Emulation**: mobile, slow network, language, location, color blindness
- **Edit page**: edit text, hide blocks, replace
- **Overlay**: see-through mockup, grid, ruler, color picker
- **Site scripts**: your own CSS and JavaScript applied to a site
- **Recorder**: record a journey, replay it, export to Playwright

### Over time

- **Monitor**: get notified when a page changes
- **History**: how each site's scores change over time
- **Archive**: past versions of the page (Wayback Machine)

### Tools

- **Image studio**: compress, convert, favicons, share image, EXIF
- **URL cleaner** removes tracking and affiliate parameters, restores individual fields, remembers exceptions by host, and creates deduplicated link lists.
- **Toolbox**: convert, format, generate, encrypt, calculate
- **Notes**: notes and bookmarks per site
- **Settings**: back up and restore the extension's data

Each tool in detail, with its limits: [docs/tools.md](docs/tools.md).

## Clean and share links

Open **Tools → URL cleaner**. Paste links or select **Use current tab URL**. Compare the original with the result, uncheck a parameter to restore it once, or choose **Always keep here** to remember it for that hostname. **Share list** puts each distinct cleaned link on a separate line.

To remove `?source=chatgpt` as you browse, choose **Strict** and turn on **Automatically clean URLs when visiting pages**. **Light** keeps affiliate fields, **Standard** also removes known affiliate tags, and **Custom** lets you add up to 40 exact names. [See the profiles and exceptions](docs/tools.md#url-cleaner).

Right-click a web link and select **Web-utils → Copy cleaned link** for a single copy. To clean links in selected text when pressing Ctrl+C, turn on the separate copy option.

## Choose minimum cookie consent

Open **GDPR → Minimum cookies** to pause for an hour, exclude a hostname, disable automation or manage the last 100 actions. The extension looks for a clear refusal, necessary cookies only, then recognized settings it can minimize. Contractual terms and ambiguous choices stay manual. See [cookie choices and limits](docs/tools.md#minimum-cookie-consent).

## Manage downloads

Open **Extract → Downloads** for the [download manager](docs/tools.md#downloads). It combines Web-utils files from Chrome’s latest 500 downloads with the extension’s last 50 completed videos. Search or export the filtered list, move a queued video to the front, flag potential duplicates and compare SHA-256 digests locally. **File organization** is off by default and affects only future downloads. Update the optional Windows host for yt-dlp folder support.

Open **Extract → Videos → Video preferences** to choose resolution, audio and subtitle languages, automatic size estimates and the yt-dlp container. Batch downloads show the total known size and warn about duplicates. [See the video guide](docs/tools.md#video-preferences-and-batch-downloads).

Open **Extract → Videos → Download settings** to set the number of simultaneous downloads (1–4), automatic retries after network errors (0–3) and optional notifications. The defaults are two transfers and two retries. Pausing a supported transfer frees a slot for the next download.

You can close the side panel while downloads run. Keep Chrome open and leave the source tab open if the site requires it. To enable pause and resume on yt-dlp transfers, [install or update the Windows host](extension/native-host/README.md).

## Privacy and permissions

- No account, no server, no usage statistics. Settings and history stay in your browser.
- New installs enable Strict cleanup for navigation, dynamic page links, address changes and copied selections. Existing settings are preserved. Use **Restore and exclude this site** to reopen a matching original URL and disable automatic cleanup on that hostname. Copy cleanup processes selected text locally during a copy event. The context menu uses the clipboard write permission. The extension does not request clipboard read access.
- The last 100 cleanups store the hostname, removed field names, method and time locally. The cleanup history omits paths and parameter values. Undo temporarily keeps original and cleaned addresses in Chrome session storage until the tab closes. Cookie automation is on by default and stores up to 100 local actions without page paths or cookie values. You can turn off its history.
- Video history keeps the last 50 completed videos locally, including the final size, resolution when known and saved subtitle filenames. Private browsing is excluded from both histories.
- Automatic cleanup and cookie handling run on supported pages even when the panel is closed. Other tools read a page when you ask or enable "Analyze automatically". Video network responses are cached in session memory per tab outside private browsing. Video detection follows the general setting by default. Always scan and Manual only override it. Automatic size checks via the local yt-dlp host are a separate choice. Private transfers skip history and recovery. Direct downloads can reconnect through their Chrome download IDs. A small script remembers the last element you right-clicked for the extension menu.
- YouTube session access is off by default. In **Videos → Video preferences**, you can allow a manual check or download from a YouTube tab to retry after a sign-in request. This gives the local yt-dlp host access to your session cookies in memory. Automatic estimates and private tabs are excluded. The permission and cookies are excluded from settings backups.
- A few tools (Network, Audit, Archive…) query public services such as DNS, crt.sh or the Wayback Machine, when you run them.
- The extension asks for broad permissions (all pages, debugger, cookies, downloads) because its tools need them. The code is here so you can check what it does with them.

## Responsible use

Only analyze and download content you are authorized to use. The Videos tool requires an accessible source without encryption or DRM.

## Develop

```
npm install
npm test
```

Adding a tool, running the tests, code structure: [docs/development.md](docs/development.md).
