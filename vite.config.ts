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

// base: './' makes the built site work from any sub-path,
// e.g. https://<user>.github.io/layerscout/
export default defineConfig({
  plugins: [react(), basemapWriter()],
  base: './',
});
