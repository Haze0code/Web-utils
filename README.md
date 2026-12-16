# Web-utils

A Chrome extension that brings 41 web tools together in a side panel: analyze a page, extract its data, follow its
requests, edit its images, download its videos.

## Install

The extension is not on the Chrome Web Store. It needs Chrome 125 or later.

1. Download the project: **Code** button, then **Download ZIP**, and unzip it.
2. Open `chrome://extensions` and turn on **Developer mode**, at the top right.
3. Click **Load unpacked** and choose the `extension/` folder.
4. Click the Web-utils icon: the panel opens.

The browser extension needs no build. The optional [Windows yt-dlp host](extension/native-host/README.md) handles downloads from sites supported by yt-dlp.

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
- **Videos**: download the page's videos, or just their sound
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

## Privacy and permissions

- No account, no server, no usage statistics. Settings and history stay in your browser.
- Automatic URL cleanup is off by default. In **Tools → URL cleaner**, enable automatic cleanup and optionally generic parameters to remove fields such as `source=chatgpt` and `ref` during navigation. The last 100 cleanups are stored locally with hostnames and removed field names. Parameter values are omitted.
- Video downloads continue with the panel closed while Chrome is running. The last 50 completed downloads appear in local history with the final size, resolution when known, and saved subtitle filenames.
- Tools read a page when you ask or enable "Analyze automatically". The Videos tool starts detection when you open it. A small script remembers the last element you right-clicked for the extension menu.
- When you start a size check or download for a YouTube video and YouTube asks for sign-in, the extension can retry once with the YouTube session from your Chrome profile. The optional yt-dlp host processes those cookies locally in memory.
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
