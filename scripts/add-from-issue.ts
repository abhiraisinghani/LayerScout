/**
 * Adds a basemap suggested in a GitHub issue to src/basemaps.tsx.
 * Run by .github/workflows/add-basemap-from-issue.yml; not meant to be run by hand.
 *
 * Reads (environment):
 *   ISSUE_BODY     the issue text, with the layer in a ```ts code block
 *   ISSUE_AUTHOR   GitHub username of the person who opened the issue
 *   ISSUE_CREATED  when the issue was opened (ISO time)
 * Writes:
 *   src/basemaps.tsx      with the new entry (only if every check passes)
 *   issue-result.md       the comment to post on the issue
 *   $GITHUB_OUTPUT        id=… and name=… for the pull request
 *
 * The code block is never run: it is parsed line by line, and only known
 * fields with plain JSON values (strings, numbers, true/false) are accepted.
 */
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { BASEMAPS, DEFAULT_BASEMAP_ID, type Basemap } from '../src/basemaps';
import { addedNote, insertEntry, makeId, toCode, toEntry } from '../src/basemapCode';
import { validateBasemaps } from '../src/validate';

const FIELDS: Record<string, 'string' | 'number' | 'boolean' | 'bounds'> = {
  bounds: 'bounds',
  id: 'string',
  name: 'string',
  url: 'string',
  subdomains: 'string',
  minZoom: 'number',
  maxZoom: 'number',
  attribution: 'string',
  tms: 'boolean',
  type: 'string',
  wmsLayers: 'string',
  wmsFormat: 'string',
  wmsVersion: 'string',
  wmsCrs: 'string',
  wmsStyles: 'string',
  wmsTransparent: 'boolean',
  sourceUrl: 'string',
  addedBy: 'string',
  addedOn: 'string',
};

const body = process.env.ISSUE_BODY || '';
const author = (process.env.ISSUE_AUTHOR || '').trim();
const created = (process.env.ISSUE_CREATED || new Date().toISOString()).slice(0, 10);

function finish(ok: boolean, message: string, out?: { id: string; name: string }) {
  writeFileSync('issue-result.md', message);
  if (out && process.env.GITHUB_OUTPUT) {
    const clean = (s: string) => s.replace(/[\r\n]/g, ' ');
    appendFileSync(process.env.GITHUB_OUTPUT, `id=${clean(out.id)}\nname=${clean(out.name)}\n`);
  }
  console.log(message);
  process.exit(ok ? 0 : 1);
}

const HELP =
  'Please edit the issue so it contains one code block like this (the **Suggest** button in the app fills it in for you):\n\n' +
  '```ts\n  {\n    id: "my-layer",\n    name: "My layer",\n    url: "https://tiles.example.com/{z}/{x}/{y}.png",\n    minZoom: 0,\n    maxZoom: 19,\n    attribution: "&copy; Example",\n  },\n```\n\n' +
  'Editing the issue runs this check again.';

// 1. Find the code block
const block = /```(?:ts|typescript|js|javascript|json)?[ \t]*\r?\n([\s\S]*?)```/.exec(body);
if (!block) finish(false, `### ✗ No layer found\n\nI couldn't find a code block in this issue.\n\n${HELP}`);

// 2. Parse it line by line, without running it
const problems: string[] = [];
const layer: Record<string, unknown> = {};
for (const rawLine of block![1].split(/\r?\n/)) {
  const line = rawLine.trim();
  if (!line || line === '{' || line === '}' || line === '},' || line.startsWith('//')) continue;
  const m = /^([A-Za-z]+)\s*:\s*(.+?)\s*,?$/.exec(line);
  if (!m) {
    problems.push(`Couldn't read the line \`${line.slice(0, 80)}\`.`);
    continue;
  }
  const [, key, raw] = m;
  const type = FIELDS[key];
  if (!type) {
    problems.push(`Unknown field \`${key}\`. Allowed: ${Object.keys(FIELDS).join(', ')}.`);
    continue;
  }
  if (key in layer) {
    problems.push(`\`${key}\` appears twice.`);
    continue;
  }
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    problems.push(`\`${key}\`: write the value in double quotes or as a plain number, e.g. \`${key}: ${type === 'number' ? '19' : type === 'boolean' ? 'true' : '"text"'}\`.`);
    continue;
  }
  if (type === 'bounds') {
    if (!Array.isArray(value) || value.length !== 4 || !value.every((n) => typeof n === 'number')) {
      problems.push('`bounds` must be four numbers, e.g. `bounds: [68, 6, 98, 37]`.');
      continue;
    }
  } else if (typeof value !== type) {
    problems.push(`\`${key}\` must be a ${type}.`);
    continue;
  }
  layer[key] = value;
}
if (problems.length) finish(false, `### ✗ The layer couldn't be read\n\n${problems.map((p) => `- ${p}`).join('\n')}\n\n${HELP}`);

// 3. Fill in who and when automatically
const given = layer as unknown as Basemap;
const draft: Basemap = {
  ...given,
  addedBy: given.addedBy?.trim() || author || undefined,
  addedOn: given.addedOn || created,
} as Basemap;
const id = makeId(given.id || given.name || '', BASEMAPS.map((b) => b.id));
const entry = toEntry(draft, id);

// 4. Same checks as `npm run check:basemaps`
const errors = validateBasemaps([...BASEMAPS, entry], DEFAULT_BASEMAP_ID)
  .filter((e) => e.includes(`(${id})`))
  .map((e) => e.replace(/^Entry \d+ \([^)]*\): /, ''));
if (errors.length) finish(false, `### ✗ The layer has problems\n\n${errors.map((e) => `- ${e}`).join('\n')}\n\n${HELP}`);

// 5. Write it into src/basemaps.tsx
const file = 'src/basemaps.tsx';
writeFileSync(file, insertEntry(readFileSync(file, 'utf8'), entry, addedNote(entry, `via issue by @${author || 'unknown'}`)));

finish(
  true,
  `### ✓ Layer checked\n\n**${entry.name}** passed every check and has been added to \`src/basemaps.tsx\` in a pull request, ` +
    `waiting for a maintainer to review and merge it.\n\n\`\`\`ts\n${toCode(entry, id)}\n\`\`\``,
  { id, name: entry.name },
);
