// The installed app is versioned independently. Never generate it from the admin panel.
import { readFileSync, statSync } from 'node:fs';
const app = new URL('./public/app/', import.meta.url);
const read = file => readFileSync(new URL(file, app), 'utf8');
const html = read('index.html');
const manifest = JSON.parse(read('manifest.webmanifest'));
if (!html.includes('id="write"') || !html.includes('id="agenda"') ||
    !html.includes('src="./app.js"') || html.includes('src="/ritmo.js"') ||
    [manifest.id, manifest.scope, manifest.start_url].some(path => path !== '/app/')) {
  throw Error('Pagina mobile di Ritmo o percorso di installazione non valido');
}
const assets = [
  'sw.js', 'api.js', 'model.js', 'scheduler-utils.js', 'fonts/ofl.txt',
  ...manifest.icons.map(icon => icon.src),
  ...Array.from(html.matchAll(/(?:src|href)="(\.\/[^"]+)"/g), match => match[1]),
  ...Array.from(read('app.css').matchAll(/url\("(\.\/[^"]+)"\)/g), match => match[1])
];
for (const name of new Set(assets)) {
  const stat = statSync(new URL(name, app));
  if (!stat.isFile() || !stat.size) throw Error('Risorsa mobile mancante: ' + name);
}
