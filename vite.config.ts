import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import type { Basemap } from './src/basemaps';
import { addedNote, insertEntry, makeId, toEntry } from './src/basemapCode';
import { validateBasemaps } from './src/validate';

/**
 * "Save to file": lets the app add a layer straight into src/basemaps.tsx.
 *
 * Only active while running `npm run dev` on your own computer (apply: 'serve').
 * The built site on GitHub Pages has no server, so it can't change its own code.
 * The new entry is checked with the same rules as `npm run check:basemaps`
 * before anything is written.
 */
function basemapWriter(): Plugin {
  const file = resolve(__dirname, 'src/basemaps.tsx');
  return {
    name: 'basemap-writer',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__basemaps/add', async (req, res) => {
        const reply = (status: number, body: unknown) => {
          res.statusCode = status;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(body));
        };
        if (req.method !== 'POST') return reply(405, { errors: ['Use POST.'] });
        // Only accept requests from the dev page itself.
        const origin = req.headers.origin || '';
        if (origin && !/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(origin)) {
          return reply(403, { errors: ['Saving is only allowed from the local dev page.'] });
        }
        try {
          let raw = '';
          for await (const chunk of req) {
            raw += chunk;
            if (raw.length > 20000) return reply(413, { errors: ['Request too large.'] });
          }
          const layer = JSON.parse(raw) as Basemap;

          // Current list, loaded through Vite so the .tsx file is understood.
          const mod = (await server.ssrLoadModule('/src/basemaps.tsx')) as { BASEMAPS: Basemap[]; DEFAULT_BASEMAP_ID: string };
          const id = makeId(layer.name || '', mod.BASEMAPS.map((b) => b.id));
          const entry = toEntry(layer, id);

          const errors = validateBasemaps([...mod.BASEMAPS, entry], mod.DEFAULT_BASEMAP_ID).filter((e) => e.includes(`(${id})`));
          if (errors.length) return reply(400, { errors: errors.map((e) => e.replace(/^Entry \d+ \([^)]*\): /, '')) });

          const src = await readFile(file, 'utf8');
          await writeFile(file, insertEntry(src, entry, addedNote(entry, 'from the app')), 'utf8');
          server.config.logger.info(`basemap-writer: added "${id}" to src/basemaps.tsx`);
          return reply(200, { id });
        } catch (e) {
          return reply(500, { errors: [(e as Error).message] });
        }
      });
    },
  };
}

/**
 * Tile fetcher for the probe, and for WMS/WMTS "Load layers": GET /__tile?url=<address>.
 *
 * Some tile servers (Bhuvan, for one) don't send CORS headers, so the page can show their tiles but
 * can't read them, and the probe can't tell a "no data" or empty tile from a real one. The dev server
 * isn't bound by CORS, so it fetches the tile and hands it back. Only active with `npm run dev`.
 *
 * Kept narrow on purpose: only the local dev page may call it, only public http(s) addresses are
 * fetched (never this computer or the local network), only images or XML (WMS/WMTS layer lists and
 * error replies) come back, at most 20 MB, within 15 seconds.
 */
const PRIVATE_HOST =
  /^(localhost|.*\.localhost|.*\.local|0\.0\.0\.0|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|169\.254\.\d+\.\d+|\[?::1?\]?|\[?f[cd][0-9a-f:]*\]?|\[?fe80:[0-9a-f:]*\]?)$/i;
const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

function publicUrl(raw: string): URL | null {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (PRIVATE_HOST.test(u.hostname)) return null;
    return u;
  } catch {
    return null;
  }
}

function tileFetcher(): Plugin {
  return {
    name: 'tile-fetcher',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__tile', async (req, res) => {
        const fail = (status: number, msg: string) => {
          res.statusCode = status;
          res.setHeader('Content-Type', 'text/plain');
          res.end(msg);
        };
        if (req.method !== 'GET') return fail(405, 'Use GET.');
        // Only the dev page itself: browsers mark requests from other sites as cross-site.
        const site = req.headers['sec-fetch-site'];
        const origin = req.headers.origin || '';
        if ((site && site !== 'same-origin') || (origin && !LOCAL_ORIGIN.test(origin))) return fail(403, 'Only the local dev page may use this.');

        let target = publicUrl(new URL(req.url || '', 'http://localhost').searchParams.get('url') || '');
        if (!target) return fail(400, 'Give a public http(s) tile address.');

        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 15000);
        try {
          let upstream: Response | null = null;
          // Follow up to 3 redirects by hand, checking each hop is still a public address.
          for (let hop = 0; hop <= 3; hop++) {
            upstream = await fetch(target, { redirect: 'manual', signal: ctrl.signal, headers: { 'User-Agent': 'LayerScout dev probe' } });
            const next = upstream.status >= 300 && upstream.status < 400 ? upstream.headers.get('location') : null;
            if (!next) break;
            target = publicUrl(new URL(next, target).href);
            if (!target) return fail(400, 'Redirected to an address that is not public.');
            upstream = null;
          }
          if (!upstream) return fail(502, 'Too many redirects.');
          const type = upstream.headers.get('content-type') || '';
          if (!/^image\/|xml/i.test(type)) return fail(502, `Unexpected reply type: ${type || 'none'}`);
          const body = Buffer.from(await upstream.arrayBuffer());
          if (body.length > 20 * 1024 * 1024) return fail(502, 'Reply too large.');
          res.statusCode = upstream.status;
          res.setHeader('Content-Type', type);
          res.setHeader('Cache-Control', 'private, max-age=300');
          res.end(body);
        } catch (e) {
          fail(504, ctrl.signal.aborted ? 'The tile server did not answer in time.' : (e as Error).message);
        } finally {
          clearTimeout(timer);
        }
      });
    },
  };
}

// base: './' makes the built site work from any sub-path,
// e.g. https://<user>.github.io/layerscout/
export default defineConfig({
  plugins: [react(), basemapWriter(), tileFetcher()],
  base: './',
});
