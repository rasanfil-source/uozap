import {createHash} from 'node:crypto';

const terminal = new Set(['SCADUTO','ERRORE','PARZIALE','BLOCCATO','DA VERIFICARE']);
const tag = data => createHash('sha256').update(JSON.stringify(data)).digest('hex').slice(0,24);

// The signed alarm callback only receives a short incident ID, position and status.
// A missing sheet snapshot (paused, leased or offline) must not clear existing alerts.
export function incidents(rows, state) {
  const events = [];
  if (state.stop) events.push({id:tag(['stop',state.at]),status:'SOSPENSIONE'});
  for (const [key, retry] of Object.entries(state.retries || {})) {
    if (!retry.next) events.push({id:tag(['isolated',key]),row:retry.row,status:'TENTATIVI ESAURITI'});
  }
  rows?.forEach((v,i)=>{
    const status=String(v[3]||'').trim().toUpperCase();
    if((!status || status==='DA INVIARE') && String(v[4]||'').startsWith('⚠ '))
      events.push({id:tag([v[5]||i+2,v[0],v[4]]),row:i+2,status:'RIGA DA CONTROLLARE'});
    if(terminal.has(status))events.push({id:tag([v[5]||i+2,v[0],status]),row:i+2,status});
  });
  return {events, complete:Array.isArray(rows)};
}
