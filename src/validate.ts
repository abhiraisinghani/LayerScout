/**
 * Validation rules for basemap entries.
 *
 * Used in two places:
 *  - the app's "Add an XYZ layer" form (urlProblem), and
 *  - scripts/check-basemaps.ts, which checks src/basemaps.tsx on every
 *    push and pull request, so a bad contribution can't break the site.
 */
import type { Basemap } from './basemaps';
import { WMS_CRS, WMS_FORMATS, WMS_VERSIONS } from './tiles';

/** Query parameters that usually carry a private key or token. */
const SECRET_PARAMS = /[?&](api[_-]?key|apikey|key|access[_-]?token|token|secret|signature)=/i;

/** Returns a short problem description for a layer URL, or '' if it looks fine. */
export function urlProblem(url: string, type: Basemap['type'] = 'xyz'): string {
  if (!url) return '';
  if (!/^https?:\/\//i.test(url)) return 'Must start with http:// or https://';
  if (type === 'wms') {
    if (/\{[a-z-]+\}/i.test(url)) return 'A WMS address has no {z}/{x}/{y}: use the service URL, e.g. https://example.com/wms';
    if (/[?&]request=getmap/i.test(url)) return 'Use the service address only, without a GetMap request';
    return '';
  }
  // {zz} is the zoom as two digits ("05"), used by some WMTS servers.
  const missing = /\{zz?\}/.test(url) ? [] : ['{z}'];
  if (!url.includes('{x}')) missing.push('{x}');
  if (!/\{-?y\}/.test(url)) missing.push('{y}');
  return missing.length ? `Missing ${missing.join(', ')}` : '';
}

/**
 * A key that is the same for two entries pointing at the same tiles, so near-copies count as duplicates:
 * http/https, letter case in the host, a trailing slash, {r}, and a subdomain written as {s} or as
 * a single letter or digit (a.tile… vs {s}.tile… vs tile…) are ignored. For WMS the query string is
 * ignored and the layer list is compared in any order.
 */
export function layerKey(b: Pick<Basemap, 'url' | 'type' | 'wmsLayers'>): string {
  let u = (b.url || '').trim().replace(/^https?:\/\//i, '');
  const slash = u.indexOf('/');
  let host = (slash < 0 ? u : u.slice(0, slash)).toLowerCase();
  let path = slash < 0 ? '' : u.slice(slash);
  host = host.replace(/^(\{s\}|[a-z0-9])\./, '');
  if (b.type === 'wms') {
    path = path.split('?')[0];
    const layers = (b.wmsLayers || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean).sort().join(',');
    return `wms ${host}${path.replace(/\/+$/, '')} ${layers}`;
  }
  path = path.replace(/\{r\}/g, '').replace(/\/+$/, '');
  return `xyz ${host}${path}`;
}

/** Returns the existing layer that shows the same tiles as `b`, if any. */
export function findDuplicate<T extends Basemap>(b: Pick<Basemap, 'url' | 'type' | 'wmsLayers'>, list: T[]): T | undefined {
  const key = layerKey(b);
  return list.find((x) => layerKey(x) === key);
}

/** Checks the whole default list. Returns one message per problem; an empty array means all good. */
export function validateBasemaps(list: Basemap[], defaultId: string): string[] {
  const errors: string[] = [];
  const ids = new Map<string, number>();
  const urls = new Map<string, string>();

  list.forEach((b, i) => {
    const where = `Entry ${i + 1} (${b.id || b.name || 'no id'})`;
    const err = (msg: string) => errors.push(`${where}: ${msg}`);

    // id
    if (!b.id) err('id is missing.');
    else if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(b.id)) err(`id "${b.id}" must be lowercase letters, digits and single hyphens, e.g. "my-layer".`);
    if (b.id) {
      if (ids.has(b.id)) err(`id "${b.id}" is already used by entry ${ids.get(b.id)! + 1}.`);
      else ids.set(b.id, i);
    }

    // name
    if (!b.name || !b.name.trim()) err('name is missing.');
    else if (b.name.length > 60) err('name is longer than 60 characters.');
    else if (/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(b.name)) err('name contains a line break or control character.');

    // url
    const isWms = b.type === 'wms';
    if (b.type !== undefined && b.type !== 'xyz' && b.type !== 'wms') err('type must be "xyz" or "wms", or left out.');
    const p = urlProblem(b.url || '', b.type);
    if (!b.url) err('url is missing.');
    else if (p) err(`url: ${p}.`);
    else {
      if (!/^https:\/\//i.test(b.url)) err('url must use https:// (http tiles are blocked on the https site).');
      if (SECRET_PARAMS.test(b.url)) err('url looks like it contains an API key or token. Never commit keys; add such layers in the app panel instead.');
      if (!isWms && /\{s\}/.test(b.url) && !b.subdomains) err('url uses {s} but subdomains is not set (e.g. "abc").');
      const key = layerKey(b);
      if (urls.has(key)) err(`${isWms ? 'url and wmsLayers are' : 'url is'} the same as "${urls.get(key)}".`);
      else urls.set(key, b.id);
    }
    if (b.subdomains !== undefined && !/^[a-z0-9]+$/i.test(b.subdomains)) err('subdomains must be letters or digits only, e.g. "abc".');

    // WMS settings
    if (isWms) {
      if (!b.wmsLayers || !b.wmsLayers.trim()) err('wmsLayers is missing: the WMS layer name(s), e.g. "india3".');
      else if (!/^[\w:.\-]+(,[\w:.\-]+)*$/.test(b.wmsLayers)) err('wmsLayers must be layer names separated by commas, without spaces.');
      if (b.wmsFormat !== undefined && !(WMS_FORMATS as readonly string[]).includes(b.wmsFormat)) err(`wmsFormat must be one of ${WMS_FORMATS.join(', ')}.`);
      if (b.wmsVersion !== undefined && !(WMS_VERSIONS as readonly string[]).includes(b.wmsVersion)) err(`wmsVersion must be ${WMS_VERSIONS.join(' or ')}.`);
      if (b.wmsCrs !== undefined && !(WMS_CRS as readonly string[]).includes(b.wmsCrs)) err(`wmsCrs must be ${WMS_CRS.join(' or ')}.`);
      if (b.wmsStyles !== undefined && !/^[\w:.\-]*(,[\w:.\-]*)*$/.test(b.wmsStyles)) err('wmsStyles must be style names separated by commas.');
      if (b.tms || b.subdomains) err('tms and subdomains are for XYZ layers only.');
    } else if (b.wmsLayers || b.wmsFormat || b.wmsVersion || b.wmsCrs || b.wmsStyles || b.wmsTransparent !== undefined) {
      err('wms… fields need type: "wms".');
    }

    // zoom
    for (const k of ['minZoom', 'maxZoom'] as const) {
      const v = b[k];
      if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > 24) err(`${k} must be a whole number from 0 to 24.`);
    }
    if (Number.isInteger(b.minZoom) && Number.isInteger(b.maxZoom) && b.minZoom > b.maxZoom) err('minZoom is above maxZoom.');

    // attribution: required by nearly every provider's terms
    if (!b.attribution || !b.attribution.trim()) err('attribution is missing. Tile providers require credit, e.g. "&copy; OpenStreetMap contributors".');
    if (b.attribution && /<script|on\w+=|javascript:/i.test(b.attribution)) err('attribution contains script or event-handler HTML.');

    // coverage area
    if (b.bounds !== undefined) {
      const v = b.bounds;
      if (!Array.isArray(v) || v.length !== 4 || !v.every((n) => typeof n === 'number' && Number.isFinite(n))) err('bounds must be four numbers: [west, south, east, north].');
      else if (v[0] < -180 || v[2] > 180 || v[1] < -90 || v[3] > 90 || v[0] >= v[2] || v[1] >= v[3])
        err('bounds must be [west, south, east, north] in degrees, with west < east and south < north.');
    }

    // source website
    if (b.sourceUrl !== undefined) {
      let ok = false;
      try {
        ok = /^https?:$/.test(new URL(b.sourceUrl).protocol);
      } catch {
        ok = false;
      }
      if (!ok) err('sourceUrl must be a web address starting with https:// (the website the layer comes from).');
    }

    // contributor
    if (b.addedBy !== undefined && (!b.addedBy.trim() || b.addedBy.length > 60)) err('addedBy must be 1 to 60 characters, or left out.');
    if (b.addedBy && /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(b.addedBy)) err('addedBy contains a line break or control character.');
    if (b.addedOn !== undefined) {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(b.addedOn);
      const d = m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null;
      if (!m || !d || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) err(`addedOn "${b.addedOn}" must be a real date written YYYY-MM-DD, e.g. "2026-12-11".`);
      else if (+m[1] < 2020 || d.getTime() > Date.now() + 2 * 86400000) err(`addedOn "${b.addedOn}" is in the future or implausibly old.`);
    }

    // custom is only for layers added in the browser
    if (b.custom) err('custom: true is only for layers added in the app; remove it from src/basemaps.tsx.');
  });

  if (!ids.has(defaultId)) errors.push(`DEFAULT_BASEMAP_ID "${defaultId}" does not match any entry's id.`);
  return errors;
}
