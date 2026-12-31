import { normalizePoll } from './util.js';
export { normalizePoll };

const conflict='Colonna H occupata. Controlla intestazione e dati del sondaggio prima di procedere.';
export function parsePollCell(value) {
  if (value===conflict) throw new Error(conflict);
  if (value === undefined || value === null || String(value).trim() === '') return null;
  try { return normalizePoll(JSON.parse(String(value))); }
  catch { throw new Error('Dati del sondaggio non validi nella colonna H'); }
}

// Existing sheets may explicitly dedicate H to plain notes. Never downgrade a
// poll ID, structured data or an unknown column to a text message.
export function pollValue(header, value, id) {
  const title=String(header??'').trim().toLowerCase();
  const raw=String(value??'').trim();
  if (!raw) return '';
  if (!title || title==='sondaggio json') return value;
  if (['note','appunti'].includes(title) && !String(id??'').trim().startsWith('poll-') &&
      typeof value==='string' && !/[{}[\]"]/.test(raw)) return '';
  return conflict; // never forward a private note to a client
}
