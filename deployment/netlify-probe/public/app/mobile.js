'use strict';
const links = [...document.querySelectorAll('.dock a')];
const views = [...document.querySelectorAll('.view')];
const element = (tag, text, cls = '') => {
  const node = document.createElement(tag);
  node.className = cls;
  node.textContent = text;
  return node;
};
const italianDate = new Intl.DateTimeFormat('it-IT', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  timeZone: 'Europe/Rome',
});
function localDate(value) {
  const raw = formatDate(value);
  const iso = String(raw).match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d\d:\d\d)/);
  return iso ? iso[3] + '/' + iso[2] + '/' + iso[1] + ' · ' + iso[4] : String(raw || 'Data da verificare');
}
function sortDate(value) {
  if (typeof value === 'number') return Date.UTC(1899, 11, 30) + Math.round(value * 86400000);
  const iso = String(value).replace(
    /^(\d{1,2})\/(\d{1,2})\/(\d{4})/,
    (_, d, m, y) => y + '-' + m.padStart(2, '0') + '-' + d.padStart(2, '0'),
  );
  return Date.parse(iso.replace(' ', 'T') + 'Z') || 0;
}
function renderAgenda(data) {
  $('today').textContent = italianDate.format(Date.now());
  $('upcoming').replaceChildren();
  $('history').replaceChildren();
  const g = data.economy;
  const needsAttention =
    data.sheetError ||
    g?.stop ||
    g?.isolated?.length ||
    g?.failures ||
    data.health?.status === 'error' ||
    data.pairing?.status === 'failed';
  $('attention').hidden = !needsAttention;
  if (data.sheetError) {
    $('history').textContent = $('upcoming').textContent = 'Foglio non disponibile. Riprova tra poco.';
    return;
  }
  const done = [];
  const rows = data.rows.map((v, i) => ({ v, row: i + 2 })).filter(({ v }) => v[0] || v[1] || v[2]);
  rows.sort((a, b) => sortDate(a.v[0]) - sortDate(b.v[0]));
  for (const { v, row } of rows) {
    const status =
      String(v[3] || '')
        .trim()
        .toUpperCase() || 'IN PROGRAMMA';
    const pending = ['IN PROGRAMMA', 'IN INVIO', 'DA INVIARE'].includes(status);
    const isolated = g?.isolated?.includes(row);
    const card = element('article', '', 'entry');
    const top = element('div', '', 'entry-top');
    const badge = element(
      'span',
      isolated ? 'DA CONTROLLARE' : status,
      'badge ' +
        (isolated || /VERIFICARE|ERRORE|BLOCCATO/.test(status) ? 'error' : status === 'INVIATO' ? 'ok' : ''),
    );
    top.append(element('time', localDate(v[0])), badge);
    card.append(
      top,
      element('strong', v[1] || 'Destinatario mancante'),
      element('p', (v[7] ? 'Sondaggio · ' : '') + (v[2] || 'Allegato')),
    );
    if (v[4] && status !== 'IN INVIO') {
      const detail = element('details', '');
      detail.append(element('summary', 'Esito · riga ' + row), element('p', v[4]));
      card.append(detail);
    }
    if (pending) $('upcoming').append(card);
    else done.push(card);
  }
  $('empty').hidden = Boolean($('upcoming').childElementCount);
  if (done.length) $('history').append(...done.reverse());
  else $('history').textContent = 'Nessun invio concluso.';
}
let directoryVersion = 0;
async function showDirectory() {
  const version = ++directoryVersion;
  const box = $('directory');
  box.textContent = 'Caricamento…';
  try {
    const { catalog } = await api({ action: 'catalog' });
    if (version !== directoryVersion) return;
    box.textContent = catalog.length ? '' : 'Nessuna lista disponibile.';
    for (const entry of catalog) {
      const button = element('button', entry.name + ' · ' + entry.count + ' →');
      button.onclick = async () => {
        if (!state || $('compose').disabled || $('save').disabled) return;
        await $('compose').onclick();
        const match = catalogForComposer(entry);
        if (!match) {
          $('composer').close();
          alertMessage('Lista cambiata. Controlla i destinatari.');
          showDirectory();
          return;
        }
        listPicker.value = entry.name;
        listPicker.onchange();
      };
      box.append(button);
    }
  } catch (e) {
    box.textContent = e.message;
  }
}
function catalogForComposer(entry) {
  return catalog.some((item) => item.name === entry.name && item.revision === entry.revision);
}
function navigate() {
  const current = links.find((link) => link.hash === location.hash) || links[0];
  for (const link of links) {
    if (link === current) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  for (const view of views) view.hidden = '#' + view.id !== current.hash;
  document.title = 'Ritmo · ' + current.textContent.trim();
  if (current.hash === '#destinatari') showDirectory();
  window.scrollTo(0, 0);
}
$('list-actions').append(listButton, migrateButton, listLink);
addEventListener('hashchange', navigate);
addEventListener('ritmo-state', () => {
  renderAgenda(state);
  if (location.hash === '#destinatari') showDirectory();
});
navigate();
if (state) renderAgenda(state);
