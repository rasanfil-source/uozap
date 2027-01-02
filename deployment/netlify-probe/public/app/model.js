import { haltedStatus, wrongFile, normalizePoll, formatLocal, looksLikePhone, norm, normalizePhone, parseSheetDate, splitRecipients } from './scheduler-utils.js';

export const zone = 'Europe/Rome';
const minute = 60000;
const dayMs = 86400000;
export function local(instant) {
  const part = formatLocal(instant, zone);
  return { day: part.slice(6,10) + '-' + part.slice(3,5) + '-' + part.slice(0,2), time: part.slice(11,16) };
}

export function shiftDay(day, n) {
  return new Date(Date.parse(day+'T12:00Z') + n * dayMs).toISOString().slice(0,10);
}

const month = new Intl.DateTimeFormat('it-IT',{month:'short',day:'numeric',timeZone:'UTC'});
const weekday = new Intl.DateTimeFormat('it-IT',{weekday:'long',timeZone:'UTC'});
export function dayName(day, today, short=false) {
  if (!day) return 'Scegli data';
  const date = new Date(day+'T12:00Z');
  const label = month.format(date) + (day.slice(0,4)!==today.slice(0,4) ? ' '+day.slice(0,4) : '');
  if (day === today) return 'Oggi, '+label;
  if (day === shiftDay(today,1)) return 'Domani, '+label;
  if (day === shiftDay(today,-1)) return 'Ieri, '+label;
  if (short) return label;
  const name = weekday.format(date);
  return name[0].toUpperCase()+name.slice(1)+' '+label;
}

export function presets(now) {
  const {day} = local(now);
  const tomorrow = shiftDay(day,1);
  const soon = local(now+60*minute);
  const options = [{label:'Tra 1 ora', ...soon}];
  const evening = parseSheetDate(day+' 20:00',zone);
  if(evening >= now+5*minute && soon.time !== '20:00') {
    options.push({label:'Stasera 20:00',day,time:'20:00'});
  }
  options.push({label:'Domani 9:00',day:tomorrow,time:'09:00'});
  if(options.length<3) options.push({label:'Domani 18:00',day:tomorrow,time:'18:00'});
  return options.filter(o=>parseSheetDate(o.day+' '+o.time,zone)!==null);
}

export function recipients(value) {
  const seen = new Set();
  return splitRecipients(value).filter(label => {
    const key = looksLikePhone(label)?normalizePhone(label)||norm(label):norm(label);
    if(seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function validate(payload, now=Date.now()) {
  const names = recipients(payload.to);
  if(!names.length) return ['to','Aggiungi un destinatario.'];
  if(payload.to.length>1000) return ['to','Riduci il numero di destinatari. Il limite complessivo è di 1000 caratteri.'];
  const bad = names.find(v=>looksLikePhone(v) && !/^\d{1,5}$/.test(v) && !normalizePhone(v));
  if(bad) return ['to','Controlla il numero «'+bad+'» e il prefisso internazionale.'];
  if(!payload.text.trim() && !payload.attachment) return ['message','Scrivi il messaggio prima di programmarlo.'];
  if(payload.text.length>4000) return ['message','Il messaggio supera il limite di 4000 caratteri.'];
  if(!/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(payload.date)) return ['day','Scegli data e ora.'];
  const at = parseSheetDate(payload.date,zone);
  if(at===null) return ['time','L’ora scelta è inesistente o ambigua in Italia. Controlla il cambio dell’ora e scegli un altro orario.'];
  if(at<=now) return ['time','Scegli un orario futuro, secondo l’ora italiana.'];
  if(JSON.stringify({...payload,attachment:undefined}).length>16000) return ['message','Il messaggio contiene troppi caratteri speciali. Accorcialo.'];
  return null;
}

const dates = new Map();
function readTime(value) {
  if(dates.has(value)) return dates.get(value);
  let result = null;
  try {
    const at = parseSheetDate(value,zone);
    if(Number.isFinite(at)) result={at,...local(at)};
  } catch { /* Una cella illeggibile non deve nascondere le altre righe. */ }
  if(dates.size>3000) dates.clear();
  dates.set(value,result);
  return result;
}

export function messages(rows) {
  const data = rows.filter(r=>r.slice(0,3).some(c=>String(c??'').trim())).map(row=>{
    const [raw,to='',text='',state='',note=''] = row;
    const file=String(row[5]||'').startsWith('file-');
    const poll=String(row[5]||'').startsWith('poll-') || !!row[7];
    const action=String(row[6]||'').trim();
    let inconsistent=wrongFile({id:String(row[5]??'').trim(),action});
    if(poll){
      try{const spec=JSON.parse(row[7]);pollKey(spec);inconsistent=inconsistent || file || spec.name.trim()!==String(text).trim();}
      catch{inconsistent=true;}
    }
    const when = readTime(raw);
    const status = String(state).trim().toUpperCase();
    const waiting = !status || status==='DA INVIARE' || status==='IN INVIO';
    const simulation = waiting && status!=='IN INVIO' && /^(?:file-|poll-)?[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}-sim$/i.test(String(row[5]||''));
    const invalid = waiting && ((status!=='IN INVIO' && Number.isInteger(raw)) || !when || !splitRecipients(to).length || (!file && !String(text).trim()) || inconsistent || String(note).startsWith('⚠'));
    const issue = invalid || (!waiting && !haltedStatus(status) && !['INVIATO','SIMULATO'].includes(status));
    return { id:String(row[5]??''), ...when, to:String(to), text:String(text), file,poll, note:String(note), waiting, issue,
      simulation, status:invalid?'DA CONTROLLARE':simulation?'SIMULAZIONE PROGRAMMATA':status || 'IN PROGRAMMA' };
  });
  const upcoming = data.filter(x=>x.waiting).sort((a,b)=>(a.at??0)-(b.at??0));
  const history = data.filter(x=>!x.waiting).reverse().sort((a,b)=>(b.at??0)-(a.at??0));
  const recent = recipients([...data].reverse().map(x=>x.to).join(';'));
  return {upcoming,history,recent};
}

const pollKey = value => JSON.stringify(normalizePoll(value));
function compatibleMode(row,data){
  if(typeof data.simulation!=='boolean')return true;
  const id=String(row[5]??'').trim();
  const match=/^(?:file-|poll-)?[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}(-sim)?$/i.exec(id);
  return !match || Boolean(match[1])===data.simulation;
}
function sameContent(row,data){
  if(data.compareFiles)return compatibleMode(row,data) && String(row[5]||'').trim().startsWith('file-');
  if(!compatibleMode(row,data))return false;
  const id=String(row[5]??'').trim();
  if(id.startsWith('file-') || data.attachment){
    // Sheets contains a reference only. Distinct files can have identical captions.
    return Boolean(data.attachment && data.requestId && (id==='file-'+data.requestId || id==='file-'+data.requestId+'-sim'));
  }
  if(data.poll || row[7] || id.startsWith('poll-')){
    try{return !!data.poll && pollKey(JSON.parse(row[7]))===pollKey({...data.poll,name:data.text});}
    catch{return false;}
  }
  return String(row[2]??'')===data.text;
}
const cancelled=row=>['ANNULLATO','CANCELLATO','ELIMINATO'].includes(String(row[3]??'').trim().toUpperCase());
export function duplicate(rows, data) {
  const labels = to=>JSON.stringify(recipients(to).map(v=>looksLikePhone(v)?normalizePhone(v)||norm(v):norm(v)).sort());
  const to = labels(data.to);
  const when = parseSheetDate(data.date,zone);
  return rows.some(r=>!cancelled(r) && sameContent(r,data) && labels(r[1])===to && readTime(r[0])?.at===when);
}

export async function listDuplicate(rows,data) {
  const when=parseSheetDate(data.date,zone);
  for(const row of rows){
    if(cancelled(row) || !sameContent(row,data) || readTime(row[0])?.at!==when)continue;
    const numbers=recipients(row[1]).sort();
    const bytes=new TextEncoder().encode(JSON.stringify(numbers));
    const hash=await crypto.subtle.digest('SHA-256',bytes);
    if(Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')===data.revision)return true;
  }
  return false;
}

// L'attesa del timer può precedere una modifica manuale del foglio.
// This controls only visible-page polling. GAS remains independent.
export function quietQueue(upcoming,now=Date.now()){
  return Array.isArray(upcoming) && upcoming.every(r=>!r.issue && r.status!=='IN INVIO' &&
    Number.isFinite(r.at) && r.at>now+5*minute);
}

export function serviceStatus(data, upcoming, now=Date.now()){
  const {paused,dryRun}=data.settings;
  const gate=data.economy||{};
  const last=data.clock?.at;
  const waiting=gate.next>now;
  const retry=waiting && !gate.phase && Boolean(gate.reason);
  const interval=data.alarm?.safetyMinutes || (data.alarm?.configured ? 30 : 1);
  const missingAlarm=data.alarm?.configured===false && interval>1;
  const staleAfter=(2*interval+(interval===1?1:5))*60000;
  const notices=[];
  const stale=!(retry && gate.next-now<=30*minute) && !paused && !gate.stop && (!last || now-last>staleAfter)
    && !(gate.reason && gate.next && now>=gate.next && now-gate.next<90000);
  const deferred=!paused && !gate.stop && retry;
  const oldHealth=data.health?.at && now-data.health.at>=dayMs;
  const problem=['error','sheet-error'].includes(data.health?.status) && !oldHealth;
  if(oldHealth)notices.push('Verifica WhatsApp da aggiornare. Il timer non conferma il collegamento.');
  const error=problem || Boolean(gate.isolated?.length);
  const review=gate.stop || missingAlarm || stale || error || upcoming.some(r=>r.issue);
  if(gate.stop)notices.push('Programmazione sospesa per protezione. Controlla il pannello prima di riattivarla.');
  if(gate.isolated?.length)notices.push('Tentativi esauriti per le righe '+gate.isolated.join(', ')+'. Controlla il pannello.');
  if(problem)notices.push(data.health.message || 'Controlla il servizio nel pannello.');
  if(missingAlarm)notices.push('Sveglia non configurata. Il controllo periodico è ogni '+interval+' minuti.');
  if(stale)notices.push('Timer non aggiornato. Gli invii potrebbero subire ritardi.');
  if(upcoming.some(r=>r.issue))notices.push('Controlla i dati dei messaggi in programma.');
  if(paused)notices.push('Gli invii sono in pausa. Le nuove righe resteranno in attesa della ripresa.');
  if(dryRun)notices.push('Simulazione attiva. Le nuove righe di prova non saranno inviate realmente.');
  const next=deferred?'Prossimo controllo alle '+local(gate.next).time+' (ora italiana).':'';
  if(deferred){
    const why=gate.reason==='RIGHE_INVARIATE'?'Il foglio non è cambiato dopo l’ultima elaborazione.':
      gate.reason==='PRENOTAZIONE_FOGLIO'?'Prenotazione sul foglio non confermata.':
      gate.reason==='NOTA_FOGLIO'?'Annotazione non salvata. Controlla i dati della riga.':
      gate.reason==='ESITO_FOGLIO'?'Esito non aggiornato sul foglio. Verifica prima di riprovare.':
      ['LETTURA','GOOGLE'].includes(gate.reason)?'Lettura del foglio non riuscita.':
      'Il controllo precedente non è riuscito.';
    notices.push((data.health?.status==='sheet-error'?'':why+' ')+next);
  }
  const label=review?'Da verificare':paused?'In pausa':dryRun?'Simulazione':
    deferred?'Controllo differito':'Invii attivi';
  return {label,kind:review?'error':notices.length?'warn':'ready',notice:notices.join(' '),next};
}
