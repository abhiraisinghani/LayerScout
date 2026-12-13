/**
 * Tile addresses for both kinds of layer:
 *  - XYZ: fill {z}/{x}/{y} into the URL template,
 *  - WMS: build a GetMap request for the area one 256 × 256 tile covers.
 * Used by the app (probe, preview) and by scripts/check-basemaps.ts (--online).
 */
import type { Basemap } from './basemaps';

export const WMS_FORMATS = ['image/png', 'image/jpeg', 'image/png8', 'image/webp'] as const;
export const WMS_VERSIONS = ['1.1.1', '1.3.0'] as const;
export const WMS_CRS = ['EPSG:3857', 'EPSG:4326'] as const;

const R = 6378137; // Web Mercator sphere radius, metres
const HALF = Math.PI * R;

/** Bounds of tile z/x/y in Web Mercator metres: [minX, minY, maxX, maxY]. */
export function tileMercator(z: number, x: number, y: number): [number, number, number, number] {
  const size = (2 * HALF) / 2 ** z;
  const minX = -HALF + x * size;
  const maxY = HALF - y * size;
  return [minX, maxY - size, minX + size, maxY];
}

/** Bounds of tile z/x/y in degrees: [west, south, east, north]. */
export function tileDegrees(z: number, x: number, y: number): [number, number, number, number] {
  const n = 2 ** z;
  const lng = (i: number) => (i / n) * 360 - 180;
  const lat = (j: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * j) / n))) * 180) / Math.PI;
  return [lng(x), lat(y + 1), lng(x + 1), lat(y)];
}

/** Adds query parameters to a URL that may already end in "?" or carry its own parameters. */
export function withParams(base: string, params: Record<string, string>): string {
  const q = new URLSearchParams(params).toString();
  if (base.endsWith('?') || base.endsWith('&')) return base + q;
  return base + (base.includes('?') ? '&' : '?') + q;
}

/** The GetMap parameters of a WMS layer, all but BBOX. */
function wmsParams(b: Basemap): Record<string, string> {
  const version = b.wmsVersion || '1.1.1';
  return {
    SERVICE: 'WMS',
    REQUEST: 'GetMap',
    VERSION: version,
    LAYERS: b.wmsLayers || '',
    STYLES: b.wmsStyles || '',
    FORMAT: b.wmsFormat || 'image/png',
    TRANSPARENT: b.wmsTransparent === false ? 'FALSE' : 'TRUE',
    [version === '1.3.0' ? 'CRS' : 'SRS']: b.wmsCrs || 'EPSG:3857',
    WIDTH: '256',
    HEIGHT: '256',
  };
}

/** A WMS GetMap request for one tile. */
export function wmsTileUrl(b: Basemap, z: number, x: number, y: number): string {
  const version = b.wmsVersion || '1.1.1';
  const crs = b.wmsCrs || 'EPSG:3857';
  let bbox: number[];
  if (crs === 'EPSG:4326') {
    const [w, s, e, n] = tileDegrees(z, x, y);
    bbox = version === '1.3.0' ? [s, w, n, e] : [w, s, e, n]; // WMS 1.3.0 uses lat,lng axis order for EPSG:4326
  } else bbox = tileMercator(z, x, y);
  return withParams(b.url, { ...wmsParams(b), BBOX: bbox.map((v) => +v.toFixed(8)).join(',') });
}

/**
 * A tile link to paste into GIS apps and web maps.
 *  - XYZ: the URL template, with {s} filled in with the first subdomain (most apps don't support {s}).
 *  - WMS: a GetMap request; in EPSG:3857 its BBOX is the {bbox-epsg-3857} placeholder (QGIS, MapLibre, Mapbox).
 */
export function tileLink(b: Basemap): string {
  if (b.type === 'wms') {
    const u = withParams(b.url, wmsParams(b));
    return (b.wmsCrs || 'EPSG:3857') === 'EPSG:3857' ? `${u}&BBOX={bbox-epsg-3857}` : u;
  }
  let u = b.url.replace(/\{s\}/g, (b.subdomains || 'a')[0]).replace(/\{r\}/g, '');
  if (b.tms) u = u.replace(/\{y\}/g, '{-y}');
  return u;
}

/** The image address of tile z/x/y for any layer. */
export function tileUrl(b: Basemap, z: number, x: number, y: number): string {
  if (b.type === 'wms') return wmsTileUrl(b, z, x, y);
  const n = 2 ** z;
  const subs = b.subdomains || 'a';
  const s = subs[Math.abs(x + y) % subs.length];
  return b.url
    .replace(/\{s\}/g, s)
    .replace(/\{z\}/g, String(z))
    .replace(/\{zz\}/g, String(z).padStart(2, '0'))
    .replace(/\{x\}/g, String(x))
    .replace(/\{-y\}/g, String(n - 1 - y))
    .replace(/\{y\}/g, String(b.tms ? n - 1 - y : y))
    .replace(/\{r\}/g, '');
}

/** A GetCapabilities request, used to list a WMS server's layers. */
export function capabilitiesUrl(base: string, version = '1.3.0'): string {
  const clean = base.replace(/([?&])(service|request|version)=[^&]*/gi, '$1').replace(/[?&]+$/, '');
  return withParams(clean, { SERVICE: 'WMS', REQUEST: 'GetCapabilities', VERSION: version });
}

/** Fractional slippy-map tile position of a point. */
export function tilePoint(lat: number, lng: number, z: number): { x: number; y: number } {
  const n = 2 ** z;
  const r = (Math.max(-85.05, Math.min(85.05, lat)) * Math.PI) / 180;
  return { x: ((lng + 180) / 360) * n, y: ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n };
}

/**
 * How to draw a layer's preview: four tiles (x0..x0+1, y0..y0+1) at zoom z,
 * shifted (left/top, in % of the card) so the chosen centre sits in the middle.
 * The tile block is 125% of the card's width; the card is 4:3.
 */
export function previewFrame(
  layer: Basemap,
  region: { lat: number; lng: number; z: number },
): { z: number; x0: number; y0: number; left: string; top: string; own: boolean } | null {
  let { lat, lng, z } = region;
  let own = false;
  const b = layer.bounds;
  if (b && !(lng >= b[0] && lng <= b[2] && lat >= b[1] && lat <= b[3])) {
    // Centre on the layer's own area, at a zoom where it spans about one and a half tiles.
    lng = (b[0] + b[2]) / 2;
    lat = (b[1] + b[3]) / 2;
    const span = Math.max(b[2] - b[0], (b[3] - b[1]) * 1.3, 0.0001);
    z = Math.floor(Math.log2((1.5 * 360) / span));
    own = true;
  }
  z = Math.max(layer.minZoom, Math.min(layer.maxZoom, 14, Math.max(0, z)));
  const n = 2 ** z;
  const p = tilePoint(lat, lng, z);
  const x0 = Math.round(p.x) - 1;
  const y0 = Math.max(0, Math.min(n - 2, Math.round(p.y) - 1));
  if (n < 2) return null;
  const fx = (p.x - x0) / 2;
  const fy = (p.y - y0) / 2;
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  const left = clamp(50 - fx * 125, -25, 0);
  const top = clamp(50 - (fy * 125) / 0.75, -(125 / 0.75 - 100), 0);
  return { z, x0, y0, left: `${left.toFixed(1)}%`, top: `${top.toFixed(1)}%`, own };
}
