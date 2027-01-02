import {timezone} from './sheet-config.mjs';
import {retiredProbe} from '../../wa-scheduler/src/message-id.js';
import { readDecision, haltedStatus, wrongFile, parseSheetDate, splitRecipients } from '../../wa-scheduler/src/util.js';
import { isLiveId } from '../../wa-scheduler/src/message-id.js';
import { parsePollCell } from '../../wa-scheduler/src/poll.js';

// Match the worker's ID normalization and duplicate check across the full sheet.
export function pendingRows(values,now,dryRun) {
  const seen=new Set(), duplicates=new Set();
  for(const row of values) {
    const id=String(row[5]??'').trim();
    if(id && seen.has(id)) duplicates.add(id);
    seen.add(id);
  }
  return values.filter(row=>{
    const id=String(row[5]??'').trim();
    if(duplicates.has(id) && String(row[4]??'').startsWith('⚠ ID duplicato:')) return false;
    return needsWork([row],now,dryRun);
  });
}

export const hasDecision = value => Boolean(readDecision(value));

export function needsWork(values,now=Date.now(),dryRun) {
  return values.some(v=> {
    const id=String(v[5]??'').trim();
    if((dryRun && isLiveId(id)) || id===retiredProbe) return false;
    const to=String(v[1]??'').trim(), text=String(v[2]??'').trim();
    if(!v[0] && !to && !text) return false;
    const status=String(v[3]||'').trim().toUpperCase();
    if (status==='IN INVIO' && dryRun !== undefined) {
      const mode = /^in corso · (live|prova) · /.exec(v[4])?.[1];
      if (mode && mode !== (dryRun ? 'prova' : 'live')) return false;
    }
    if(status==='IN INVIO' || (status==='DA VERIFICARE' && hasDecision(v[6]))) return true;
    if(haltedStatus(status))
      return !!id && String(v[4]||'').startsWith('in corso · '+(dryRun?'prova':'live')+' · ');
    if(status && status!=='DA INVIARE') return false;
    const date=parseSheetDate(v[0],timezone);
    // A future manual live row only needs an alarm. Assign its ID when it becomes due.
    const warned=String(v[4]??'').startsWith('⚠ ');
    if(Number.isInteger(v[0]))return !warned;
    if(!id) {
      if(date===null || !splitRecipients(to).length || !text) return !warned && (dryRun!==false || date===null || date<=now);
      return warned || dryRun!==false || date<=now;
    }
    const action=String(v[6]??'').trim();
    if(wrongFile({action,id}))return !warned;
    let poll;
    try { poll=parsePollCell(v[7]); } catch { return !warned; }
    if(!v[0] || date===null || !splitRecipients(to).length || (!text && !id.startsWith('file-'))
      || (poll && (id.startsWith('file-') || poll.name!==text)) || (id.startsWith('poll-') && !poll)) return !warned;
    // Validate corrected future rows once to clear the stale warning.
    return warned || date<=now;
  });
}
