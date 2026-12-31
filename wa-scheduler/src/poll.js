import { normalizePoll } from './util.js';
export { normalizePoll };

export function parsePollCell(value) {
  if (value === undefined || value === null || String(value).trim() === '') return null;
  try { return normalizePoll(JSON.parse(String(value))); }
  catch { throw new Error('Dati del sondaggio non validi nella colonna H'); }
}
