import { readFileSync, writeFileSync } from 'node:fs';

// The app owns its navigation and views. Share only the composer and settings.
const root = new URL('./public/', import.meta.url);
const read = (file) => readFileSync(new URL(file, root), 'utf8');
const panel = read('index.html');
const composer = panel.match(/<dialog id="composer">[\s\S]*?<\/dialog>/)?.[0];
const settings = panel.match(/<section class="bottom">[\s\S]*?<\/section>/)?.[0];
if (!composer || !settings) throw Error('Moduli condivisi di Ritmo incompleti');
const app = read('app/layout.html');
if (!app.includes('<!--composer-->') || !app.includes('<!--settings-->'))
  throw Error('Vista mobile incompleta');
writeFileSync(
  new URL('app/index.html', root),
  app.replace('<!--composer-->', () => composer).replace('<!--settings-->', () => settings),
);
