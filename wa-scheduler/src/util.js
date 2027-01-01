// Funzioni di utilità: date/fusi orari, numeri di telefono, log, attese.

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const randBetween = (min, max) => Math.round(min + Math.random() * (max - min));

/** Normalizza una stringa per i confronti (spazi, maiuscole). */
export const norm = (s) =>
  String(s ?? '')
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

/** Elenco destinatari da una cella: separati da ; oppure da a-capo. */
export function splitRecipients(cell) {
  return String(cell ?? '')
    .split(/[;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

// A suggested label must resolve as exactly one name in the scheduler.
export const shortNumericName = value => /^\d{1,5}$/.test(value);
export const safeContactName = name => !!name && !/[;\r\n]/.test(name) &&
  norm(name)!=='me stesso' && !/@(g\.us|s\.whatsapp\.net|lid)$/.test(name) &&
  (!looksLikePhone(name) || shortNumericName(name));

// ---------------------------------------------------------------- date

// The timezone formatter is reusable across all rows, including DST changes.
let offsetFormatter, offsetZone;
function tzOffsetMs(epochMs, timeZone) {
  if (!offsetFormatter || offsetZone !== timeZone) {
    offsetFormatter = new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    offsetZone = timeZone;
  }
  const p = Object.fromEntries(offsetFormatter.formatToParts(new Date(epochMs)).map((x) => [x.type, x.value]));
  const asUTC = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return asUTC - Math.floor(epochMs / 1000) * 1000;
}

/** Converte un'ora "da orologio" (come scritta nel foglio) in istante UTC, nel fuso indicato. */
export function wallClockToEpoch(y, mo, d, h, mi, s, timeZone) {
  const check = new Date(Date.UTC(y, mo - 1, d, h, mi, s));
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() !== mo - 1 ||
    check.getUTCDate() !== d ||
    check.getUTCHours() !== h ||
    check.getUTCMinutes() !== mi || check.getUTCSeconds() !== s
  ) {
    return null; // data inesistente (es. 31/02, ora 25)
  }
  const guess = check.getTime();
  let epoch = guess - tzOffsetMs(guess, timeZone);
  epoch = guess - tzOffsetMs(epoch, timeZone); // secondo passaggio per il cambio ora legale
  const wall = instant => instant + tzOffsetMs(instant, timeZone);
  if (wall(epoch) !== guess) return null;
  if (wall(epoch - 3600000) === guess || wall(epoch + 3600000) === guess) return null;
  return epoch;
}

/**
 * Interpreta il contenuto della cella "Data e ora".
 * Accetta: numero seriale di Google Fogli, "gg/mm/aaaa hh:mm", "aaaa-mm-gg hh:mm".
 * Restituisce millisecondi epoch oppure null.
 */
export function parseSheetDate(value, timeZone) {
  if (value === undefined || value === null || value === '') return null;

  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 1) return null;
    const days = Math.floor(value);
    const secs = Math.round((value - days) * 86400);
    const wall = new Date(Date.UTC(1899, 11, 30) + days * 86400000 + secs * 1000);
    return wallClockToEpoch(
      wall.getUTCFullYear(),
      wall.getUTCMonth() + 1,
      wall.getUTCDate(),
      wall.getUTCHours(),
      wall.getUTCMinutes(),
      wall.getUTCSeconds(),
      timeZone,
    );
  }

  const s = String(value).trim();
  let m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})[\sT,]+(\d{1,2})[:.](\d{2})(?::(\d{2}))?$/);
  if (m) {
    let y = +m[3];
    if (y < 100) y += 2000;
    return wallClockToEpoch(y, +m[2], +m[1], +m[4], +m[5], +(m[6] ?? 0), timeZone);
  }
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})[\sT]+(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (m) return wallClockToEpoch(+m[1], +m[2], +m[3], +m[4], +m[5], +(m[6] ?? 0), timeZone);
  return null;
}

/** gg/mm/aaaa hh:mm:ss nel fuso indicato. */
let localFormatter, localZone;
export function formatLocal(epochMs, timeZone) {
  if(!localFormatter || localZone!==timeZone){
    localFormatter=new Intl.DateTimeFormat('en-GB',{
      timeZone,hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',
      hour:'2-digit',minute:'2-digit',second:'2-digit'
    });
    localZone=timeZone;
  }
  const p=Object.fromEntries(localFormatter.formatToParts(new Date(epochMs)).map(x=>[x.type,x.value]));
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}:${p.second}`;
}

// ------------------------------------------------------------- telefoni

/** Sembra un numero di telefono (e non il nome di un gruppo)? */
export const looksLikePhone = (s) => /^\+?[\d][\d\s().-]*$/.test(String(s).trim());

/**
 * Normalizza un numero in sole cifre con prefisso internazionale.
 * "+39 333 123 4567" e "0039 333 1234567" restano tali; "333 1234567" riceve il prefisso di default.
 */
export function normalizePhone(raw, defaultCountryCode = '39') {
  const s = String(raw).trim();
  if (!looksLikePhone(s)) return null;
  let digits = s.replace(/\D/g, '');
  if (s.startsWith('+')) {
    // già internazionale
  } else if (digits.startsWith('00')) {
    digits = digits.slice(2);
  } else {
    // A bare 390… can be a national mobile or a fixed line stripped of '+'.
    if (String(defaultCountryCode) === '39' && /^390/.test(digits)) return null;
    // Sheets can strip the leading +. Only infer 39 for a full Italian mobile number.
    // A ten-digit local number starting with 39 still needs its country code.
    if (!(String(defaultCountryCode) === '39' && /^393[0-9]{9}$/.test(digits))) {
      digits = defaultCountryCode + digits;
    }
  }
  return /^[1-9]\d{7,14}$/.test(digits) ? digits : null;
}

export const wrongFile = ({id,action}) => /^ALLEGATO:/i.test(action || '') &&
  (!id.startsWith('file-') || action !== 'ALLEGATO:' + id);

export const haltedStatus = status => ['ANNULLATO','CANCELLATO','ELIMINATO','SOSPESO'].includes(String(status??'').trim().toUpperCase());

export function normalizePoll(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Sondaggio non valido');
  const name = typeof value.name === 'string' ? value.name.trim() : '';
  const values = Array.isArray(value.values) ? value.values.map(option => typeof option === 'string' ? option.trim() : '') : [];
  if (!name || name.length > 255) throw new Error('La domanda del sondaggio deve contenere da 1 a 255 caratteri');
  if (values.length !== 2 || values.some(option => !option || option.length > 100)) throw new Error('Il sondaggio richiede due opzioni, ciascuna da 1 a 100 caratteri');
  if (values[0].toLocaleLowerCase() === values[1].toLocaleLowerCase()) throw new Error('Le due opzioni del sondaggio devono essere diverse');
  return { name, values, selectableCount: 2 };
}

// ------------------------------------------------------------------ log

export function makeLogger(timeZone = 'Europe/Rome') {
  const line = (lvl, msg, extra) => {
    const ts = formatLocal(Date.now(), timeZone);
    const out = `[${ts}] ${lvl} ${msg}${extra ? ' ' + extra : ''}`;
    (lvl === 'ERR' ? console.error : console.log)(out);
  };
  return {
    info: (m, e) => line('INF', m, e),
    warn: (m, e) => line('WRN', m, e),
    error: (m, e) => line('ERR', m, e),
  };
}

export function readDecision(value) {
  const match=String(value??'').trim().match(/^(RICEVUTO|NON RICEVUTO) ([a-f0-9]{8})$/i);
  return match && {verb:match[1].toUpperCase(),code:match[2].toLowerCase()};
}
