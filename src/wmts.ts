/**
 * WMTS support: reads a WMTS GetCapabilities document and turns each layer that uses
 * the Web Mercator tile grid (the one Leaflet and every XYZ basemap use) into an XYZ
 * URL template, e.g. ".../tile/1.0.0/layer/default/GoogleMapsCompatible/{z}/{y}/{x}.png".
 *
 * The app then treats it as an ordinary XYZ layer, so the probe, compare, preview and
 * the duplicate check all work unchanged. Grids in other projections (e.g. EPSG:4326)
 * don't line up with the map, so they're listed with the reason and can't be picked.
 */
import { withParams } from './tiles';

export type WmtsOption = {
  /** Unique key for the list. */
  key: string;
  layer: string;
  title: string;
  matrixSet: string;
  /** XYZ template, or '' when this layer can't be shown (see why). */
  template: string;
  minZoom: number;
  maxZoom: number;
  bounds?: [number, number, number, number];
  /** Why the layer can't be used, when template is ''. */
  why?: string;
};

/** Scale denominator of Web Mercator zoom 0 for 256-pixel tiles (OGC "GoogleMapsCompatible"). */
const Z0_SCALE = 559082264.0287178;
const HALF_WORLD = 20037508.342789244;

/** GetCapabilities address for a WMTS service; a full capabilities address is kept as it is. */
export function wmtsCapabilitiesUrl(base: string): string {
  if (/wmtscapabilities\.xml|[?&]request=getcapabilities/i.test(base)) return base;
  const clean = base.replace(/([?&])(service|request|version)=[^&]*/gi, '$1').replace(/[?&]+$/, '');
  return withParams(clean, { SERVICE: 'WMTS', REQUEST: 'GetCapabilities', VERSION: '1.0.0' });
}

// Small DOM helpers that only use childNodes, so they work with any XML parser.
const kids = (el: Element | Document, name?: string): Element[] =>
  Array.from(el.childNodes).filter((n): n is Element => n.nodeType === 1 && (!name || (n as Element).localName === name));
const kid = (el: Element | Document, name: string) => kids(el, name)[0];
const text = (el: Element | undefined, name: string) => (el ? kid(el, name)?.textContent?.trim() || '' : '');

type Matrix = { id: string; zoom: number };
type MatrixSet = { id: string; matrices: Matrix[]; problem: string };

/** Checks a TileMatrixSet against the Web Mercator grid and works out each matrix's zoom. */
function readMatrixSet(set: Element): MatrixSet {
  const id = text(set, 'Identifier');
  const crs = text(set, 'SupportedCRS');
  const out: MatrixSet = { id, matrices: [], problem: '' };
  if (!/(3857|900913|102100|102113|3785|googlemapscompatible)\b/i.test(crs + ' ' + id)) {
    out.problem = `uses ${crs || 'another projection'}, not Web Mercator`;
    return out;
  }
  for (const m of kids(set, 'TileMatrix')) {
    const scale = Number(text(m, 'ScaleDenominator'));
    const size = Number(text(m, 'TileWidth') || 256);
    const corner = text(m, 'TopLeftCorner').split(/\s+/).map(Number);
    const zoom = Math.log2(Z0_SCALE / scale);
    if (!Number.isFinite(zoom) || Math.abs(zoom - Math.round(zoom)) > 0.02) {
      out.problem = 'its zoom levels don’t match the standard web map scales';
      return out;
    }
    if (size !== 256) {
      out.problem = `uses ${size}-pixel tiles instead of 256`;
      return out;
    }
    if (corner.length === 2 && !corner.every((c) => Math.abs(Math.abs(c) - HALF_WORLD) < 10)) {
      out.problem = 'its grid doesn’t start at the corner of the world map';
      return out;
    }
    out.matrices.push({ id: text(m, 'Identifier'), zoom: Math.round(zoom) });
  }
  if (!out.matrices.length) out.problem = 'it lists no zoom levels';
  return out;
}

/**
 * The zoom part of the template: the matrix ids must be the zoom number, plain ({z}: "5") or as two
 * digits ({zz}: "05"), optionally after a fixed prefix ("EPSG:3857:5", "L05"), and cover one unbroken
 * range of zooms.
 */
function zoomPattern(ms: MatrixSet): { pattern: string; min: number; max: number } | null {
  const sorted = [...ms.matrices].sort((a, b) => a.zoom - b.zoom);
  const first = sorted[0];
  const forms: [string, (z: number) => string][] = [
    ['{z}', (z) => String(z)],
    ['{zz}', (z) => String(z).padStart(2, '0')],
  ];
  for (const [token, fmt] of forms) {
    if (!first.id.endsWith(fmt(first.zoom))) continue;
    const prefix = first.id.slice(0, first.id.length - fmt(first.zoom).length);
    if (sorted.every((m, i) => m.zoom === first.zoom + i && m.id === prefix + fmt(m.zoom)))
      return { pattern: prefix + token, min: first.zoom, max: sorted[sorted.length - 1].zoom };
  }
  return null;
}

/** Prefers PNG, then JPEG, then whatever is listed first. */
function pickFormat(formats: string[]): string {
  return formats.find((f) => /png/i.test(f)) || formats.find((f) => /jpe?g/i.test(f)) || formats[0] || 'image/png';
}

/** Reads every layer × Web Mercator matrix set in a WMTS GetCapabilities document. */
export function parseWmtsCapabilities(xml: string, capsUrl: string, parser: { parseFromString(s: string, t: string): Document } = new DOMParser()): WmtsOption[] {
  const doc = parser.parseFromString(xml, 'text/xml');
  const root = doc.documentElement;
  if (!root || root.localName !== 'Capabilities' || doc.getElementsByTagName('parsererror').length)
    throw new Error('The server did not return a WMTS capabilities document. Check the address, or try the WMS option.');
  const contents = kid(root, 'Contents');
  if (!contents) return [];

  const sets = new Map(kids(contents, 'TileMatrixSet').map((s) => [text(s, 'Identifier'), readMatrixSet(s)]));

  // KVP GetTile address from OperationsMetadata, else the capabilities address without its query.
  let kvpBase = '';
  const ops = kid(root, 'OperationsMetadata');
  for (const op of ops ? kids(ops, 'Operation') : []) {
    if (op.getAttribute('name') !== 'GetTile') continue;
    for (const get of Array.from(op.getElementsByTagNameNS('*', 'Get'))) {
      const href = get.getAttributeNS('http://www.w3.org/1999/xlink', 'href') || get.getAttribute('xlink:href') || '';
      const enc = Array.from(get.getElementsByTagNameNS('*', 'Value')).map((v) => v.textContent?.trim().toLowerCase());
      if (href && (!enc.length || enc.includes('kvp'))) kvpBase = href;
    }
  }
  const capsBase = capsUrl.split('?')[0].replace(/\/1\.0\.0\/WMTSCapabilities\.xml$/i, '');
  if (!kvpBase && !/wmtscapabilities\.xml/i.test(capsUrl)) kvpBase = capsBase;
  // Resolve a relative address without letting URL() escape the {placeholders}.
  const absolute = (u: string) =>
    /^https?:\/\//i.test(u) ? u : new URL(u.replace(/\{/g, '__LB__').replace(/\}/g, '__RB__'), capsUrl).href.replace(/__LB__/g, '{').replace(/__RB__/g, '}');

  const out: WmtsOption[] = [];
  for (const layer of kids(contents, 'Layer')) {
    const id = text(layer, 'Identifier');
    const title = text(layer, 'Title') || id;
    const styles = kids(layer, 'Style');
    const style = text(styles.find((s) => s.getAttribute('isDefault') === 'true') || styles[0], 'Identifier') || 'default';
    const formats = kids(layer, 'Format').map((f) => f.textContent?.trim() || '').filter(Boolean);
    const box = kid(layer, 'WGS84BoundingBox');
    let bounds: WmtsOption['bounds'];
    if (box) {
      const lo = text(box, 'LowerCorner').split(/\s+/).map(Number);
      const hi = text(box, 'UpperCorner').split(/\s+/).map(Number);
      const v = [lo[0], lo[1], hi[0], hi[1]];
      if (v.every(Number.isFinite) && !(v[0] <= -179.9 && v[2] >= 179.9 && v[1] <= -84 && v[3] >= 84)) bounds = v as WmtsOption['bounds'];
    }
    // Defaults for extra dimensions such as {Time}.
    const dims = new Map(
      kids(layer, 'Dimension').map((d) => [text(d, 'Identifier').toLowerCase(), text(d, 'Default') || text(d, 'Value')] as const),
    );
    const resources = kids(layer, 'ResourceURL').filter((r) => (r.getAttribute('resourceType') || 'tile') === 'tile');
    const resource = resources.find((r) => /png/i.test(r.getAttribute('format') || '')) || resources[0];

    for (const link of kids(layer, 'TileMatrixSetLink')) {
      const setId = text(link, 'TileMatrixSet');
      const ms = sets.get(setId);
      const base = { key: `${id}|${setId}`, layer: id, title, matrixSet: setId, minZoom: 0, maxZoom: 0, bounds };
      if (!ms) {
        out.push({ ...base, template: '', why: `matrix set “${setId}” is not described` });
        continue;
      }
      if (ms.problem) {
        out.push({ ...base, template: '', why: ms.problem });
        continue;
      }
      const z = zoomPattern(ms);
      if (!z) {
        const sample = ms.matrices.slice(0, 2).map((m) => `“${m.id}”`).join(', ');
        out.push({ ...base, template: '', why: `its zoom levels are named ${sample}…, which a tile address can’t produce` });
        continue;
      }
      let template = '';
      if (resource) {
        // RESTful: fill in the fixed parts, map the tile parts to {z}/{y}/{x}.
        let missing = false;
        template = (resource.getAttribute('template') || '').replace(/\{([^}]+)\}/g, (all, name: string) => {
          const n = name.toLowerCase();
          if (n === 'tilematrixset') return encodeURIComponent(setId);
          if (n === 'tilematrix') return z.pattern;
          if (n === 'tilerow') return '{y}';
          if (n === 'tilecol') return '{x}';
          if (n === 'style') return encodeURIComponent(style);
          if (dims.get(n)) return encodeURIComponent(dims.get(n)!);
          missing = true;
          return all;
        });
        template = missing ? '' : absolute(template);
      }
      if (!template && kvpBase) {
        const kvp = withParams(absolute(kvpBase).replace(/[?&]+$/, ''), {
          SERVICE: 'WMTS',
          REQUEST: 'GetTile',
          VERSION: '1.0.0',
          LAYER: id,
          STYLE: style,
          TILEMATRIXSET: setId,
          FORMAT: pickFormat(formats),
        });
        const token = z.pattern.endsWith('{zz}') ? '{zz}' : '{z}';
        template = `${kvp}&TILEMATRIX=${encodeURIComponent(z.pattern.slice(0, -token.length))}${token}&TILEROW={y}&TILECOL={x}`;
      }
      if (!template) out.push({ ...base, template: '', why: 'the server gives no tile address for it' });
      else out.push({ ...base, template, minZoom: z.min, maxZoom: z.max });
    }
  }
  // Usable ones first, then by title.
  return out.sort((a, b) => Number(!a.template) - Number(!b.template) || a.title.localeCompare(b.title));
}
