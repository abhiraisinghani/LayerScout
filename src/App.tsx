import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import L from 'leaflet';
import { BASEMAPS, DEFAULT_BASEMAP_ID, CustomTag, type Basemap } from './basemaps';
import { findDuplicate, urlProblem } from './validate';
import { parseWmtsCapabilities, wmtsCapabilitiesUrl, type WmtsOption } from './wmts';
import { formatDate, makeId, toCodeWithNote, today, withCopyright } from './basemapCode';
import { APP_NAME, PREVIEW, REPO_URL } from './config';
import { ExpandIcon, FolderIcon, GitHubIcon, InfoIcon, Logo, PanelsIcon, PlusIcon } from './Logo';
import { WMS_CRS, WMS_FORMATS, WMS_VERSIONS, capabilitiesUrl, previewFrame, tileLink, tileUrl } from './tiles';

const IS_DEV = import.meta.env.DEV;

const KEYS = {
  custom: 'zoomchecker.custom.v1',
  selected: 'zoomchecker.selected.v1',
  addedBy: 'zoomchecker.addedBy.v1',
  panel: 'zoomchecker.panel.v1',
  about: 'zoomchecker.aboutSeen.v1',
};
const MAP_MAX_ZOOM = 22;
/** When the phone/tablet layout (drawers) is used. Keep in step with the matching @media rule in styles.css. */
const TOUCH_LAYOUT = '(max-width: 1024px), (hover: none) and (pointer: coarse) and (max-width: 1366px)';
const PROBE_MAX = 22;
const DEFAULT_VIEW = { z: 5, lat: 20.5937, lng: 78.9629 };
const EMPTY_FORM = {
  /** 'wmts' is a form mode only: the chosen WMTS layer is saved as an XYZ template (see src/wmts.ts). */
  type: 'xyz' as 'xyz' | 'wms' | 'wmts',
  name: '',
  url: '',
  minZoom: '0',
  maxZoom: '19',
  subdomains: '',
  attribution: '',
  sourceUrl: '',
  bounds: '',
  tms: false,
  wmsLayers: '',
  wmsFormat: 'image/png',
  wmsVersion: '1.1.1',
  wmsCrs: 'EPSG:3857',
  wmsStyles: '',
  wmsTransparent: true,
  wmtsKey: '',
  wmtsTemplate: '',
};
type FormState = typeof EMPTY_FORM;

/** Ready-made WMS examples for the add-layer form. Layer names come from Bhuvan's own documentation and may change. */
const WMS_EXAMPLES: { label: string; fill: Partial<FormState> }[] = [
  {
    label: 'Bhuvan vector base (india3)',
    fill: {
      name: 'Bhuvan vector base',
      url: 'https://bhuvan-vec1.nrsc.gov.in/bhuvan/gwc/service/wms',
      wmsLayers: 'india3',
      attribution: '&copy; NRSC/ISRO Bhuvan',
      sourceUrl: 'https://bhuvan.nrsc.gov.in/',
      maxZoom: '18',
    },
  },
  {
    label: 'Bhuvan thematic services (LULC and more)',
    fill: {
      name: 'Bhuvan thematic',
      url: 'https://bhuvan-vec2.nrsc.gov.in/bhuvan/wms',
      wmsLayers: '',
      attribution: 'Source: Bhoosampada, NRSC (ISRO)',
      sourceUrl: 'https://bhuvan-app1.nrsc.gov.in/2dresources/bhuvanstore2.php',
      maxZoom: '18',
    },
  },
];

/** "68, 6, 98, 37" -> [68, 6, 98, 37], or undefined if empty or invalid. */
function parseBounds(text: string): Basemap['bounds'] {
  const n = text.split(/[\s,;]+/).filter(Boolean).map(Number);
  if (n.length !== 4 || !n.every(Number.isFinite)) return undefined;
  const [w, so, e, no] = n;
  if (w < -180 || e > 180 || so < -90 || no > 90 || w >= e || so >= no) return undefined;
  return [w, so, e, no];
}
const fmtBounds = (b: number[]) => b.map((v) => +v.toFixed(4)).join(', ');

/** Turns the add-layer form into a layer (without id and custom flag). */
function formToLayer(f: FormState): Omit<Basemap, 'id'> {
  const url = (f.type === 'wmts' ? f.wmtsTemplate : f.url).trim();
  const minZoom = Math.max(0, Math.min(24, parseInt(f.minZoom) || 0));
  const maxZoom = Math.max(0, Math.min(24, parseInt(f.maxZoom) || 19));
  const base = {
    name: f.name.trim() || 'Custom layer',
    url,
    minZoom,
    maxZoom,
    attribution: withCopyright(f.attribution),
    sourceUrl: f.sourceUrl.trim() || undefined,
    bounds: parseBounds(f.bounds),
  };
  if (f.type === 'wms')
    return {
      ...base,
      type: 'wms',
      wmsLayers: f.wmsLayers.replace(/\s+/g, ''),
      wmsFormat: f.wmsFormat,
      wmsVersion: f.wmsVersion,
      wmsCrs: f.wmsCrs,
      wmsStyles: f.wmsStyles.trim() || undefined,
      wmsTransparent: f.wmsTransparent,
    };
  if (f.type === 'wmts') return { ...base, type: 'xyz', tms: false };
  const subdomains = f.subdomains.trim() || (/\{s\}/.test(url) ? 'abc' : '');
  return { ...base, subdomains: subdomains || undefined, tms: f.tms };
}

/** Reads layer names and titles from a WMS GetCapabilities document. */
type CapLayer = { name: string; title: string; bounds?: [number, number, number, number] };
function parseCapabilities(xml: string): CapLayer[] {
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('The server did not return a capabilities document.');
  const out: CapLayer[] = [];
  const num = (v: string | null | undefined) => (v == null || v === '' ? NaN : Number(v));
  const boundsOf = (layer: Element): CapLayer['bounds'] => {
    const kids = Array.from(layer.children);
    const ex = kids.find((k) => k.localName === 'EX_GeographicBoundingBox'); // WMS 1.3.0
    if (ex) {
      const g = (n: string) => num(Array.from(ex.children).find((k) => k.localName === n)?.textContent);
      const v = [g('westBoundLongitude'), g('southBoundLatitude'), g('eastBoundLongitude'), g('northBoundLatitude')];
      if (v.every(Number.isFinite)) return v as [number, number, number, number];
    }
    const ll = kids.find((k) => k.localName === 'LatLonBoundingBox'); // WMS 1.1.1
    if (ll) {
      const v = ['minx', 'miny', 'maxx', 'maxy'].map((a) => num(ll.getAttribute(a)));
      if (v.every(Number.isFinite)) return v as [number, number, number, number];
    }
    return undefined;
  };
  for (const layer of Array.from(doc.getElementsByTagNameNS('*', 'Layer'))) {
    const kids = Array.from(layer.children);
    const name = kids.find((k) => k.localName === 'Name')?.textContent?.trim();
    const title = kids.find((k) => k.localName === 'Title')?.textContent?.trim() || '';
    let bounds = boundsOf(layer);
    for (let p = layer.parentElement; !bounds && p && p.localName === 'Layer'; p = p.parentElement) bounds = boundsOf(p);
    if (name) out.push({ name, title, bounds });
  }
  return out;
}

/* ---------- small helpers ---------- */

function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function store(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable: ignore */
  }
}

/** Reads "#map=z/lat/lng&layer=id&compare=id" from the address bar. */
function parseHash() {
  const out: { z?: number; lat?: number; lng?: number; layer?: string; compare?: string; overlay?: string } = {};
  const h = new URLSearchParams(window.location.hash.slice(1));
  const m = (h.get('map') || '').split('/').map(Number);
  if (m.length === 3 && m.every(Number.isFinite)) {
    out.z = Math.round(m[0]);
    out.lat = m[1];
    out.lng = m[2];
  }
  out.layer = h.get('layer') || undefined;
  out.compare = h.get('compare') || undefined;
  out.overlay = h.get('overlay') || undefined;
  return out;
}

/** Slippy-map tile index of a lat/lng at a zoom level. */
function tileAt(lat: number, lng: number, z: number) {
  const n = 2 ** z;
  const r = (lat * Math.PI) / 180;
  const x = Math.floor(((lng + 180) / 360) * n);
  const y = Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n);
  return { x: ((x % n) + n) % n, y: Math.min(n - 1, Math.max(0, y)) };
}

/** Resolves true if the image loads, false on error or after a timeout. */
/**
 * Fetches a capabilities document. If the server blocks it (no CORS) and the app runs with `npm run dev`,
 * it asks the dev server to fetch it instead (see tileFetcher in vite.config.ts).
 */
async function fetchCapabilities(url: string): Promise<string> {
  let res: Response;
  try {
    res = await fetch(url);
  } catch (err) {
    if (!IS_DEV) throw err;
    res = await fetch(`/__tile?url=${encodeURIComponent(url)}`);
    if (res.status === 403 || res.status === 400 || res.status === 504) throw new Error(await res.text());
  }
  if (!res.ok) throw new Error(`The server answered HTTP ${res.status}.`);
  return res.text();
}
const CORS_HELP = IS_DEV
  ? 'The server could not be reached, even through the dev server.'
  : "The server doesn't allow its layer list to be read from a web page (CORS). Run the app locally with npm run dev, which can read it, or type the details yourself.";

function tileLoads(url: string, timeout = 10000): Promise<boolean> {
  return new Promise((resolve) => {
    const img = new Image();
    const t = window.setTimeout(() => {
      img.src = '';
      resolve(false);
    }, timeout);
    img.onload = () => {
      window.clearTimeout(t);
      resolve(true);
    };
    img.onerror = () => {
      window.clearTimeout(t);
      resolve(false);
    };
    img.src = url;
  });
}

/**
 * Loads a tile's bytes and fingerprints them, so the probe can spot "no data" placeholder images
 * (such as Esri's "Map data not yet available"), which servers send as normal, successful tiles.
 * hash is undefined when the server doesn't allow reading the bytes (no CORS): then only "it loads" is known.
 */
type TileCheck = { ok: boolean; hash?: string; blob?: Blob };
/** Servers that blocked reading their tiles (no CORS): fetched through the dev server, or loaded as plain images. */
const noCorsHosts = new Set<string>();
/** ...and those the dev server couldn't fetch either. */
const noProxyHosts = new Set<string>();

async function readTile(url: string, signal: AbortSignal): Promise<TileCheck> {
  const res = await fetch(url, { mode: 'cors', signal });
  if (!res.ok || !/^image\//i.test(res.headers.get('content-type') || 'image/')) return { ok: false };
  const blob = await res.blob();
  const bytes = new Uint8Array(await blob.arrayBuffer());
  // FNV-1a over the bytes plus the length: plenty to tell tiles apart.
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i], 0x01000193);
  return { ok: true, hash: `${bytes.length}:${(h >>> 0).toString(16)}`, blob };
}

async function checkTile(url: string, timeout = 10000): Promise<TileCheck> {
  const host = new URL(url, window.location.href).host;
  const ctrl = new AbortController();
  const t = window.setTimeout(() => ctrl.abort(), IS_DEV ? timeout + 5000 : timeout);
  try {
    if (!noCorsHosts.has(host)) {
      try {
        return await readTile(url, ctrl.signal);
      } catch {
        if (ctrl.signal.aborted) return { ok: false };
        noCorsHosts.add(host); // blocked by CORS (or offline)
      }
    }
    // While running `npm run dev`, the dev server can fetch it for us (see tileFetcher in vite.config.ts).
    if (IS_DEV && !noProxyHosts.has(host)) {
      try {
        // A tile the server refuses or doesn't have comes back as an error status: that reads as "no tile".
        return await readTile(`/__tile?url=${encodeURIComponent(url)}`, ctrl.signal);
      } catch {
        if (ctrl.signal.aborted) return { ok: false };
        noProxyHosts.add(host);
      }
    }
    return { ok: await tileLoads(url, timeout) };
  } finally {
    window.clearTimeout(t);
  }
}

/**
 * What a tile shows: 'empty' = fully transparent (a WMS server's way of saying "nothing to draw here"),
 * 'flat' = one plain colour (open sea, empty land: these repeat across zooms legitimately), 'detail' = anything else.
 */
async function tileLook(blob: Blob): Promise<'empty' | 'flat' | 'detail' | 'unknown'> {
  try {
    const bmp = await createImageBitmap(blob);
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(bmp, 0, 0, 64, 64);
    bmp.close();
    const d = ctx.getImageData(0, 0, 64, 64).data;
    let empty = true;
    let flat = true;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] > 8) empty = false;
      if (flat) for (let k = 0; k < 4; k++) if (Math.abs(d[i + k] - d[k]) > 6) flat = false;
      if (!empty && !flat) break;
    }
    return empty ? 'empty' : flat ? 'flat' : 'detail';
  } catch {
    return 'unknown';
  }
}

/** A layer shows nothing past its max zoom, so it's always clear where its real tiles stop. */
function makeTileLayer(b: Basemap, pane?: string): L.TileLayer {
  if (b.type === 'wms') {
    const wopts: L.WMSOptions = {
      layers: b.wmsLayers || '',
      styles: b.wmsStyles || '',
      format: b.wmsFormat || 'image/png',
      transparent: b.wmsTransparent !== false,
      version: b.wmsVersion || '1.1.1',
      crs: b.wmsCrs === 'EPSG:4326' ? L.CRS.EPSG4326 : L.CRS.EPSG3857,
      attribution: b.attribution,
      minZoom: b.minZoom,
      maxZoom: b.maxZoom,
    };
    if (pane) wopts.pane = pane;
    return L.tileLayer.wms(b.url, wopts);
  }
  const opts: L.TileLayerOptions = {
    attribution: b.attribution,
    minZoom: b.minZoom,
    maxZoom: b.maxZoom,
    tms: !!b.tms,
  };
  // {zz}: the zoom as two digits ("05"), for WMTS servers that name their zoom levels that way.
  if (b.url.includes('{zz}')) (opts as Record<string, unknown>).zz = (d: { z: number }) => String(d.z).padStart(2, '0');
  if (b.subdomains) opts.subdomains = b.subdomains;
  if (pane) opts.pane = pane;
  return L.tileLayer(b.url, opts);
}

type Place = { name: string; type: string; lat: number; lng: number; bbox?: [number, number, number, number] };

/**
 * Place search with OpenStreetMap's Nominatim service.
 * Usage policy (https://operations.osmfoundation.org/policies/nominatim/):
 * at most 1 request per second, no search-as-you-type, show attribution.
 */
const NOMINATIM = 'https://nominatim.openstreetmap.org/search';
let lastSearch = 0;
async function searchPlaces(q: string): Promise<Place[]> {
  const wait = lastSearch + 1100 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastSearch = Date.now();
  const url = `${NOMINATIM}?${new URLSearchParams({ q, format: 'jsonv2', limit: '6', 'accept-language': navigator.language || 'en' })}`;
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Search failed (HTTP ${res.status})`);
  const data = (await res.json()) as { display_name: string; type: string; category?: string; lat: string; lon: string; boundingbox?: string[] }[];
  return data.map((d) => {
    const bb = d.boundingbox?.map(Number);
    return {
      name: String(d.display_name),
      type: String(d.type || d.category || '').replace(/_/g, ' '),
      lat: Number(d.lat),
      lng: Number(d.lon),
      bbox: bb && bb.length === 4 && bb.every(Number.isFinite) ? [bb[0], bb[1], bb[2], bb[3]] : undefined,
    };
  });
}

/**
 * Per zoom: true = real tile, false = no tile, 'blank' = a "no data" placeholder picture,
 * 'empty' = a fully transparent tile (nothing drawn), null = not tested.
 */
type ProbeResult = boolean | 'blank' | 'empty' | null;
type Probe = { layerId: string; lat: number; lng: number; results: ProbeResult[]; running: boolean };

/* ---------- app ---------- */

export default function App() {
  const initial = useMemo(parseHash, []);
  const mapEl = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const gridRef = useRef<L.LayerGroup | null>(null);

  const [custom, setCustom] = useState<Basemap[]>(() => load<Basemap[]>(KEYS.custom, []));
  const all = useMemo(() => [...BASEMAPS, ...custom], [custom]);
  const byId = (id: string) => all.find((b) => b.id === id);

  const [selectedId, setSelectedId] = useState<string>(() => initial.layer || load(KEYS.selected, DEFAULT_BASEMAP_ID));
  const selected = byId(selectedId) ?? byId(DEFAULT_BASEMAP_ID)!;
  const [compareId, setCompareId] = useState<string>(initial.compare || '');
  const compare = compareId && compareId !== selected.id ? byId(compareId) : undefined;
  // Compare and Overlay are never on together; an older link with both keeps Compare.
  const [overlayId, setOverlayId] = useState<string>(initial.compare ? '' : initial.overlay || '');
  const overlay = overlayId && overlayId !== selected.id ? byId(overlayId) : undefined;
  // The layer picked in each dropdown, kept while Compare / Overlay is switched off.
  const [compareLast, setCompareLast] = useState(compareId);
  const [overlayLast, setOverlayLast] = useState(overlayId);
  const otherThan = (id: string) => (id && id !== selected.id && byId(id) ? id : all.find((b) => b.id !== selected.id)?.id ?? '');
  const comparePick = compare?.id ?? otherThan(compareLast);
  const overlayPick = overlay?.id ?? otherThan(overlayLast);
  // Only one of Compare and Overlay at a time: turning one on turns the other off.
  const showCompare = (id: string) => {
    setCompareId(id);
    if (id) setOverlayId('');
  };
  const showOverlay = (id: string) => {
    setOverlayId(id);
    if (id) setCompareId('');
  };
  const setCompareOn = (on: boolean) => showCompare(on ? comparePick : '');
  // Set just before the base layer changes, to open Compare with this layer instead of switching it off.
  const pendingCompareRef = useRef('');
  const setOverlayOn = (on: boolean) => showOverlay(on ? overlayPick : '');
  const [opacity, setOpacity] = useState(0.7);
  const overlayLayerRef = useRef<L.TileLayer | null>(null);

  const [zoom, setZoom] = useState(initial.z ?? DEFAULT_VIEW.z);
  const [center, setCenter] = useState<L.LatLng>(L.latLng(initial.lat ?? DEFAULT_VIEW.lat, initial.lng ?? DEFAULT_VIEW.lng));
  const [tiles, setTiles] = useState({ ok: 0, bad: 0 });
  const [loading, setLoading] = useState(false);
  const [showGrid, setShowGrid] = useState(false);
  const [panelOpen, setPanelOpen] = useState(() => load(KEYS.panel, true));
  const panelOpenRef = useRef(panelOpen);
  panelOpenRef.current = panelOpen;
  const [divider, setDivider] = useState(0.5);
  const dividerRef = useRef(0.5);
  const [probe, setProbe] = useState<Probe | null>(null);
  const [toast, setToast] = useState('');
  const [dialog, setDialog] = useState<string | null>(null);
  /* Add-layer dialog, opened from the All layers page */
  const [addModal, setAddModal] = useState(false);
  const [alertMsg, setAlertMsg] = useState('');
  /* All layers page (#layers): a searchable grid of every layer */
  const [gallery, setGallery] = useState(() => window.location.hash === '#layers');
  const [gq, setGq] = useState('');
  const [gKind, setGKind] = useState<'all' | 'xyz' | 'wms' | 'shared' | 'local'>('all');
  const mapHashRef = useRef('');
  /* Compare from the gallery: pick one layer, then a second; the first goes on the map, the second beside it. */
  const [pairA, setPairA] = useState('');
  useEffect(() => {
    if (!gallery) setPairA('');
  }, [gallery]);
  const comparePair = (a: string, b: string) => {
    setCompareLast(b);
    if (a === selected.id) showCompare(b);
    else {
      pendingCompareRef.current = b;
      setSelectedId(a);
    }
    closeGallery();
  };
  const openGallery = () => {
    if (window.location.hash !== '#layers') history.pushState(null, '', '#layers');
    setGallery(true);
  };
  const closeGallery = () => {
    setGallery(false);
    if (window.location.hash === '#layers') history.replaceState(null, '', mapHashRef.current || '#');
  };
  useEffect(() => {
    const sync = () => setGallery(window.location.hash === '#layers');
    window.addEventListener('popstate', sync);
    window.addEventListener('hashchange', sync);
    return () => {
      window.removeEventListener('popstate', sync);
      window.removeEventListener('hashchange', sync);
    };
  }, []);
  const host = (u?: string) => {
    try {
      return u ? new URL(u).hostname.replace(/^www\./, '') : '';
    } catch {
      return '';
    }
  };
  const galleryList = all.filter((b) => {
    if (gKind === 'xyz' && b.type === 'wms') return false;
    if (gKind === 'wms' && b.type !== 'wms') return false;
    if (gKind === 'shared' && b.custom) return false;
    if (gKind === 'local' && !b.custom) return false;
    const q = gq.trim().toLowerCase();
    if (!q) return true;
    const text = [b.name, b.id, b.type === 'wms' ? 'wms' : 'xyz tiles', host(b.url), b.sourceUrl, b.attribution.replace(/<[^>]+>/g, ' '), b.addedBy, b.wmsLayers, b.custom ? 'local' : 'shared built-in']
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return q.split(/\s+/).every((w) => text.includes(w));
  });

  /* Phones: side panels become drawers that slide in from the left (tools) and right (base layers) */
  const [drawer, setDrawer] = useState<'' | 'left' | 'right'>('');
  const isPhone = () => window.matchMedia(TOUCH_LAYOUT).matches;
  const swipeStart = useRef<{ x: number; y: number } | null>(null);
  const onDrawerTouchStart = (e: React.TouchEvent) => {
    swipeStart.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };
  const onDrawerTouchEnd = (side: 'left' | 'right') => (e: React.TouchEvent) => {
    const s0 = swipeStart.current;
    swipeStart.current = null;
    if (!s0) return;
    const dx = e.changedTouches[0].clientX - s0.x;
    const dy = e.changedTouches[0].clientY - s0.y;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5 && (side === 'left' ? dx < 0 : dx > 0)) setDrawer('');
  };
  useEffect(() => {
    const t = window.setTimeout(() => mapRef.current?.invalidateSize(), 300);
    return () => window.clearTimeout(t);
  }, [drawer]);
  const [aboutOpen, setAboutOpen] = useState(() => !load(KEYS.about, false));
  const closeAbout = () => {
    setAboutOpen(false);
    store(KEYS.about, true);
  };
  const [goto, setGoto] = useState('');

  const notify = (msg: string, ms = 2200) => {
    setToast(msg);
    window.setTimeout(() => setToast((t) => (t === msg ? '' : t)), ms);
  };
  const copy = async (text: string, msg: string) => {
    try {
      await navigator.clipboard.writeText(text);
      notify(msg);
    } catch {
      setDialog(text);
    }
  };

  /* Zoom to extent: fit the map to the selected layer's coverage area, or the whole world if it has none */
  const extentRef = useRef<() => void>(() => {});
  extentRef.current = () => {
    const map = mapRef.current;
    if (!map) return;
    const b = selected.bounds;
    if (b) map.fitBounds([[b[1], b[0]], [b[3], b[2]]], { maxZoom: selected.maxZoom, padding: [12, 12] });
    else map.fitBounds([[-60, -170], [75, 170]]);
  };

  /* Map setup (once) */
  useEffect(() => {
    if (!mapEl.current) return;
    const map = L.map(mapEl.current, {
      zoomSnap: 1,
      minZoom: 0,
      maxZoom: MAP_MAX_ZOOM,
      worldCopyJump: true,
    }).setView([initial.lat ?? DEFAULT_VIEW.lat, initial.lng ?? DEFAULT_VIEW.lng], initial.z ?? DEFAULT_VIEW.z);
    L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(map);
    // Zoom to extent: a button in its own bar right under + and −.
    const Extent = L.Control.extend({
      onAdd() {
        const bar = L.DomUtil.create('div', 'leaflet-bar leaflet-control extentctl');
        const a = L.DomUtil.create('a', '', bar) as HTMLAnchorElement;
        a.href = '#';
        a.title = 'Zoom to layer extent (E)';
        a.setAttribute('role', 'button');
        a.setAttribute('aria-label', 'Zoom to the selected layer’s extent');
        a.innerHTML =
          '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/><rect x="9" y="9" width="6" height="6" rx="1"/></svg>';
        L.DomEvent.disableClickPropagation(bar);
        L.DomEvent.on(a, 'click', (e) => {
          L.DomEvent.preventDefault(e);
          extentRef.current();
        });
        return bar;
      },
    });
    new Extent({ position: 'topleft' }).addTo(map);
    map.createPane('compare').style.zIndex = '250';
    map.createPane('overlay').style.zIndex = '350';
    const sync = () => {
      setZoom(map.getZoom());
      setCenter(map.getCenter());
    };
    map.on('zoomend moveend', sync);
    map.on('move zoom viewreset resize', () => clipRef.current());
    mapRef.current = map;
    gridRef.current = L.layerGroup();
    sync();
    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, [initial]);

  /* Picking a regional layer zooms to its extent; a worldwide one keeps the current view.
     Not on first load, so a shared link opens exactly where it points. */
  const extentSkip = useRef(true);
  useEffect(() => {
    if (extentSkip.current) {
      extentSkip.current = false;
      return;
    }
    // A new base layer starts on its own: Compare and Overlay switch off (their picks are kept),
    // unless the gallery asked to compare it with a second layer.
    const pending = pendingCompareRef.current;
    pendingCompareRef.current = '';
    if (pending) showCompare(pending);
    else {
      setCompareId('');
      setOverlayId('');
    }
    if (selected.bounds) extentRef.current();
  }, [selected.id]);

  /* Base layer */
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const layer = makeTileLayer(selected);
    let ok = 0;
    let bad = 0;
    layer.on('loading', () => {
      ok = 0;
      bad = 0;
      setTiles({ ok, bad });
      setLoading(true);
    });
    layer.on('load', () => setLoading(false));
    layer.on('tileload', () => setTiles({ ok: ++ok, bad }));
    layer.on('tileerror', () => setTiles({ ok, bad: ++bad }));
    layer.addTo(map);
    store(KEYS.selected, selected.id);
    return () => {
      if (map.hasLayer(layer)) map.removeLayer(layer);
    };
  }, [selected]);

  /* Compare layer, shown right of the divider */
  const clipRef = useRef<() => void>(() => {});
  clipRef.current = () => {
    const map = mapRef.current;
    const pane = map?.getPane('compare');
    if (!map || !pane) return;
    if (!compare) {
      pane.style.clip = '';
      return;
    }
    const size = map.getSize();
    const nw = map.containerPointToLayerPoint([0, 0]);
    const se = map.containerPointToLayerPoint(size);
    const x = nw.x + size.x * dividerRef.current;
    pane.style.clip = `rect(${nw.y}px, ${se.x}px, ${se.y}px, ${x}px)`;
  };
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !compare) {
      clipRef.current();
      return;
    }
    const layer = makeTileLayer(compare, 'compare').addTo(map);
    clipRef.current();
    return () => {
      if (map.hasLayer(layer)) map.removeLayer(layer);
    };
  }, [compare]);

  /* Starting a comparison goes to the area both layers cover: a regional layer against a worldwide one
     zooms to the regional one, two regional layers zoom to where they overlap. Not on first load,
     so a shared link opens exactly where it points; and not when the view is already inside that area. */
  const compareSkip = useRef(!!initial.compare);
  useEffect(() => {
    if (compareSkip.current) {
      compareSkip.current = false;
      return;
    }
    const map = mapRef.current;
    if (!map || !compare) return;
    const a = selected.bounds;
    const c = compare.bounds;
    if (!a && !c) return;
    let area: [number, number, number, number];
    if (a && c) {
      area = [Math.max(a[0], c[0]), Math.max(a[1], c[1]), Math.min(a[2], c[2]), Math.min(a[3], c[3])];
      if (area[0] >= area[2] || area[1] >= area[3]) {
        notify(`${selected.name} and ${compare.name} don’t overlap: there’s no area where both have tiles.`, 5000);
        return;
      }
    } else area = (a || c)!;
    const target = L.latLngBounds([area[1], area[0]], [area[3], area[2]]);
    if (target.contains(map.getBounds())) return;
    map.fitBounds(target, { maxZoom: Math.min(selected.maxZoom, compare.maxZoom), padding: [12, 12] });
  }, [compare?.id]);

  /* Overlay layer on top of the base (and compare) layers, e.g. a see-through WMS layer */
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !overlay) return;
    const layer = makeTileLayer(overlay, 'overlay').setOpacity(opacityRef.current).addTo(map);
    overlayLayerRef.current = layer;
    return () => {
      overlayLayerRef.current = null;
      if (map.hasLayer(layer)) map.removeLayer(layer);
    };
  }, [overlay]);
  const opacityRef = useRef(opacity);
  useEffect(() => {
    opacityRef.current = opacity;
    overlayLayerRef.current?.setOpacity(opacity);
  }, [opacity]);

  function startDrag(e: React.PointerEvent<HTMLDivElement>) {
    const wrap = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect();
    e.currentTarget.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      const f = Math.min(0.95, Math.max(0.05, (ev.clientX - wrap.left) / wrap.width));
      dividerRef.current = f;
      setDivider(f);
      clipRef.current();
    };
    const el = e.currentTarget;
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  }

  /* Keep the address bar in step, so the view can be shared */
  useEffect(() => {
    const p = new URLSearchParams();
    p.set('map', `${zoom}/${center.lat.toFixed(5)}/${center.lng.toFixed(5)}`);
    p.set('layer', selected.id);
    if (compare) p.set('compare', compare.id);
    if (overlay) p.set('overlay', overlay.id);
    const hash = '#' + p.toString().replace(/%2F/g, '/');
    mapHashRef.current = hash;
    if (gallery) return;
    if (window.location.hash !== hash) history.replaceState(null, '', hash);
  }, [zoom, center, selected.id, compare, overlay, gallery]);

  /* Panel open/closed: Leaflet must re-measure the map */
  useEffect(() => {
    store(KEYS.panel, panelOpen);
    const t = window.setTimeout(() => mapRef.current?.invalidateSize(), 50);
    return () => window.clearTimeout(t);
  }, [panelOpen]);

  /* Tile grid overlay */
  useEffect(() => {
    const map = mapRef.current;
    const grid = gridRef.current;
    if (!map || !grid) return;
    grid.clearLayers();
    if (!showGrid) {
      map.removeLayer(grid);
      return;
    }
    grid.addTo(map);
    const z = map.getZoom();
    const n = 2 ** z;
    const b = map.getPixelBounds();
    const t0 = b.min!.divideBy(256).floor();
    const t1 = b.max!.divideBy(256).floor();
    if ((t1.x - t0.x + 1) * (t1.y - t0.y + 1) > 400) return;
    for (let tx = t0.x; tx <= t1.x; tx++) {
      for (let ty = t0.y; ty <= t1.y; ty++) {
        if (ty < 0 || ty >= n) continue;
        const nw = map.unproject([tx * 256, ty * 256], z);
        const se = map.unproject([(tx + 1) * 256, (ty + 1) * 256], z);
        L.rectangle(L.latLngBounds(nw, se), { color: '#d6127e', weight: 1, fill: false, interactive: false }).addTo(grid);
        const label = document.createElement('span');
        label.className = 'grid-lbl';
        label.textContent = `${z}/${((tx % n) + n) % n}/${ty}`;
        L.marker(nw, { interactive: false, icon: L.divIcon({ className: '', html: label, iconAnchor: [-4, -4] }) }).addTo(grid);
      }
    }
  }, [showGrid, zoom, center]);

  /* Probe: request the centre tile at each zoom, upward, until two in a row fail */
  const probeToken = useRef(0);
  async function runProbe() {
    const token = ++probeToken.current;
    const b = selected;
    const { lat, lng } = center;
    const results: ProbeResult[] = Array(PROBE_MAX + 1).fill(null);
    setProbe({ layerId: b.id, lat, lng, results: [...results], running: true });
    let fails = 0;
    let seenOk = false;
    let prev: TileCheck | null = null;
    for (let z = b.minZoom; z <= PROBE_MAX; z++) {
      const t = tileAt(lat, lng, z);
      const cur = await checkTile(tileUrl(b, z, t.x, t.y));
      if (token !== probeToken.current) return;
      let ok: ProbeResult = cur.ok;
      if (cur.ok && cur.blob) {
        const look = await tileLook(cur.blob);
        if (token !== probeToken.current) return;
        if (look === 'empty') ok = 'empty';
        // The exact same picture as the zoom below, and not a flat colour: a placeholder, at both zooms.
        else if (look === 'detail' && cur.hash && prev?.hash === cur.hash) {
          ok = 'blank';
          if (results[z - 1] === true) results[z - 1] = 'blank';
        }
      }
      results[z] = ok;
      prev = cur;
      setProbe({ layerId: b.id, lat, lng, results: [...results], running: true });
      if (ok === true) {
        seenOk = true;
        fails = 0;
      } else if (ok === 'blank') {
        if (++fails >= 2) break;
      } else if (seenOk && ++fails >= 2) break;
      // A WMS layer can be empty until you zoom in (it may be set to show only at larger scales), so keep going.
      else if (!seenOk && b.type !== 'wms' && z - b.minZoom >= 3) break;
    }
    setProbe({ layerId: b.id, lat, lng, results: [...results], running: false });
  }
  const probeHere = probe && probe.layerId === selected.id ? probe : null;

  const probeMax = probeHere ? probeHere.results.reduce<number>((m, r, z) => (r === true ? z : m), -1) : -1;
  const probeBlank = !!probeHere?.results.includes('blank');
  const probeMin = probeHere ? probeHere.results.findIndex((r) => r === true) : -1;
  const probeEmpty = !!probeHere?.results.includes('empty');

  /* Keyboard shortcuts */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        // Esc closes the top-most thing, even while typing in a box.
        if (addModal) {
          setError('');
          return setAddModal(false);
        }
        if (gallery) return closeGallery();
        if (dialog !== null || alertMsg || aboutOpen) {
          setDialog(null);
          setAlertMsg('');
          return closeAbout();
        }
        if (drawer) return setDrawer('');
        return setPlaces(null);
      }
      const tag = (e.target as HTMLElement).tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.metaKey || e.ctrlKey || e.altKey) return;
      if (/^[1-9]$/.test(e.key)) {
        const b = all[+e.key - 1];
        if (b) setSelectedId(b.id);
      } else if (e.key === 'g') setShowGrid((v) => !v);
      else if (e.key === 'l') openGallery();
      else if (e.key === 'a') setAddModal(true);
      else if (e.key === 'e') extentRef.current();
      else if (e.key === 'p') setPanelOpen((v) => !v);
      else if (e.key === 'c') setCompareOn(!compare);
      else if (e.key === '/') {
        e.preventDefault();
        (document.querySelector('.goto input') as HTMLInputElement | null)?.focus();
      } else if (e.key === 'Escape') {
        setDialog(null);
        setAlertMsg('');
        setPlaces(null);
        closeAbout();
        setDrawer('');
        closeGallery();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [all, selected.id, gallery, dialog, alertMsg, aboutOpen, drawer, addModal, compare, comparePick]);

  /* Go to: coordinates ("lat, lng" or "lat, lng, zoom") or a place name */
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [searching, setSearching] = useState(false);
  async function goTo(e: FormEvent) {
    e.preventDefault();
    const q = goto.trim();
    if (!q) return;
    const parts = q.split(/[\s,;]+/).filter(Boolean);
    const n = parts.map(Number);
    if (parts.length >= 2 && parts.length <= 3 && n.every(Number.isFinite)) {
      if (Math.abs(n[0]) > 90 || Math.abs(n[1]) > 180) return notify('Latitude must be within ±90 and longitude within ±180');
      setPlaces(null);
      mapRef.current?.setView([n[0], n[1]], n[2] !== undefined ? Math.round(n[2]) : mapRef.current.getZoom());
      return;
    }
    setSearching(true);
    try {
      const found = await searchPlaces(q);
      setPlaces(found);
      if (found.length === 1) flyToPlace(found[0]);
    } catch (err) {
      notify((err as Error).message || 'Search failed');
    } finally {
      setSearching(false);
    }
  }
  function flyToPlace(p: Place) {
    const map = mapRef.current;
    if (!map) return;
    setPlaces(null);
    if (p.bbox) map.fitBounds(L.latLngBounds([p.bbox[0], p.bbox[2]], [p.bbox[1], p.bbox[3]]), { maxZoom: 18 });
    else map.setView([p.lat, p.lng], Math.max(map.getZoom(), 14));
  }

  /* Custom layers */
  const [addedBy, setAddedBy] = useState(() => load<string>(KEYS.addedBy, ''));
  const [form, setForm] = useState(EMPTY_FORM);
  const [error, setError] = useState('');
  const setF = (patch: Partial<FormState>) => setForm((f) => ({ ...f, ...patch }));
  const problem =
    form.type === 'wmts'
      ? (form.url.trim() && !/^https?:\/\//i.test(form.url.trim()) ? 'Must start with http:// or https://' : '') ||
        (form.wmtsTemplate.trim() ? urlProblem(form.wmtsTemplate.trim(), 'xyz') : form.url.trim() ? 'Click Load layers and pick a layer' : '')
      : urlProblem(form.url.trim(), form.type) ||
        (form.type === 'wms' && form.url.trim() && !form.wmsLayers.trim() ? 'Enter a WMS layer name, or use Load layers' : '');
  // What the form will add, for the duplicate check (a WMTS layer is saved as XYZ tiles).
  const formTiles = form.type === 'wmts' ? { url: form.wmtsTemplate, type: 'xyz' as const } : { url: form.url, type: form.type, wmsLayers: form.wmsLayers };
  // The same tiles already in the list (built-in or added here)? Checked as you type.
  const dupe = formTiles.url.trim() && !problem ? findDuplicate(formTiles, all) : undefined;
  const previewUrl = useMemo(() => {
    if (!formTiles.url.trim() || problem) return '';
    const layer = formToLayer(form);
    const z = Math.max(layer.minZoom, Math.min(zoom, layer.maxZoom));
    const t = tileAt(center.lat, center.lng, z);
    return tileUrl({ ...layer, id: 'preview', subdomains: layer.subdomains || 'abc' }, z, t.x, t.y);
  }, [form, problem, zoom, center]);

  /* WMS: list the server's layers with GetCapabilities */
  const [caps, setCaps] = useState<CapLayer[] | null>(null);
  const [capsState, setCapsState] = useState<'' | 'loading' | string>('');
  const [capsFilter, setCapsFilter] = useState('');
  async function loadLayers() {
    const url = form.url.trim();
    if (!url || urlProblem(url, 'wms')) return setCapsState('Enter the WMS service address first.');
    setCapsState('loading');
    setCaps(null);
    try {
      const list = parseCapabilities(await fetchCapabilities(capabilitiesUrl(url, form.wmsVersion)));
      setCaps(list);
      setCapsState(list.length ? '' : 'The server lists no named layers.');
    } catch (err) {
      const msg = (err as Error).message;
      setCapsState(
        /fetch|network|load failed/i.test(msg) ? `${CORS_HELP} The layer name is also in the provider's documentation or in QGIS.` : msg,
      );
    }
  }
  /* WMTS: list the server's layers and turn the chosen one into an XYZ template */
  const [wmtsCaps, setWmtsCaps] = useState<WmtsOption[] | null>(null);
  const [wmtsState, setWmtsState] = useState<'' | 'loading' | string>('');
  const [wmtsFilter, setWmtsFilter] = useState('');
  async function loadWmts() {
    const url = form.url.trim();
    if (!/^https?:\/\//i.test(url)) return setWmtsState('Enter the WMTS service or capabilities address first.');
    const capsUrl = wmtsCapabilitiesUrl(url);
    setWmtsState('loading');
    setWmtsCaps(null);
    try {
      const list = parseWmtsCapabilities(await fetchCapabilities(capsUrl), capsUrl);
      setWmtsCaps(list);
      const usable = list.filter((o) => o.template).length;
      setWmtsState(
        !list.length
          ? 'The server lists no layers.'
          : !usable
            ? 'None of these layers use the Web Mercator grid the map needs, so they can’t be shown here.'
            : '',
      );
    } catch (err) {
      const msg = (err as Error).message;
      setWmtsState(/fetch|network|load failed/i.test(msg) ? CORS_HELP : msg);
    }
  }
  function pickWmts(o: WmtsOption) {
    setF({
      wmtsKey: o.key,
      wmtsTemplate: o.template,
      minZoom: String(o.minZoom),
      maxZoom: String(Math.min(o.maxZoom, 24)),
      bounds: o.bounds ? fmtBounds(o.bounds) : '',
      name: form.name && !wmtsCaps?.some((c) => c.title === form.name) ? form.name : o.title.slice(0, 60),
    });
    setError('');
  }

  const selectedCaps = new Set(form.wmsLayers.split(',').map((x) => x.trim()).filter(Boolean));
  function toggleCap(name: string) {
    const next = new Set(selectedCaps);
    if (next.has(name)) next.delete(name);
    else next.add(name);
    // Coverage area: the combined area of the ticked layers, from the server's own list.
    const ticked = (caps || []).filter((c) => next.has(c.name));
    const boxes = ticked.every((c) => c.bounds) ? ticked.map((c) => c.bounds!) : [];
    const union = boxes.length
      ? [Math.min(...boxes.map((b) => b[0])), Math.min(...boxes.map((b) => b[1])), Math.max(...boxes.map((b) => b[2])), Math.max(...boxes.map((b) => b[3]))]
      : null;
    const worldwide = union && union[2] - union[0] > 300 && union[3] - union[1] > 140;
    setF({
      wmsLayers: Array.from(next).join(','),
      bounds: union && !worldwide ? fmtBounds(union) : '',
      ...(form.name ? {} : { name: caps?.find((c) => c.name === name)?.title || name }),
    });
  }
  const [previewState, setPreviewState] = useState<'loading' | 'ok' | 'bad'>('loading');
  useEffect(() => setPreviewState('loading'), [previewUrl]);

  function addLayer(e: FormEvent) {
    e.preventDefault();
    if (problem) return setError(problem);
    if (dupe) return setError(`This layer is already in the list as “${dupe.name}”.`);
    const fields = formToLayer(form);
    if (fields.minZoom > fields.maxZoom) return setError('Min zoom is above max zoom.');
    if (form.bounds.trim() && !fields.bounds) return setError('Coverage area must be four numbers: west, south, east, north (degrees).');
    if (fields.sourceUrl && !/^https?:\/\/[^\s/]+\.[^\s]+$/i.test(fields.sourceUrl)) return setError('Source website must be a full web address, starting with https://');
    const layer: Basemap = {
      ...fields,
      id: 'c' + Date.now().toString(36),
      addedBy: addedBy.trim().replace(/\s+/g, ' ').slice(0, 60) || undefined,
      addedOn: today(),
      custom: true,
    };
    const next = [...custom, layer];
    setCustom(next);
    store(KEYS.custom, next);
    store(KEYS.addedBy, addedBy.trim());
    setSelectedId(layer.id);
    setError('');
    setForm({ ...EMPTY_FORM, type: form.type });
    setCaps(null);
    setCapsState('');
    setAddModal(false);
    notify(`Added “${layer.name}”`);
  }

  /* Save to file (only with `npm run dev`): the dev server writes the layer into src/basemaps.tsx */
  const [saving, setSaving] = useState('');
  async function saveToFile(b: Basemap) {
    setSaving(b.id);
    try {
      const res = await fetch('/__basemaps/add', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
      const data = (await res.json()) as { id?: string; errors?: string[] };
      if (!res.ok || !data.id) {
        setAlertMsg(`Not saved. Fix these and try again:\n\n- ${(data.errors || ['Unknown error']).join('\n- ')}`);
        return;
      }
      // It's in the file now: drop the browser copy and select the saved one.
      const next = custom.filter((c) => c.id !== b.id);
      store(KEYS.custom, next);
      store(KEYS.selected, data.id);
      setCustom(next);
      if (selectedId === b.id) {
        extentSkip.current = true; // same layer, new id: don't move the map
        setSelectedId(data.id);
      }
      if (compareId === b.id) setCompareId('');
      if (overlayId === b.id) setOverlayId(data.id);
      notify(`Saved “${b.name}” to src/basemaps.tsx. Commit and push to publish it.`);
    } catch {
      setAlertMsg('Not saved: the dev server did not answer. Saving to file only works while `npm run dev` is running.');
    } finally {
      setSaving('');
    }
  }

  /* Suggest on GitHub (live site): opens a ready-filled issue */
  function suggestUrl(b: Basemap) {
    const body = [
      `Please add this layer to \`src/basemaps.tsx\`.`,
      '',
      '```ts',
      toCodeWithNote(b),
      '```',
      '',
      `- Tested at zoom ${zoom} near ${center.lat.toFixed(4)}, ${center.lng.toFixed(4)}`,
      `- Source / terms: ${b.sourceUrl || '(please add a link)'}`,
    ].join('\n');
    return `${REPO_URL.replace(/\/$/, '')}/issues/new?${new URLSearchParams({ title: `Add basemap: ${b.name}`, body, labels: 'basemap' })}`;
  }

  function removeLayer(b: Basemap) {
    const next = custom.filter((c) => c.id !== b.id);
    setCustom(next);
    store(KEYS.custom, next);
    if (selectedId === b.id) setSelectedId(DEFAULT_BASEMAP_ID);
    if (compareId === b.id) setCompareId('');
    if (overlayId === b.id) setOverlayId('');
    notify(`Removed “${b.name}”`);
  }

  /* Save / Suggest / Code / Remove buttons for a layer added in this browser (side panel and All layers page) */
  const layerActions = (b: Basemap) => (
    <>
      {IS_DEV && (
        <button className="mini pri" title="Write this layer into src/basemaps.tsx" onClick={() => saveToFile(b)} disabled={saving === b.id}>
          {saving === b.id ? 'Saving…' : 'Save to file'}
        </button>
      )}
      {!IS_DEV && REPO_URL && (
        <a className="mini" href={suggestUrl(b)} target="_blank" rel="noreferrer" title="Propose this layer on GitHub">
          Suggest
        </a>
      )}
      <button className="mini" title="Copy as code for src/basemaps.tsx" onClick={() => copy(toCodeWithNote(b, makeId(b.name, all.map((x) => x.id))), 'Copied as code')}>
        Code
      </button>
      <button className="x" aria-label={`Remove ${b.name}`} title="Remove" onClick={() => removeLayer(b)}>
        ×
      </button>
    </>
  );

  /* Derived readouts */
  const t = tileAt(center.lat, center.lng, zoom);
  const metresPerPixel = (156543.03392 * Math.cos((center.lat * Math.PI) / 180)) / 2 ** zoom;
  let message = '';
  if (zoom > selected.maxZoom)
    message = `Above this layer's max zoom (${selected.maxZoom}): no tiles.`;
  else if (zoom < selected.minZoom) message = `Below this layer's min zoom (${selected.minZoom}).`;
  else if (tiles.bad > 0 && tiles.ok === 0) message = 'All tiles failed at this zoom: the server may not serve this level here.';

  /* The add-layer form, shown in the Tools panel or in a dialog over the All layers page */
  const addFormBody = (
    <>
      {dupe && !error && (
        <p className="msg warn dupe" role="alert">
          Already in the list as <b>“{dupe.name}”</b>{dupe.custom ? ' (added in this browser)' : ''}.{' '}
          <button
            type="button"
            className="link"
            onClick={() => {
              setSelectedId(dupe.id);
              setAddModal(false);
              closeGallery();
            }}
          >
            Show it on the map
          </button>
        </p>
      )}
      <div className="seg" role="radiogroup" aria-label="Layer type">
        {(['xyz', 'wms', 'wmts'] as const).map((t) => (
          <button
            key={t}
            type="button"
            role="radio"
            aria-checked={form.type === t}
            className={form.type === t ? 'on' : ''}
            onClick={() => {
              setF({ type: t, maxZoom: t === 'wms' ? '18' : '19' });
              setError('');
            }}
          >
            {t === 'xyz' ? 'XYZ tiles' : t === 'wms' ? 'WMS' : 'WMTS'}
          </button>
        ))}
      </div>
      {form.type === 'wms' && (
        <div className="examples">
          <span>Examples:</span>
          {WMS_EXAMPLES.map((ex) => (
            <button
              key={ex.label}
              type="button"
              className="mini"
              onClick={() => {
                setF({ ...ex.fill, type: 'wms' });
                setCaps(null);
                setCapsState(ex.fill.wmsLayers ? '' : 'Click Load layers to choose a layer, or type its name.');
              }}
            >
              {ex.label}
            </button>
          ))}
        </div>
      )}
      <form onSubmit={addLayer} autoComplete="off">
        <label className="field">
          Your name or GitHub username (optional)
          <input value={addedBy} maxLength={60} onChange={(e) => setAddedBy(e.target.value)} placeholder="e.g. your-github-username" />
        </label>
        <label className="field">
          Layer name
          <input value={form.name} onChange={(e) => setF({ name: e.target.value })} placeholder="My tiles" required />
        </label>
        <label className="field">
          {form.type === 'wms' ? 'WMS service address' : form.type === 'wmts' ? 'WMTS service or capabilities address' : 'URL template'}
          <input
            className="mono"
            value={form.url}
            onChange={(e) => setF({ url: e.target.value })}
            placeholder={
              form.type === 'wms'
                ? 'https://example.com/geoserver/wms'
                : form.type === 'wmts'
                  ? 'https://example.com/wmts/1.0.0/WMTSCapabilities.xml'
                  : 'https://{s}.example.com/{z}/{x}/{y}.png'
            }
            aria-invalid={!!problem && !!form.url}
            required
          />
          {problem && form.url && <span className="hint warn">{problem}</span>}
        </label>

        {form.type === 'wmts' && (
          <>
            <div className="layersrow">
              <p className="sub grow">Load the server’s layers, then pick one. Only layers on the Web Mercator grid (the one web maps use) can be shown.</p>
              <button type="button" className="btn" onClick={loadWmts} disabled={wmtsState === 'loading'}>
                {wmtsState === 'loading' ? 'Loading…' : 'Load layers'}
              </button>
            </div>
            {wmtsState && wmtsState !== 'loading' && <p className="sub">{wmtsState}</p>}
            {wmtsCaps && wmtsCaps.length > 0 && (
              <div className="caps">
                {wmtsCaps.length > 8 && (
                  <input
                    type="search"
                    value={wmtsFilter}
                    onChange={(e) => setWmtsFilter(e.target.value)}
                    placeholder={`Filter ${wmtsCaps.length} layers`}
                    aria-label="Filter WMTS layers"
                  />
                )}
                <ul role="radiogroup" aria-label="WMTS layers">
                  {wmtsCaps
                    .filter((o) => !wmtsFilter || `${o.layer} ${o.title} ${o.matrixSet}`.toLowerCase().includes(wmtsFilter.toLowerCase()))
                    .slice(0, 300)
                    .map((o) => (
                      <li key={o.key} className={o.template ? '' : 'off'}>
                        <label className="chk">
                          <input type="radio" name="wmts" checked={form.wmtsKey === o.key} disabled={!o.template} onChange={() => pickWmts(o)} />
                          <span>
                            {o.title}
                            <small className="mono"> {o.matrixSet}{o.template ? ` · z${o.minZoom}–${o.maxZoom}` : ''}</small>
                            {o.why && <small className="why">Can’t be shown: {o.why}.</small>}
                          </span>
                        </label>
                      </li>
                    ))}
                </ul>
              </div>
            )}
            {form.wmtsTemplate && (
              <label className="field">
                Tile address (built from the server’s description; you can edit it)
                <input className="mono" value={form.wmtsTemplate} onChange={(e) => setF({ wmtsTemplate: e.target.value })} />
              </label>
            )}
          </>
        )}

        {form.type === 'wms' && (
          <>
            <div className="layersrow">
              <label className="field grow">
                WMS layer name(s)
                <input
                  className="mono"
                  value={form.wmsLayers}
                  onChange={(e) => setF({ wmsLayers: e.target.value })}
                  placeholder="e.g. india3 or lulc:BR_LULC50K_1112"
                />
              </label>
              <button type="button" className="btn" onClick={loadLayers} disabled={capsState === 'loading'}>
                {capsState === 'loading' ? 'Loading…' : 'Load layers'}
              </button>
            </div>
            {capsState && capsState !== 'loading' && <p className="sub">{capsState}</p>}
            {caps && caps.length > 0 && (
              <div className="caps">
                {caps.length > 8 && (
                  <input
                    type="search"
                    value={capsFilter}
                    onChange={(e) => setCapsFilter(e.target.value)}
                    placeholder={`Filter ${caps.length} layers`}
                    aria-label="Filter layers"
                  />
                )}
                <ul>
                  {caps
                    .filter((c) => !capsFilter || `${c.name} ${c.title}`.toLowerCase().includes(capsFilter.toLowerCase()))
                    .slice(0, 300)
                    .map((c) => (
                      <li key={c.name}>
                        <label className="chk">
                          <input type="checkbox" checked={selectedCaps.has(c.name)} onChange={() => toggleCap(c.name)} />
                          <span>
                            {c.title || c.name}
                            {c.title && c.title !== c.name && <small className="mono"> {c.name}</small>}
                          </span>
                        </label>
                      </li>
                    ))}
                </ul>
              </div>
            )}
            <div className="three">
              <label className="field">
                Format
                <select value={form.wmsFormat} onChange={(e) => setF({ wmsFormat: e.target.value })}>
                  {WMS_FORMATS.map((f) => (
                    <option key={f}>{f}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                Version
                <select value={form.wmsVersion} onChange={(e) => setF({ wmsVersion: e.target.value })}>
                  {WMS_VERSIONS.map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                Projection
                <select value={form.wmsCrs} onChange={(e) => setF({ wmsCrs: e.target.value })}>
                  {WMS_CRS.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="two">
              <label className="field">
                Styles (optional)
                <input value={form.wmsStyles} onChange={(e) => setF({ wmsStyles: e.target.value })} placeholder="default" />
              </label>
              <label className="chk end">
                <input type="checkbox" checked={form.wmsTransparent} onChange={(e) => setF({ wmsTransparent: e.target.checked })} /> Transparent
              </label>
            </div>
          </>
        )}

        {previewUrl && (
          <div className="preview">
            <img
              key={previewUrl}
              src={previewUrl}
              alt="Preview of the tile at the map centre"
              onLoad={() => setPreviewState('ok')}
              onError={() => setPreviewState('bad')}
            />
            <span className={previewState === 'bad' ? 'warn' : previewState === 'ok' ? 'good' : ''}>
              {previewState === 'ok' ? 'Tile loads ✓' : previewState === 'bad' ? 'This tile did not load' : 'Loading preview…'}
              <br />
              <small>
                Tile at the map centre, z{Math.max(parseInt(form.minZoom) || 0, Math.min(zoom, parseInt(form.maxZoom) || 19))}
                {form.type === 'wms' && previewState === 'ok' && ' · a blank tile can mean the layer has no data here'}
              </small>
            </span>
          </div>
        )}
        <div className="two">
          <label className="field">
            Min zoom
            <input type="number" min={0} max={24} value={form.minZoom} onChange={(e) => setF({ minZoom: e.target.value })} />
          </label>
          <label className="field">
            Max zoom
            <input type="number" min={0} max={24} value={form.maxZoom} onChange={(e) => setF({ maxZoom: e.target.value })} />
          </label>
        </div>
        {form.type === 'xyz' && (
          <div className="two">
            <label className="field">
              Subdomains
              <input value={form.subdomains} onChange={(e) => setF({ subdomains: e.target.value })} placeholder="abc" />
            </label>
            <label className="chk end">
              <input type="checkbox" checked={form.tms} onChange={(e) => setF({ tms: e.target.checked })} /> TMS (flip y)
            </label>
          </div>
        )}
        <label className="field">
          Attribution (needed to save or suggest the layer)
          <input value={form.attribution} onChange={(e) => setF({ attribution: e.target.value })} placeholder="© Provider" />
        </label>
        <div className="layersrow">
          <label className="field grow">
            Coverage area (optional): west, south, east, north
            <input
              className="mono"
              value={form.bounds}
              onChange={(e) => setF({ bounds: e.target.value })}
              placeholder="Leave empty for worldwide layers"
            />
          </label>
          <button
            type="button"
            className="btn"
            title="Use the area currently shown on the map"
            onClick={() => {
              const v = mapRef.current?.getBounds();
              if (v) setF({ bounds: fmtBounds([Math.max(-180, v.getWest()), Math.max(-85, v.getSouth()), Math.min(180, v.getEast()), Math.min(85, v.getNorth())]) });
            }}
          >
            Use map view
          </button>
        </div>
        <label className="field">
          Source website (optional)
          <input
            type="url"
            value={form.sourceUrl}
            onChange={(e) => setF({ sourceUrl: e.target.value })}
            placeholder="Page the layer was taken from, e.g. https://bhuvan.nrsc.gov.in/"
          />
        </label>
        {error && <p className="msg warn">{error}</p>}
        <button className="btn pri wide" type="submit" disabled={!!dupe}>Add layer</button>
      </form>
      <p className="sub fine">
        {form.type === 'wms'
          ? 'WMS servers draw each tile on request, so they work at any zoom; max zoom is how far you want to allow. Respect the provider’s terms and credit them.'
          : <>Placeholders {'{z} {x} {y}'}, optional {'{s}'} and {'{r}'}; {'{zz}'} gives the zoom as two digits (05).</>}{' '}
        Layers you add are saved in this browser only. To share one with everyone, use <b>{IS_DEV ? 'Save to file' : REPO_URL ? 'Suggest' : 'Code'}</b>.
      </p>
    </>
  );

  return (
    <div className={`${panelOpen ? 'app' : 'app focus'}${drawer ? ` drawer-${drawer}` : ''}`}>
      <header className="top">
        <div className="brand">
          <Logo size={30} />
          <span>{APP_NAME}</span>
        </div>
        <div className="searchwrap">
          <form className="goto" onSubmit={goTo} role="search">
            <input
              type="search"
              value={goto}
              onChange={(e) => {
                setGoto(e.target.value);
                if (!e.target.value) setPlaces(null);
              }}
              placeholder="Search a place, or type lat, lng, zoom"
              aria-label="Search a place or enter coordinates"
            />
            <button className="btn pri" type="submit" disabled={searching}>
              {searching ? '…' : 'Go'}
            </button>
          </form>
          {places && (
            <div className="places pop">
              {places.length === 0 ? (
                <p className="sub">No places found for “{goto}”.</p>
              ) : (
                <ul>
                  {places.map((p, i) => (
                    <li key={i}>
                      <button onClick={() => flyToPlace(p)}>
                        <span className="pn">{p.name}</span>
                        {p.type && <span className="pt">{p.type}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <p className="sub fine pfoot">
                <span>
                  Search by{' '}
                  <a href="https://nominatim.org/" target="_blank" rel="noreferrer">
                    Nominatim
                  </a>{' '}
                  · © OpenStreetMap contributors
                </span>
                <button className="link" onClick={() => setPlaces(null)}>
                  Close
                </button>
              </p>
            </div>
          )}
        </div>
        <div className="topacts">
          <button className="btn ghost" onClick={openGallery} title="See and search all layers (L)" aria-label="All layers">
            <FolderIcon /><span className="bl">All layers</span>
          </button>
          <button className="btn ghost" onClick={() => setAddModal(true)} title="Add your own XYZ, WMS or WMTS layer (A)" aria-label="Add layer">
            <PlusIcon /><span className="bl">Add layer</span>
          </button>
          <button className="btn ghost" onClick={() => setAboutOpen(true)} title="What this is and how to use it" aria-label="About">
            <InfoIcon /><span className="bl">About</span>
          </button>
          {REPO_URL && (
            <a className="icon" href={REPO_URL} target="_blank" rel="noreferrer" title="View the project on GitHub" aria-label="GitHub repository">
              <GitHubIcon />
            </a>
          )}
          <button className="icon" onClick={() => setPanelOpen((v) => !v)} title={panelOpen ? 'Hide side panels (P)' : 'Show side panels (P)'} aria-label="Toggle side panels">
            {panelOpen ? <ExpandIcon /> : <PanelsIcon />}
          </button>
        </div>
      </header>

      <aside className="left" aria-label="Tools" aria-hidden={!panelOpen} onTouchStart={onDrawerTouchStart} onTouchEnd={onDrawerTouchEnd('left')}>
        <div className="drawerhead">
          <b>Tools</b>
          <button className="icon" aria-label="Close tools" onClick={() => setDrawer('')}>‹</button>
        </div>
        <section className="sec sticky">
          <div className="zoom">
            <span className="zbig">{zoom}</span>
            <div className="zmeta">
              <div>
                current zoom · <b>{selected.name}</b>
              </div>
              <div>
                listed range <b>{selected.minZoom}–{selected.maxZoom}</b>
                {probeHere && !probeHere.running && probeMax >= 0 && (
                  <>
                    {' '}· real max here <b className={probeMax < selected.maxZoom ? 'warn' : 'good'}>{probeMax}</b>
                  </>
                )}
              </div>
            </div>
          </div>
          <div className="row">
            <button className="btn sq" aria-label="Zoom out" onClick={() => mapRef.current?.zoomOut()}>−</button>
            <input
              type="range"
              min={0}
              max={MAP_MAX_ZOOM}
              step={1}
              value={zoom}
              aria-label="Zoom level"
              onChange={(e) => mapRef.current?.setZoom(+e.target.value)}
            />
            <button className="btn sq" aria-label="Zoom in" onClick={() => mapRef.current?.zoomIn()}>+</button>
          </div>
          <ZoomBar min={selected.minZoom} max={selected.maxZoom} zoom={zoom} probe={probeHere?.results} />
          {message && <p className="msg warn">{message}</p>}
        </section>

        <section className="sec">
          <h2>Probe this spot</h2>
          <p className="sub">
            Finds the highest zoom with real tiles at the map centre for <b>{selected.name}</b>.
          </p>
          <button className="btn pri wide" onClick={runProbe} disabled={probeHere?.running}>
            {probeHere?.running ? 'Probing…' : 'Probe max zoom here'}
          </button>
          {probeHere && !probeHere.running && (
            <p className="sub">
              {probeMax < 0
                ? probeEmpty
                  ? 'The server answers, but draws nothing here at any zoom tested: the layer has no data at this spot.'
                  : 'No tiles loaded here at any zoom.'
                : probeMax < selected.maxZoom
                  ? `Tiles stop at z${probeMax} here, below the listed max of ${selected.maxZoom}.`
                  : `Tiles load up to z${probeMax} here${probeMax > selected.maxZoom ? `, above the listed max of ${selected.maxZoom}` : ''}.`}{' '}
              <button className="link" onClick={() => mapRef.current?.setView([probeHere.lat, probeHere.lng], Math.max(probeMax, 0))}>
                Go to z{Math.max(probeMax, 0)}
              </button>
            </p>
          )}
          {probeHere && !probeHere.running && probeEmpty && probeMax >= 0 && (
            <p className="sub warn">
              {probeHere.results.slice(0, probeMin).includes('empty')
                ? `Nothing is drawn here below z${probeMin}: the layer only shows when zoomed in. `
                : ''}
              {probeHere.results.slice(probeMax + 1).includes('empty') ? `Above z${probeMax} the tiles come back empty.` : ''}
            </p>
          )}
          {probeHere && !probeHere.running && probeBlank && (
            <p className="sub warn">
              Above z{probeMax} the server sends a “no data” picture instead of map tiles, so those zooms count as missing.
            </p>
          )}
          <p className="sub fine">
            Some servers send a “no data” picture or an empty, see-through tile instead of an error. The probe counts both as missing.{' '}
            {IS_DEV
              ? 'Tiles from servers that block reading them are fetched through the dev server.'
              : 'It can’t check servers that block reading their tiles; run the app locally with npm run dev for those.'}
          </p>
        </section>

        <section className="sec">
          <div className="sechead">
            <h2>Compare</h2>
            <OnOff label="Compare" on={!!compare} onChange={setCompareOn} />
          </div>
          <label className={compare ? 'field' : 'field dim'}>
            Second layer, right of the divider
            <select
              value={comparePick}
              onChange={(e) => {
                setCompareLast(e.target.value);
                showCompare(e.target.value);
              }}
            >
              {all
                .filter((b) => b.id !== selected.id)
                .map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} (max {b.maxZoom})
                  </option>
                ))}
            </select>
          </label>
        </section>

        <section className="sec">
          <div className="sechead">
            <h2>Overlay</h2>
            <OnOff label="Overlay" on={!!overlay} onChange={setOverlayOn} />
          </div>
          <label className={overlay ? 'field' : 'field dim'}>
            Layer drawn on top, e.g. a see-through WMS layer
            <select
              value={overlayPick}
              onChange={(e) => {
                setOverlayLast(e.target.value);
                showOverlay(e.target.value);
              }}
            >
              {all
                .filter((b) => b.id !== selected.id)
                .map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                    {b.type === 'wms' ? ' (WMS)' : ''}
                  </option>
                ))}
            </select>
          </label>
          {overlay && (
            <label className="field opac">
              Opacity <b>{Math.round(opacity * 100)}%</b>
              <input type="range" min={0} max={1} step={0.05} value={opacity} onChange={(e) => setOpacity(+e.target.value)} aria-label="Overlay opacity" />
            </label>
          )}
        </section>

        <section className="sec">
          <h2>Display</h2>
          <div className="opts">
            <label className="chk"><input type="checkbox" checked={showGrid} onChange={(e) => setShowGrid(e.target.checked)} /> Tile grid</label>
          </div>
        </section>

      </aside>

      <main className="mapwrap">
        <div ref={mapEl} className="map" />
        <button className="edge l" onClick={() => setDrawer('left')} aria-label="Open tools: zoom, probe, compare, overlay">
          <span className="ei">
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
              <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
            </svg>
          </span>
          <span className="et">Tools</span>
        </button>
        <button className="edge r" onClick={() => setDrawer('right')} aria-label="Open base layers">
          <span className="ei">
            <Logo size={24} />
          </span>
          <span className="et">Layers</span>
        </button>
        <div className="zbadge" aria-live="polite">
          <span className={loading ? 'dot on' : 'dot'} title={loading ? 'Loading tiles' : 'Tiles loaded'} />z {zoom}
          <small>max {selected.maxZoom}</small>
        </div>
        {compare && (
          <>
            <div className="divider" style={{ left: `${divider * 100}%` }} onPointerDown={startDrag} role="separator" aria-label="Drag to compare layers">
              <span className="grip">
                <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M9 7l-5 5 5 5M15 7l5 5-5 5" />
                </svg>
              </span>
            </div>
            <span className="side l">{selected.name} · max {selected.maxZoom}</span>
            <span className="side r">{compare.name} · max {compare.maxZoom}</span>
          </>
        )}
        {toast && !gallery && <div className="toast" role="status">{toast}</div>}
      </main>

      <aside className="right" aria-label="Base layers" aria-hidden={!panelOpen} onTouchStart={onDrawerTouchStart} onTouchEnd={onDrawerTouchEnd('right')}>
        <div className="drawerhead">
          <button className="icon" aria-label="Close base layers" onClick={() => setDrawer('')}>›</button>
          <b>Base layer</b>
          <button className="link" onClick={() => { setDrawer(''); openGallery(); }}>
            See all
          </button>
        </div>
        <section className="sec">
          <div className="rhead">
            <h2>Base layer</h2>
            <button className="link" onClick={openGallery}>
              See all
            </button>
          </div>
          <ul className="cards">
            {all.map((b) => (
              <li key={b.id} className={b.id === selected.id ? 'card on' : 'card'}>
                <label className="thumb" htmlFor={`r_${b.id}`}>
                  <Preview layer={b} showWhere />
                  <span className="cap">
                    <input type="radio" name="basemap" id={`r_${b.id}`} checked={b.id === selected.id}
                      onChange={() => {
                        setSelectedId(b.id);
                        if (isPhone()) window.setTimeout(() => setDrawer(''), 250);
                      }}
                    />
                    <span>{b.name}</span>
                  </span>
                </label>
                <div className="meta">
                  <span>
                    z{b.minZoom}–{b.maxZoom}
                    {b.type === 'wms' && <span className="tag wms">WMS</span>}
                    {b.custom && <CustomTag />}
                  </span>
                  <button className="link" onClick={() => copy(tileLink(b), 'Tile link copied')} title={tileLink(b)}>
                    Copy tile link
                  </button>
                </div>
                {(b.addedBy || b.addedOn) && (
                  <div className="by">
                    added{b.addedBy ? ` by ${b.addedBy}` : ''}
                    {b.addedOn ? ` on ${formatDate(b.addedOn)}` : ''}
                  </div>
                )}
                {b.custom && <span className="acts">{layerActions(b)}</span>}
              </li>
            ))}
          </ul>
          {custom.length > 1 && (
            <button className="btn wide" onClick={() => copy(custom.map((b) => toCodeWithNote(b)).join('\n'), `Copied ${custom.length} layers as code`)}>
              Copy all my layers as code
            </button>
          )}
        </section>
      </aside>

      <footer className="status">
        <span className={loading ? 'dot on' : 'dot'} title={loading ? 'Loading tiles' : 'Tiles loaded'} />
        <span>
          Centre <b className="mono">{center.lat.toFixed(5)}, {center.lng.toFixed(5)}</b>
        </span>
        <span>
          Tile <b className="mono">{zoom}/{t.x}/{t.y}</b>
        </span>
        <span>
          Scale <b className="mono">{metresPerPixel >= 1 ? metresPerPixel.toFixed(2) : metresPerPixel.toFixed(3)} m/px</b>
        </span>
        <span className={tiles.bad ? 'bad' : ''}>
          Tiles <b className="mono">{tiles.ok} ok · {tiles.bad} failed</b>
        </span>
        <span className="grow" />
        <span className="keys" tabIndex={0} aria-describedby="keypop">
          Shortcuts
          <span className="keypop" id="keypop" role="tooltip">
            <span><kbd>1</kbd>–<kbd>9</kbd> base layer (list order)</span>
            <span><kbd>/</kbd> search</span>
            <span><kbd>C</kbd> compare on/off</span>
            <span><kbd>G</kbd> tile grid</span>
            <span><kbd>L</kbd> all layers page</span>
            <span><kbd>A</kbd> add a layer</span>
            <span><kbd>E</kbd> zoom to layer extent</span>
            <span><kbd>P</kbd> hide/show panels</span>
            <span><kbd>+</kbd> <kbd>−</kbd> zoom</span>
            <span><kbd>Esc</kbd> close dialogs</span>
          </span>
        </span>
      </footer>

      {gallery && (
        <div className="gallery" role="dialog" aria-modal="true" aria-labelledby="gal-title">
          <div className="ghead">
            <div className="brand">
              <Logo size={30} />
              <span>{APP_NAME}</span>
            </div>
            <div className="gheadacts">
              <button className="btn ghost" onClick={() => setAddModal(true)} title="Add your own XYZ or WMS layer">
                <PlusIcon />
                <span>Add a layer</span>
              </button>
              {REPO_URL && (
                <a className="icon" href={REPO_URL} target="_blank" rel="noreferrer" title="View the project on GitHub" aria-label="GitHub repository">
                  <GitHubIcon />
                </a>
              )}
              <button className="btn pri" onClick={closeGallery}>
                ← Back to map
              </button>
            </div>
          </div>
          <div className="gmain">
            <h1 id="gal-title">
              All layers <span className="count">{galleryList.length === all.length ? all.length : `${galleryList.length} of ${all.length}`}</span>
            </h1>
            <div className="gtools">
              <input
                type="search"
                value={gq}
                onChange={(e) => setGq(e.target.value)}
                placeholder="Search by name, provider, WMS layer, type or contributor"
                aria-label="Search layers"
                autoFocus
              />
              <div className="chips" role="radiogroup" aria-label="Filter layers">
                {(
                  [
                    ['all', 'All'],
                    ['xyz', 'XYZ tiles'],
                    ['wms', 'WMS'],
                    ['shared', 'Shared'],
                    ['local', 'Local'],
                  ] as const
                ).map(([k, label]) => (
                  <button key={k} role="radio" aria-checked={gKind === k} className={gKind === k ? 'chip on' : 'chip'} onClick={() => setGKind(k)}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
            {pairA && (
              <p className="pairbar" role="status">
                <span>
                  Comparing <b>{byId(pairA)?.name}</b>: pick a second layer to show beside it.
                </span>
                <button className="link" onClick={() => setPairA('')}>
                  Cancel
                </button>
              </p>
            )}
            {galleryList.length === 0 ? (
              <p className="empty">
                No layers match{gq ? ` “${gq}”` : ''}.{' '}
                <button
                  className="link"
                  onClick={() => {
                    setGq('');
                    setGKind('all');
                  }}
                >
                  Show all layers
                </button>
              </p>
            ) : (
              <ul className="ggrid">
                {galleryList.map((b) => (
                  <li
                    key={b.id}
                    className={b.id === selected.id ? 'gcard on' : 'gcard'}
                    title={`Open ${b.name} on the map`}
                    onClick={(e) => {
                      // Anywhere on the card opens the layer; its own buttons and links keep their actions.
                      if ((e.target as HTMLElement).closest('button, a, input, label')) return;
                      if (b.id === selected.id) {
                        if (b.bounds) extentRef.current(); // already selected and regional: still go to its area
                      } else setSelectedId(b.id);
                      closeGallery();
                    }}
                  >
                    <div className="thumb">
                      <Preview layer={b} showWhere />
                    </div>
                    <div className="gbody">
                      <h3>
                        {b.name}
                        {b.type === 'wms' && <span className="tag wms">WMS</span>}
                        {b.custom && <CustomTag />}
                      </h3>
                      <p className="gmeta">
                        {b.type === 'wms' ? 'WMS' : 'XYZ tiles'} · zoom {b.minZoom}–{b.maxZoom} · {b.bounds ? 'regional' : 'worldwide'}
                        {b.wmsLayers && (
                          <>
                            {' '}
                            · <span className="mono">{b.wmsLayers}</span>
                          </>
                        )}
                      </p>
                      <p className="gmeta glinks">
                        {b.sourceUrl ? (
                          <a href={b.sourceUrl} target="_blank" rel="noreferrer">
                            {host(b.sourceUrl) || 'Source'} ↗
                          </a>
                        ) : (
                          <span>Tiles from {host(b.url) || 'unknown host'}</span>
                        )}
                        <button className="link" onClick={() => copy(tileLink(b), 'Tile link copied')} title={tileLink(b)}>
                          Copy tile link
                        </button>
                      </p>
                      {(b.addedBy || b.addedOn) && (
                        <p className="gmeta byline">
                          added{b.addedBy ? ` by ${b.addedBy}` : ''}
                          {b.addedOn ? ` on ${formatDate(b.addedOn)}` : ''}
                        </p>
                      )}
                      <div className="gacts">
                        <button
                          className="btn pri"
                          onClick={() => {
                            setSelectedId(b.id);
                            closeGallery();
                          }}
                          disabled={b.id === selected.id}
                        >
                          {b.id === selected.id ? 'Currently on map' : 'Use on map'}
                        </button>
                        <button
                          className={pairA === b.id ? 'btn on' : 'btn'}
                          aria-pressed={pairA === b.id}
                          onClick={() => {
                            if (!pairA) setPairA(b.id);
                            else if (pairA === b.id) setPairA('');
                            else comparePair(pairA, b.id);
                          }}
                          title={
                            !pairA ? 'Pick this layer, then a second one to compare it with'
                              : pairA === b.id ? 'Picked: choose a second layer, or click again to cancel'
                              : `Compare ${byId(pairA)?.name ?? ''} with ${b.name}`
                          }
                        >
                          {!pairA ? 'Compare' : pairA === b.id ? '✓ Picked' : 'Compare with this'}
                        </button>
                      </div>
                      {b.custom && <div className="acts gown">{layerActions(b)}</div>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
      {toast && gallery && <div className="toast gtoast" role="status">{toast}</div>}
      {drawer && <div className="backdrop" onClick={() => setDrawer('')} aria-hidden="true" />}
      {addModal && (
        <div className="modal addmodal" role="dialog" aria-modal="true" aria-labelledby="add-title" onClick={() => { setAddModal(false); setError(''); }}>
          <div className="box add" onClick={(e) => e.stopPropagation()}>
            <div className="addhead">
              <h2 id="add-title">Add a layer</h2>
              <button className="x" onClick={() => { setAddModal(false); setError(''); }} aria-label="Close">✕</button>
            </div>
            {addFormBody}
          </div>
        </div>
      )}

      {aboutOpen && (
        <div className="modal" role="dialog" aria-modal="true" aria-labelledby="about-title" onClick={closeAbout}>
          <div className="box about" onClick={(e) => e.stopPropagation()}>
            <div className="abouthead">
              <Logo size={44} />
              <h2 id="about-title">{APP_NAME}</h2>
            </div>
            <p>
              Check how far basemap layers looks! <br /><br /> Tile servers list a maximum zoom, but real coverage varies by place: some areas run out of
              detail early. This tool shows the current zoom, compares layers side by side, and probes where tiles stop, for XYZ tile layers and WMS
              services such as ISRO’s Bhuvan.
            </p>
            <h3>How to use it</h3>
            <ol>
              <li><b>Find a place</b> with the search box at the top, or type <code>lat, lng, zoom</code>.</li>
              <li><b>Pick a base layer</b> on the right. The big number on the left is the current zoom.</li>
              <li><b>Probe max zoom here</b> tests the tile under the map centre at every zoom and shows where it really stops.</li>
              <li><b>Compare</b> puts a second layer beside the first with a divider you can drag; <b>Overlay</b> draws one on top, with opacity.</li>
              <li><b>Add layer</b> (top bar, or press A) for any XYZ, WMS or WMTS service, with its source website and your name.</li>
              <li>The address bar always holds the current view, so you can share the URL to show exactly what you’re looking at. Hover over <b>Shortcuts</b> in the status bar for keyboard keys.</li>
            </ol>
            <h3>Sharing layers</h3>
            <p>
              Layers you add stay in your browser.{' '}
              {REPO_URL
                ? 'Use Suggest on a layer to propose it on GitHub; once a maintainer merges it, everyone sees it.'
                : 'To share one, copy it with Code and add it to src/basemaps.tsx in the project.'}
            </p>
            <p className="note">
              <b>Terms of use:</b> the layers shown here belong to their providers. To use any of them in your own work, please refer to the
              original source for its terms and conditions, and keep the attribution it requires.
            </p>
            <p className="fine sub">
              Built with Leaflet and open map data © OpenStreetMap contributors. Made with Claude (Anthropic’s AI assistant). The code is released
              under CC0 1.0.
            </p>
            <div className="aboutacts">
              {REPO_URL && (
                <a className="btn" href={REPO_URL} target="_blank" rel="noreferrer">
                  Project on GitHub ↗
                </a>
              )}
              <button className="btn pri" onClick={closeAbout} autoFocus>
                Start
              </button>
            </div>
          </div>
        </div>
      )}
      {alertMsg && (
        <div className="modal" role="alertdialog" aria-modal="true" aria-label="Message" onClick={() => setAlertMsg('')}>
          <div className="box" onClick={(e) => e.stopPropagation()}>
            <p>{alertMsg}</p>
            <button className="btn pri" onClick={() => setAlertMsg('')} autoFocus>OK</button>
          </div>
        </div>
      )}
      {dialog !== null && (
        <div className="modal" role="dialog" aria-modal="true" aria-label="Copy text" onClick={() => setDialog(null)}>
          <div className="box" onClick={(e) => e.stopPropagation()}>
            <p>Copying was blocked. Select the text and copy it yourself:</p>
            <textarea readOnly value={dialog} rows={10} onFocus={(e) => e.currentTarget.select()} autoFocus />
            <button className="btn pri" onClick={() => setDialog(null)}>Close</button>
          </div>
        </div>
      )}
    </div>
  );
}

/** A small map drawn from four tiles of the layer: the preview region (PREVIEW in src/config.ts), or the layer's own area. */
function Preview({ layer, showWhere = false }: { layer: Basemap; showWhere?: boolean }) {
  const f = previewFrame(layer, PREVIEW);
  if (!f) return <span className="noprev">No preview</span>;
  const n = 2 ** f.z;
  return (
    <>
      <span className="mosaic" style={{ left: f.left, top: f.top }} aria-hidden="true">
        {[f.y0, f.y0 + 1].map((ty) =>
          [f.x0, f.x0 + 1].map((tx) => (
            <img
              key={`${tx}/${ty}`}
              src={tileUrl(layer, f.z, ((tx % n) + n) % n, ty)}
              alt=""
              loading="lazy"
              decoding="async"
              onLoad={(e) => (e.currentTarget.style.opacity = '1')}
            />
          )),
        )}
      </span>
      {showWhere && f.own && <span className="where">Layer area · z{f.z}</span>}
    </>
  );
}

/** An On / Off pair of radio buttons, for switching a tool on or off. */
function OnOff({ label, on, onChange }: { label: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className="onoff" role="radiogroup" aria-label={label}>
      {([true, false] as const).map((v) => (
        <button key={String(v)} type="button" role="radio" aria-checked={on === v} className={on === v ? 'on' : ''} onClick={() => onChange(v)}>
          {v ? 'On' : 'Off'}
        </button>
      ))}
    </div>
  );
}

/** A strip of cells z0…z22: the listed range, the current zoom and, after a probe, which zooms really load here. */
function ZoomBar({ min, max, zoom, probe }: { min: number; max: number; zoom: number; probe?: ProbeResult[] }) {
  return (
    <div className="zbar" aria-label={`Listed zoom range ${min} to ${max}, current zoom ${zoom}`}>
      {Array.from({ length: PROBE_MAX + 1 }, (_, z) => {
        const p = probe?.[z];
        const cls = ['c', z >= min && z <= max ? 'in' : '', p === true ? 'ok' : p === false || p === 'blank' || p === 'empty' ? 'no' : '', z === zoom ? 'cur' : ''].join(' ');
        const note = p === true ? ' · loads here' : p === false ? ' · no tile here' : p === 'blank' ? ' · “no data” picture here' : p === 'empty' ? ' · empty tile, nothing drawn here' : '';
        return (
          <span key={z} className={cls} title={`z${z}${note}`}>
            {z % 5 === 0 || z === zoom ? z : ''}
          </span>
        );
      })}
    </div>
  );
}
