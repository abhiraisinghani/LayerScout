/**
 * Checks src/basemaps.tsx for mistakes.
 *
 *   npm run check:basemaps            rules only (fast, no network; runs on GitHub)
 *   npm run check:basemaps -- --online  also requests one tile per layer
 *
 * Exits with code 1 if anything is wrong, so GitHub marks the push or pull request as failed.
 */
import { BASEMAPS, DEFAULT_BASEMAP_ID, type Basemap } from '../src/basemaps';
import { validateBasemaps } from '../src/validate';
import { tileUrl } from '../src/tiles';

const online = process.argv.includes('--online');

function firstTileUrl(b: Basemap): string {
  // XYZ: tile 0/0 at minZoom always exists. WMS: a tile over central India at zoom 5.
  return b.type === 'wms' ? tileUrl(b, Math.max(b.minZoom, 5), 22, 13) : tileUrl(b, b.minZoom, 0, 0);
}

async function checkOnline(list: Basemap[]): Promise<string[]> {
  const errors: string[] = [];
  for (const b of list) {
    const url = firstTileUrl(b);
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'LayerScout basemap list check (https://github.com/)' },
        signal: AbortSignal.timeout(15000),
      });
      const type = res.headers.get('content-type') || '';
      if (!res.ok) errors.push(`${b.id}: tile request returned HTTP ${res.status} (${url})`);
      else if (type.includes('xml')) errors.push(`${b.id}: the WMS server returned an error message instead of an image (${url})`);
      else if (!type.startsWith('image/')) errors.push(`${b.id}: tile is "${type}", not an image (${url})`);
      else console.log(`  ok  ${b.id}`);
    } catch (e) {
      errors.push(`${b.id}: tile request failed: ${(e as Error).message} (${url})`);
    }
    await new Promise((r) => setTimeout(r, 300)); // be gentle with volunteer servers
  }
  return errors;
}

async function main() {
  console.log(`Checking ${BASEMAPS.length} basemaps in src/basemaps.tsx…`);
  const errors = validateBasemaps(BASEMAPS, DEFAULT_BASEMAP_ID);
  if (online) {
    console.log('Requesting one tile per layer…');
    errors.push(...(await checkOnline(BASEMAPS)));
  }
  if (errors.length) {
    console.error(`\n✗ ${errors.length} problem${errors.length > 1 ? 's' : ''} found:\n`);
    for (const e of errors) console.error(`  - ${e}`);
    console.error('\nFix these in src/basemaps.tsx and push again.');
    process.exit(1);
  }
  console.log(`✓ All ${BASEMAPS.length} basemaps look good.`);
}

main();
