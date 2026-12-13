/**
 * Turns a layer into source code for the BASEMAPS array in src/basemaps.tsx.
 * Used by the app (Code / Suggest buttons) and by the dev-server plugin
 * in vite.config.ts (Save to file).
 */
import type { Basemap } from './basemaps';

/** "My Tiles!" -> "my-tiles", made unique against ids already in use. */
export function makeId(name: string, taken: Iterable<string> = []): string {
  const used = new Set(taken);
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'layer';
  let id = base;
  for (let i = 2; used.has(id); i++) id = `${base}-${i}`;
  return id;
}

/** Today's date in the viewer's own time zone, as YYYY-MM-DD. */
export function today(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** "2026-12-11" -> "11 Dec 2026" (no time-zone shift). */
export function formatDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${+m[3]} ${months[+m[2] - 1] ?? ''} ${m[1]}`;
}

/**
 * Makes sure an attribution starts with "&copy; ".
 * "OSM" -> "&copy; OSM"; "© OSM" or "(c) OSM" -> "&copy; OSM"; text already starting
 * with "&copy;" is kept as is. Empty text stays empty (validation reports it).
 */
export function withCopyright(attribution: string | undefined): string {
  const a = (attribution || '').trim();
  if (!a) return '';
  if (/^&copy;/i.test(a)) return a;
  return `&copy; ${a.replace(/^(©|\(c\)|&#169;|&#xa9;)\s*/i, '')}`;
}

/** The entry as it should appear in src/basemaps.tsx (two-space indent, trailing comma). */
export function toCode(b: Basemap, id = makeId(b.name)): string {
  return [
    `  {`,
    `    id: ${JSON.stringify(id)},`,
    `    name: ${JSON.stringify(b.name)},`,
    ...(b.type === 'wms' ? [`    type: "wms",`] : []),
    `    url: ${JSON.stringify(b.url)},`,
    ...(b.type === 'wms'
      ? [
          `    wmsLayers: ${JSON.stringify(b.wmsLayers || '')},`,
          ...(b.wmsFormat && b.wmsFormat !== 'image/png' ? [`    wmsFormat: ${JSON.stringify(b.wmsFormat)},`] : []),
          ...(b.wmsVersion && b.wmsVersion !== '1.1.1' ? [`    wmsVersion: ${JSON.stringify(b.wmsVersion)},`] : []),
          ...(b.wmsCrs && b.wmsCrs !== 'EPSG:3857' ? [`    wmsCrs: ${JSON.stringify(b.wmsCrs)},`] : []),
          ...(b.wmsStyles ? [`    wmsStyles: ${JSON.stringify(b.wmsStyles)},`] : []),
          ...(b.wmsTransparent === false ? [`    wmsTransparent: false,`] : []),
        ]
      : []),
    ...(b.subdomains ? [`    subdomains: ${JSON.stringify(b.subdomains)},`] : []),
    `    minZoom: ${b.minZoom},`,
    `    maxZoom: ${b.maxZoom},`,
    `    attribution: ${JSON.stringify(withCopyright(b.attribution))},`,
    ...(b.bounds ? [`    bounds: [${b.bounds.map((n) => +n.toFixed(4)).join(', ')}],`] : []),
    ...(b.sourceUrl ? [`    sourceUrl: ${JSON.stringify(b.sourceUrl)},`] : []),
    ...(b.tms ? [`    tms: true,`] : []),
    ...(b.addedBy ? [`    addedBy: ${JSON.stringify(b.addedBy)},`] : []),
    ...(b.addedOn ? [`    addedOn: ${JSON.stringify(b.addedOn)},`] : []),
    `  },`,
  ].join('\n');
}

/** The entry as a plain object, ready to be checked and written (custom flag and local id dropped). */
export function toEntry(b: Basemap, id: string): Basemap {
  const e: Basemap = { id, name: b.name, url: b.url, minZoom: b.minZoom, maxZoom: b.maxZoom, attribution: withCopyright(b.attribution) };
  if (b.type === 'wms') {
    e.type = 'wms';
    e.wmsLayers = b.wmsLayers || '';
    if (b.wmsFormat && b.wmsFormat !== 'image/png') e.wmsFormat = b.wmsFormat;
    if (b.wmsVersion && b.wmsVersion !== '1.1.1') e.wmsVersion = b.wmsVersion;
    if (b.wmsCrs && b.wmsCrs !== 'EPSG:3857') e.wmsCrs = b.wmsCrs;
    if (b.wmsStyles) e.wmsStyles = b.wmsStyles;
    if (b.wmsTransparent === false) e.wmsTransparent = false;
  } else {
    if (b.subdomains) e.subdomains = b.subdomains;
    if (b.tms) e.tms = true;
  }
  if (b.bounds) e.bounds = b.bounds.map((n) => +n.toFixed(4)) as Basemap['bounds'];
  if (b.sourceUrl) e.sourceUrl = b.sourceUrl;
  if (b.addedBy) e.addedBy = b.addedBy;
  if (b.addedOn) e.addedOn = b.addedOn;
  return e;
}

/** Strips line breaks and control characters, so text is safe inside a // comment. */
function oneLine(s: string): string {
  return s.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ').trim();
}

/**
 * Inserts an entry at the end of the BASEMAPS array in the source of src/basemaps.tsx.
 * `note` is an optional comment line, e.g. "Added from the app by priya on 2026-12-11".
 */
export function insertEntry(source: string, entry: Basemap, note?: string): string {
  const start = source.indexOf('export const BASEMAPS');
  const end = start < 0 ? -1 : source.indexOf('\n];', start);
  if (end < 0) throw new Error('Could not find the BASEMAPS array in src/basemaps.tsx.');
  const comment = note ? `\n  // ${oneLine(note)}` : '';
  return `${source.slice(0, end)}\n${comment}\n${toCode(entry, entry.id)}${source.slice(end)}`;
}

/** The comment line written above an added entry. */
export function addedNote(entry: Basemap, via: string): string {
  return `Added ${via}${entry.addedBy ? ` by ${entry.addedBy}` : ''}${entry.addedOn ? ` on ${entry.addedOn}` : ''}`;
}

/**
 * The entry with its "// Added from the app by <name> on <date>" comment line above it,
 * as copied by the app's Code and Copy all buttons and sent with Suggest.
 */
export function toCodeWithNote(b: Basemap, id = makeId(b.name)): string {
  return `  // ${oneLine(addedNote(b, 'from the app'))}\n${toCode(b, id)}`;
}
