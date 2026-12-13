# LayerScout

[Explore](https://abhiraisinghani.github.io/LayerScout/#layers)

*Check, compare and collect basemap layers.*

A small web tool for comparing basemap layers in [Leaflet](https://leafletjs.com/): XYZ tile layers and WMS (Web Map Service) layers, such as ISRO's Bhuvan. It shows the current zoom level and each layer's zoom range. It also shows where a layer's tiles run out as you zoom in.

> **Terms of use:** The layers shown here belong to their providers, not to this project. Before you use any layer in your own work, check the original source's terms and conditions (licence, usage policy and required attribution). See [Tile usage policies](#tile-usage-policies).

> **Transparency note:** This project was created with **Claude** (Anthropic's AI assistant, model Claude Opus 5.5) in December 2026. A person described what they wanted, and Claude wrote the code, the basemap list and this README. A person should review it before relying on it. See [How it was created](#how-it-was-created).

---

## Why

Different tile servers serve tiles up to different zoom levels. OpenTopoMap stops at 17, OpenStreetMap Standard at 19, and OSM France and CyclOSM go to 20. Some providers also have gaps in certain regions at high zoom levels. When you choose a basemap for a project, or set `maxZoom` / `maxNativeZoom` in Leaflet, you usually need to check:

- how far each layer actually zooms in the area you care about,
- what happens past the native maximum (blank tiles, or enlarged lower-zoom tiles),
- which tile (`z/x/y`) is being requested at a given spot.

This tool puts these checks on one page, so you can switch layers and compare them directly instead of setting up a test map each time.

## Layout

```
┌──────────────────────────────────────────────────────────────────────┐
│ (logo) LayerScout  [ Search … ][Go]  All layers  + Add  About  GH  ⤢ │
├──────────────┬────────────────────────────────────────┬──────────────┤
│ Zoom readout │                                        │ Base layer   │
│ Probe        │                 Map                    │ ┌──────────┐ │
│ Compare      │                                        │ │ preview  │ │
│              │                                        │ │ ○ OSM …  │ │
│              │                                        │ └──────────┘ │
│ Overlay      │                                        │              │
│ Display      │                                        │              │
│              │                                        │              │
├──────────────┴────────────────────────────────────────┴──────────────┤
│ ● Centre 23.25, 77.40   Tile 11/1464/887   Scale 70 m/px   Tiles 16 ok · 0 failed   Shortcuts │
└──────────────────────────────────────────────────────────────────────┘
```

- **Top bar:** logo, place search in the centre, **All layers**, **Add layer** (or the A key, opens the add-layer dialog), **About**, a GitHub link, and a button (or the P key) that hides both side panels for a full-width map.
- **All layers page:** **All layers** in the top bar, **See all** above the layer list, or the L key opens a full-page grid of every layer, with larger previews. Search by name, provider, website, WMS layer name or contributor, and filter by **XYZ tiles**, **WMS**, **Shared** (in the project's list) or **Local** (only in your browser). Click anywhere on a card to open that layer on the map, or use its **Use on map** button. To compare two layers, press **Compare** on one card, then **Compare with this** on a second: the first opens on the map with the second beside it. Each card links to the layer's website and has **Copy tile link** on the same line. **Add a layer** in the page's header opens the same add-layer dialog without leaving the page. The page has its own address, `…/#layers`, so you can link to it directly, and the browser's Back button returns to the map.
- **About panel:** explains what the tool is for and how to use it, with a link to the GitHub project when `REPO_URL` is set. It opens by itself on someone's first visit, and any time from **About**.
- **Left panel:** the tools, with the zoom readout kept in view while the panel scrolls.
- **Right panel:** the base layers as picture cards. Each card shows a small map of India drawn with that layer's own tiles (four tiles at zoom 4), so you can compare styles at a glance. A regional layer that doesn't cover India, for example a city or a single state, is previewed around the centre of its own area instead, at a zoom that fits it, and marked **Layer area**. Each card also gives its zoom range, a **Copy tile link** button (the XYZ URL template, or for WMS a GetMap link with a `{bbox-epsg-3857}` placeholder, ready for QGIS or a web map), and who added it and when. To preview another region, change `PREVIEW` in `src/config.ts`.
- **Zoom to extent:** the button under **+** and **−** on the map (or the E key) fits the map to the selected layer's coverage area, or shows the whole world for a worldwide layer. Picking a regional layer also zooms to its area by itself; picking a worldwide layer keeps the current view. A shared link always opens at the view it was copied from.
- **Status bar:** live details on one line. Hover over or focus **Shortcuts** to see the keyboard shortcuts.
- **On phones and tablets** (iPad included: any screen up to 1024 px wide, and touch screens up to 1366 px) the map fills the screen. A **Tools** tab on the left edge slides in the tools, and a **Layers** tab with the logo on the right edge slides in the base layer cards. Close a drawer by swiping it back towards its edge, tapping outside it, tapping the arrow, or pressing Esc. Picking a base layer closes the drawer by itself.

The logo is in `src/Logo.tsx`, with the same drawing in `public/favicon.svg` for the browser tab. Replace both to use your own. The app's name is set once, as `APP_NAME` in `src/config.ts`. Also change the `<title>` in `index.html` and this README's heading if you rename it.

## Features

- **Current zoom** shown in large text at the top of the left panel, which stays in view while the panel scrolls, and as a badge on the map. A strip of cells from z0 to z22 shows the layer's listed range and the current zoom.
- **Probe max zoom here:** requests the tile under the map centre at each zoom level, from the layer's minimum upward, and finds the highest zoom that really has tiles at that spot. The result appears on the zoom strip (green = loads, striped = missing). It's compared with the listed maximum, and a link takes you to that zoom. The probe stops after two missing zooms in a row, so it sends only a few requests.

  - **"No data" tiles count as missing.** Some servers answer with a picture instead of an error: Esri, for example, sends a grey "Map data not yet available" image, and WMS servers send an empty, see-through tile where there's nothing to draw. The probe reads each tile and counts a fully see-through tile, or the same picture coming back at several zooms, as missing. For a WMS layer it keeps going past empty zooms, since some WMS layers only appear when zoomed in.
  - **Servers that block reading their tiles** (no CORS header, e.g. Bhuvan) can't be checked this way on the live site: there the probe only knows whether an image loaded. With `npm run dev`, the dev server fetches those tiles for the probe instead (`/__tile` in `vite.config.ts`), so the check works for them too. That fetcher only answers the local dev page and only fetches public `http(s)` addresses, never your computer or local network.
- **Compare two layers:** switch **Compare** to **On** (or press C), pick a second layer, and drag the divider across the map. Switching it **Off** keeps your pick for next time. Only one of Compare and Overlay is on at a time: switching one on switches the other off. Picking a new base layer switches both off. Each side is labelled with the layer's name and maximum zoom.
- **Shareable links:** the address bar always holds the current view, for example `#map=15/28.61390/77.20900&layer=opentopomap&compare=osm`. Opening the link restores the same position, zoom and layers.
- **Place search and go to coordinates:** type a place name (for example `Connaught Place, Delhi`) and choose from the results, or type `lat, lng` or `lat, lng, zoom` to jump straight there. Place search uses OpenStreetMap's free [Nominatim](https://nominatim.org/) service. Following its [usage policy](https://operations.osmfoundation.org/policies/nominatim/), it searches only when you press Go or Enter, never while you type, and sends at most one request per second. Coordinates never go to the service.
- **5 built-in basemaps, all openly available.** Each uses open OpenStreetMap data, is served free by a community or non-profit tile server, and needs no API key or account:

  | Layer                  | Served by                                                     | Zoom  |
  | ---------------------- | ------------------------------------------------------------- | ----- |
  | OpenStreetMap Standard | OpenStreetMap Foundation                                      | 0–19 |
  | OSM Humanitarian (HOT) | OpenStreetMap France, for the Humanitarian OpenStreetMap Team | 0–19 |
  | OSM France             | OpenStreetMap France                                          | 0–20 |
  | OpenTopoMap            | OpenTopoMap                                                   | 0–17 |
  | CyclOSM                | OpenStreetMap France                                          | 0–20 |

  Commercial services such as CARTO, Esri, Google, Mapbox, Stadia Maps and MapTiler are left out because they need an API key or a licence. You can still test them by adding them with **Add layer** and your own key.
- **Add your own layer, XYZ, WMS or WMTS,** with **Add layer** in the top bar (your name, layer name, URL template, min/max zoom, subdomains, TMS, attribution). The date it was added is recorded automatically. The URL is checked as you type, a warning at the top of the dialog says if the layer is already in the list, and a **live preview** shows the tile at the map centre, so you know the template works before adding it. Then make it permanent with **Save to file** (when running locally) or **Suggest** (on the live site), copy it with **Code**, or remove it with × (see [Where added layers are saved](#where-added-layers-are-saved)).
- **WMS layers:** add any OGC Web Map Service, for example [Bhuvan](https://bhuvan.nrsc.gov.in/) from ISRO/NRSC. **Load layers** reads the server's layer list (GetCapabilities) so you can tick the layers you want, and one-click **examples** fill in Bhuvan's service addresses. You can set the format, WMS version (1.1.1 or 1.3.0), projection (EPSG:3857 or EPSG:4326), styles and transparency. WMS layers work everywhere XYZ layers do: as the base layer, in compare mode, as an overlay, in the probe, and in Save to file, Suggest and the list check. They're marked **WMS** in the list.
- **Overlay with opacity:** switch **Overlay** to **On** to draw a second layer on top of the base layer, typically a see-through WMS layer such as a land-use map, and set its opacity with a slider. The overlay is kept in shareable links.
- **Tile counter and loading light:** how many tiles loaded and how many failed at the current view, shown in the status bar, with a dot that pulses while tiles are loading. If every tile fails, the server probably doesn't serve that zoom there.
- **No overzoom:** past a layer's maximum zoom the map shows nothing for it, instead of enlarging its last tiles, so it's always clear where its tiles stop.
- **Tile grid:** outlines every tile on screen and labels it with its `z/x/y` index.
- **Status bar details:** centre coordinates, the tile under the centre (`z/x/y`) and metres per pixel.
- **Keyboard shortcuts** (also listed under **Shortcuts** in the status bar):

  | Key            | Action                              |
  | -------------- | ----------------------------------- |
  | `1`–`9`   | Switch to that layer in the list    |
  | `C`          | Compare on/off                      |
  | `G`          | Tile grid on/off                    |
  | `P`          | Hide/show the side panels           |
  | `L`          | Open the All layers page            |
  | `A`          | Open the Add layer dialog           |
  | `E`          | Zoom to the selected layer's extent |
  | `Esc`        | Close dialogs and search results    |
  | `/`          | Jump to the search box              |
  | `+` / `−` | Zoom in/out                         |
- Light and dark themes follow your system setting. On phones and tablets the map fills the screen, with the tools and base layers in slide-in drawers.

## How to use

1. Open the site (see [Run it](#run-it)).
2. Pick a basemap under **Base layer** on the right.
3. Zoom with the mouse wheel, the **+ / −** buttons or the slider. Watch the large zoom number and the **Tiles loaded / failed** count.
4. Move to the area you care about (pan, or use the search box at the top for a place name or coordinates) and click **Probe max zoom here** to find the real maximum zoom at that spot.
5. To compare two layers, switch **Compare** to **On**, choose the second layer and drag the divider.
6. Turn on **Tile grid** to see tile boundaries and their `z/x/y` indexes.
7. Copy the URL from the address bar to send someone exactly what you're looking at.
8. To test another provider, click **Add layer** in the top bar (or press A) and choose **XYZ tiles**, **WMS** or **WMTS** (see [WMTS layers](#wmts-layers)):
   - **Your name or GitHub username:** optional. It's shown as "added by …" under the layer and goes with it when the layer is saved, suggested or copied. The app remembers it for your next layer.
   - **Added on:** filled in automatically with today's date when you add the layer, and shown as "added … on 11 Dec 2026".
   - **URL template** (XYZ): for example `https://{s}.example.com/tiles/{z}/{x}/{y}.png`. `{z}`, `{x}` and `{y}` are required. `{s}` (subdomain) and `{r}` (retina suffix) are optional.
   - **Subdomains:** for example `abc`. If the URL contains `{s}` and you leave this empty, `abc` is used.
   - **TMS** (XYZ): tick it for servers whose y axis counts from the bottom.
   - **WMS service address** (WMS): the address without any request, for example `https://bhuvan-vec2.nrsc.gov.in/bhuvan/wms`. Then click **Load layers** and tick one or more layers, or type the layer name if you know it (for example `india3`). Many servers, including some government ones, don't allow their layer list to be read from a web page. In that case the app says so, and you type the name instead, from the provider's documentation or from QGIS.
   - **Format, Version, Projection, Styles, Transparent** (WMS): the defaults (`image/png`, `1.1.1`, `EPSG:3857`, transparent) suit most servers. Try `EPSG:4326` if the server doesn't offer Web Mercator.
   - **Coverage area:** optional, as `west, south, east, north` in degrees. Leave it empty for worldwide layers. Fill it in for regional layers so their preview shows the right place. **Use map view** copies the area on screen. For WMS layers it's filled in automatically from the server's layer list when every ticked layer lists its area.
   - **Source website:** optional. The page the layer comes from (its documentation or terms), linked from the layer's card on the All layers page and saved with it as `sourceUrl`.
   - **Attribution:** optional for quick testing, but needed to save or suggest the layer.
   - Some providers need an API key in the URL, for example `...?api_key=YOUR_KEY`. Keys you enter are stored only in your own browser.

## WMS layers and Bhuvan

A WMS server draws each map image on request, for the area and size asked for. Leaflet asks for one 256 × 256 image per tile, so a WMS layer behaves like a tile layer. Unlike XYZ tiles, it can be drawn at any zoom, so a WMS layer's **max zoom** is how far you want to allow it, not a limit of the server. The probe still helps: when the server returns an error message instead of an image, that zoom counts as missing. A transparent, empty image counts as loaded, so for overlays, check the tiles by eye too.

**Bhuvan (ISRO/NRSC).** In WMS mode the form has two examples:

| Example                  | Service address                                            | Layer                                                                                                                                                                                    |
| ------------------------ | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bhuvan vector base       | `https://bhuvan-vec1.nrsc.gov.in/bhuvan/gwc/service/wms` | `india3`                                                                                                                                                                               |
| Bhuvan thematic services | `https://bhuvan-vec2.nrsc.gov.in/bhuvan/wms`             | choose with **Load layers**, or type a name from [Bhuvan&#39;s thematic services list](https://bhuvan-app1.nrsc.gov.in/2dresources/bhuvanstore2.php), e.g. `lulc:BR_LULC50K_1112` |

The addresses and layer names come from Bhuvan's own documentation and may change. They weren't tested against the live servers while building this tool. Bhuvan's thematic layers are usually see-through, so show them as an **Overlay** on top of an OpenStreetMap base layer.

Bhuvan's data and web services are copyrighted by NRSC/ISRO, and its terms ask users to credit the source, for example "Source: Bhoosampada, NRSC (ISRO)". Read the [Bhuvan data policy](https://bhuvan.nrsc.gov.in/) before using it in your own work. For that reason, Bhuvan is offered as an example in the form, not in the built-in list, which stays limited to open OpenStreetMap layers.

## WMTS layers

Choose **WMTS** in the Add layer dialog, paste the service address or its capabilities address (for example `https://services.arcgisonline.com/arcgis/rest/services/World_Topo_Map/MapServer/WMTS/1.0.0/WMTSCapabilities.xml`), and click **Load layers**. The app reads the server's description (GetCapabilities) and lists every layer with its tile grid. Pick one, and the app fills in the tile address, the zoom range, the coverage area and a name. You can still edit any of them before adding.

How it works: a WMTS layer on the **Web Mercator** grid (the grid used by web maps, often called `GoogleMapsCompatible`, `EPSG:3857` or `EPSG:900913`) is the same set of tiles as an XYZ layer, only addressed differently. So the app turns it into an ordinary XYZ tile address, for example `…/World_Topo_Map/default/GoogleMapsCompatible/{z}/{y}/{x}.jpg`, and saves it as **XYZ tiles**. The probe, compare, previews, duplicate check, Save to file and Code then work for it like for any other layer. Both kinds of WMTS address are handled: the path style (`ResourceURL` templates, as on ArcGIS) and the query-string style (`?SERVICE=WMTS&REQUEST=GetTile…`, as on GeoServer). Extra settings such as a date (`{Time}`) are filled in with the server's default.

Some layers can't be shown, and the list says why:

- **Another projection**, such as EPSG:4326 or a national grid (e.g. the Dutch EPSG:28992). Its tiles don't line up with the map.
- **Zoom levels named in a way a tile address can't produce.** Plain numbers (`"5"`) and two-digit numbers (`"05"`) work, also after a fixed prefix (`"EPSG:3857:5"`, `"L05"`). Two-digit names use the `{zz}` placeholder, which the app fills in with the zoom as two digits. Other names, such as `"level-a"`, can't be used.
- **Tiles other than 256 pixels**, or a grid that doesn't start at the corner of the world map.

If a server doesn't allow its layer list to be read from a web page (no CORS), **Load layers** works only when you run the app locally with `npm run dev`, which fetches it through the dev server. The same applies to WMS **Load layers**.

## Where added layers are saved

A layer you add is marked **Local**: it's saved **only in the browser of the person who added it** (in its `localStorage`) and isn't shared yet. Other visitors don't see it, you won't see it in another browser, and clearing the browser's site data deletes it. There are three ways to make it part of the default list for everyone:

### 1. Save to file (running locally)

When you run the project with `npm run dev`, each layer you add has a **Save to file** button. It writes the layer straight into `src/basemaps.tsx`, with your name (`addedBy`) and the date (`addedOn`), and a comment line above it:

```ts
  // Added from the app by abhi-gis on 2026-12-11
  {
    id: "wikimedia-maps",
    name: "Wikimedia Maps",
    url: "https://maps.wikimedia.org/osm-intl/{z}/{x}/{y}.png",
    minZoom: 0,
    maxZoom: 19,
    attribution: "© OpenStreetMap contributors, Wikimedia",
    addedBy: "priya-gis",
    addedOn: "2026-12-11",
  },
```

Before writing, the layer is checked with the same rules as `npm run check:basemaps`. If anything is wrong, nothing is written and a message lists the problems. A unique `id` is made from the layer's name. After saving, the layer shows as a built-in layer. Commit and push the change to publish it.

This only works with `npm run dev` on your own computer. It's done by a small plugin in `vite.config.ts` that only runs in the dev server, and it only accepts requests from the local page. The built site has no server, so the button doesn't appear there.

### 2. Suggest on GitHub (live site, automated)

On the live site, each added layer has a **Suggest** button (once `REPO_URL` is set in `src/config.ts`). It opens a new GitHub issue titled "Add basemap: …", already filled in with the layer's code. Visitors need a GitHub account to submit it. People can also open an issue from the **Add a basemap** issue template.

The workflow `.github/workflows/add-basemap-from-issue.yml` then runs automatically:

1. It reads the layer from the issue's code block. The code is parsed as data, line by line, never run, and only known fields with plain values are accepted.
2. It fills in `addedBy` (the name given, or the issue author's GitHub username) and `addedOn` (the date the issue was opened).
3. It runs the list check and a test build.
4. If everything passes, it opens a pull request adding the layer to `src/basemaps.tsx`, and comments on the issue with a link. If something is wrong, it comments with the problems instead. Editing the issue runs it again.
5. **You review and merge the pull request.** The site then redeploys by itself, and merging closes the issue.

The last step is deliberately manual. Merging automatically would let anyone on the internet put any URL on your site.

**One-time setup on GitHub:**

- In `src/config.ts`, set `REPO_URL` to your repository, for example `https://github.com/your-name/layerscout`, so the Suggest button appears.
- In **Settings → Actions → General → Workflow permissions**, tick **Allow GitHub Actions to create and approve pull requests**.

Pull requests opened by this workflow don't trigger other workflows (a GitHub rule), so the workflow runs the list check and build itself before opening one.

### 3. Copy as code (by hand)

**Code** copies the layer as an entry, and **Copy all my layers as code** copies every layer you've added. Paste it into the `BASEMAPS` array in `src/basemaps.tsx` and commit. Other people can do the same through a pull request.

Names given in `addedBy` become public in the repository, so leave the field empty if you'd rather not be credited. Never commit a layer whose URL contains a private API key: the list check blocks URLs that look like they contain one, because anything in the repository is public.

## Checking the basemap list

`src/basemaps.tsx` can be edited by anyone through a pull request, so a script checks it for mistakes before they reach the site:

```bash
npm run check:basemaps               # rules only: fast, no network
npm run check:basemaps -- --online   # also requests one tile from each layer
```

It checks that:

- every `id` is unique and written like `my-layer` (lowercase, digits, single hyphens), and `DEFAULT_BASEMAP_ID` matches one of them,
- every layer has a `name` (60 characters at most) and an `attribution` (tile providers require credit), and the attribution contains no script,
- every `url` uses `https://`. An XYZ URL contains `{z}`, `{x}` and `{y}` and isn't a copy of another layer's URL. A WMS URL is a plain service address with no `{…}` placeholders and no GetMap request,
- a WMS layer (`type: "wms"`) has `wmsLayers`, and any `wmsFormat`, `wmsVersion` and `wmsCrs` it sets is one of the supported values. `wms…` fields aren't used without `type: "wms"`, and `tms` and `subdomains` aren't used with it,
- a `url` with `{s}` has `subdomains` set,
- `minZoom` and `maxZoom` are whole numbers from 0 to 24, with min not above max,
- no `url` contains something that looks like a private key (`key=`, `api_key=`, `access_token=`, `token=` and similar),
- `sourceUrl`, if present, is a full web address, and `bounds`, if present, is `[west, south, east, north]` with west < east and south < north,
- `addedBy`, if present, is 1 to 60 characters on one line, `addedOn`, if present, is a real date written `YYYY-MM-DD`, and no entry has `custom: true`.

When something is wrong, it lists each problem with the entry it's in and exits with an error.

**On GitHub** this runs by itself:

- `.github/workflows/check-basemaps.yml` runs the check and a test build on every pull request, and on every push that changes the list or its rules. A pull request with a broken layer shows a red ✗ and the list of problems, so it can be fixed before merging.
- `.github/workflows/deploy.yml` runs the same check before publishing, so a broken list is never deployed.

The `--online` check isn't run on GitHub, because free tile servers are sometimes briefly down and would make the check fail for no fault of the list. Run it yourself when adding a layer.

The same URL rules are used by the app's add-layer form. Both use `src/validate.ts`.

## Run it

You need [Node.js](https://nodejs.org/) 18 or newer.

```bash
npm install
npm run dev       # development server at http://localhost:5173
npm run build     # production build in dist/
npm run preview   # serve the production build locally
```

Run the app through `npm run dev`, `npm run preview` or a hosted site. Don't open a file directly from your disk (a `file://` address). OpenStreetMap's servers refuse tile requests that don't say which website they come from, and pages opened from disk don't send that information.

## Adding or changing default basemaps

All default basemap data is in **[`src/basemaps.tsx`](src/basemaps.tsx)**. Each entry looks like this:

```ts
{
  id: 'opentopomap',              // unique and stable
  name: 'OpenTopoMap',            // shown in the list
  url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
  subdomains: 'abc',
  minZoom: 0,
  maxZoom: 17,                    // the server's native maximum
  attribution: '© OpenStreetMap contributors, SRTM | © OpenTopoMap (CC-BY-SA)',
  bounds: [68, 6, 98, 37],        // optional: [west, south, east, north] for regional layers
  sourceUrl: 'https://opentopomap.org/', // optional: the website the layer comes from
  addedBy: 'your-github-username', // optional: who contributed it, shown in the list
  addedOn: '2026-12-11',           // optional: when it was added (filled in automatically by the app)
}
```

A WMS entry looks like this. The format, version, projection and transparency can be left out when they're the defaults (`image/png`, `1.1.1`, `EPSG:3857`, transparent):

```ts
{
  id: 'bhuvan-lulc',
  name: 'Bhuvan LULC 50K',
  type: 'wms',
  url: 'https://bhuvan-vec2.nrsc.gov.in/bhuvan/wms',
  wmsLayers: 'lulc:BR_LULC50K_1112',  // comma-separated for several
  wmsVersion: '1.3.0',                // optional
  wmsCrs: 'EPSG:4326',                // optional
  minZoom: 0,
  maxZoom: 18,
  attribution: 'Source: Bhoosampada, NRSC (ISRO)',
}
```

Add an object to the `BASEMAPS` array, then rebuild. Keep the default list to openly available layers. Add services that need a key with **Add layer** in the app instead, so the key isn't published in the repository. `DEFAULT_BASEMAP_ID` in the same file sets the layer that is selected the first time someone opens the page.

## Project structure

```
.
├── .github/workflows/
│   ├── deploy.yml                 # checks, builds and publishes to GitHub Pages
│   ├── check-basemaps.yml         # checks the basemap list on pull requests and pushes
│   └── add-basemap-from-issue.yml # turns "Add basemap" issues into pull requests
├── .github/ISSUE_TEMPLATE/
│   └── add-basemap.md             # issue form for suggesting a layer
├── index.html                     # page shell
├── public/favicon.svg             # browser-tab icon (same drawing as the logo)
├── LICENSE                        # CC0 1.0 Universal
├── src/
│   ├── Logo.tsx                   # the logo (globe + magnifying glass); replace with your own
│   ├── tiles.ts                   # tile and WMS GetMap addresses (used by the app and the check)
│   ├── basemaps.tsx               # default basemap tile data (edit this to change layers)
│   ├── validate.ts                # rules for basemap entries (used by the app, the check and the workflows)
│   ├── basemapCode.ts             # turns a layer into code and inserts it into basemaps.tsx
│   ├── config.ts                  # APP_NAME, REPO_URL (Suggest button, About link), PREVIEW region
│   ├── App.tsx                    # map, zoom readout, probe, compare, search, layer list, add-layer form
│   ├── main.tsx                   # React entry point
│   └── styles.css                 # styles
├── scripts/
│   ├── check-basemaps.ts          # npm run check:basemaps
│   └── add-from-issue.ts          # used by the add-basemap-from-issue workflow
├── package.json
├── tsconfig.json
└── vite.config.ts                 # also holds the dev-only "Save to file" plugin
```

Built with React 18, TypeScript, Vite and Leaflet 1.9.4.

## How it was created

The project was built in a conversation with Claude, Anthropic's AI assistant:

1. The user asked for a tool to check zoom levels of openly available XYZ basemaps in Leaflet, with some layers built in, a way to add more from the panel, and the current zoom level shown.
2. Claude first wrote the tool as a single HTML file. The tile servers block requests from inside Claude's own preview, so the user moved to hosting it on GitHub.
3. At the user's request, Claude turned the file into this project. The basemap data moved into its own `src/basemaps.tsx` file, and Claude added a GitHub Pages workflow and this README.
4. The first version also included CARTO and Esri layers. The user pointed out that CARTO now requires an API key, so the default list was cut to openly available OpenStreetMap-based layers only.
5. At the user's request, Claude added the CC0 1.0 licence and a **Copy as code** button. The button turns a layer added in the panel into an entry for `src/basemaps.tsx`, because layers added in the panel are saved only in the browser that added them.
6. At the user's request, Claude added an optional **added by** field, so layers contributed to `src/basemaps.tsx` show who added them.
7. When the user asked for UI/UX improvements, Claude added the max-zoom probe, the zoom strip, compare mode with a swipe divider, shareable links, go-to coordinates, keyboard shortcuts, a loading light, a hideable panel, a live tile preview in the add-layer form, a zoom readout that stays in view, and "Copy all my layers as code".
8. At the user's request, Claude added place search (OpenStreetMap Nominatim) and the basemap list check, with its GitHub workflow.
9. At the user's request, Claude added a visible-area probe, which was later removed, again at the user's request, keeping only the probe for the map centre.
10. At the user's request, Claude added **Save to file** for local use, an automatic `addedOn` date, and the GitHub automation: the **Suggest** button, the issue template, and the workflow that turns a suggestion into a pull request.
11. At the user's request, Claude added WMS layers (with a layer-list loader, Bhuvan examples and an overlay with opacity).
12. At the user's request, Claude simplified the layout: search moved to a top bar with a logo, the base layer list moved to a right-hand panel, and the map details and shortcuts moved to a one-line status bar.
13. At the user's request, Claude added a source website field for layers, an About panel, preview cards of India for each base layer, and slide-in drawers with edge tabs for phones.
14. At the user's request, Claude renamed the "custom" tag to **Local**, centred previews on a layer's own area when it doesn't cover India, added coverage areas (filled in automatically for WMS), and added the All layers page with search and filters.
15. At the user's request, the app was named **LayerScout**.
16. Claude checked that the TypeScript compiled and the production build succeeded. In a headless browser, Claude tested every feature against a small fake tile server that served tiles only up to set zoom levels. The probe correctly found where tiles stopped. WMS support was tested against a fake WMS server: listing layers, tile requests, the probe, the overlay, saving to file and the issue reader. Save to file was tested in the dev server. The issue script was tested with a valid layer, a broken one, and one containing hostile code, which it refused to run. Place search was tested with a simulated Nominatim response. The list check was tested against deliberately broken entries. Claude's environment couldn't reach the tile servers, so the actual map images were not checked there.

The code was written by an AI and has not yet been reviewed by a person. Check it before you depend on it, especially the zoom ranges, which providers can change at any time.

## Tile usage policies

The map data is open (OpenStreetMap, under the ODbL), but the tile servers are run by volunteers and non-profits on donated resources. This tool is meant for light, interactive checking. Don't use these servers for heavy traffic or bulk downloading. Before using any of these layers in your own product, read the server's policy:

- OpenStreetMap: [https://operations.osmfoundation.org/policies/tiles/](https://operations.osmfoundation.org/policies/tiles/)
- OpenStreetMap France (HOT, OSM France, CyclOSM): [https://www.openstreetmap.fr/](https://www.openstreetmap.fr/)
- OpenTopoMap: [https://opentopomap.org/about](https://opentopomap.org/about)

This applies to every layer, including WMS services and layers added by users: **to use a layer, refer to its original source for its terms and conditions.** Where a layer has a source website, its card on the All layers page links to it.

Keep the attribution each provider requires. The tool shows it in the corner of the map.

## License

This project is released under **[Creative Commons Zero v1.0 Universal (CC0 1.0)](https://creativecommons.org/publicdomain/zero/1.0/)**. The author waives all copyright and related rights in the work, to the extent the law allows. You can copy, modify, distribute and use it, including commercially, without asking permission. See the `LICENSE` file for the full legal text.

CC0 covers this project's code and documentation only. It does not cover the map tiles shown in the app. Those belong to their providers, the underlying data is © OpenStreetMap contributors under the [ODbL](https://opendatacommons.org/licenses/odbl/), and the attribution each provider requires must still be shown.
