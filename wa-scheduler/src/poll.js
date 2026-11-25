export function normalizePoll(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Sondaggio non valido');
  const name = typeof value.name === 'string' ? value.name.trim() : '';
  const values = Array.isArray(value.values) ? value.values.map(option => typeof option === 'string' ? option.trim() : '') : [];
  if (!name || name.length > 255) throw new Error('La domanda del sondaggio deve contenere da 1 a 255 caratteri');
  if (values.length !== 2 || values.some(option => !option || option.length > 100)) throw new Error('Il sondaggio richiede due opzioni, ciascuna da 1 a 100 caratteri');
  if (values[0].toLocaleLowerCase() === values[1].toLocaleLowerCase()) throw new Error('Le due opzioni del sondaggio devono essere diverse');
  return { name, values, selectableCount: 2 };
}

export function parsePollCell(value) {
  if (value === undefined || value === null || String(value).trim() === '') return null;
  try { return normalizePoll(JSON.parse(String(value))); }
  catch { throw new Error('Dati del sondaggio non validi nella colonna H'); }
}
