import { parseSheetDate, splitRecipients } from '../../wa-scheduler/src/util.js';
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

export function needsWork(values,now=Date.now(),dryRun) {
  return values.some(v=> {
    const id=String(v[5]??'').trim();
    if(id==='ritmo-collaudo-reale-01') return false;
    const to=String(v[1]??'').trim(), text=String(v[2]??'').trim();
    if(!v[0] && !to && !text) return false;
    const status=String(v[3]||'').trim().toUpperCase();
    if (status==='IN INVIO' && dryRun !== undefined) {
      const mode = /^in corso · (live|prova) · /.exec(v[4])?.[1];
      if (mode && mode !== (dryRun ? 'prova' : 'live')) return false;
    }
    if(status==='IN INVIO' || (status==='DA VERIFICARE' && /^(RICEVUTO|NON RICEVUTO) [a-f0-9]{8}$/.test(String(v[6]||'')))) return true;
    if(status && status!=='DA INVIARE') return false;
    if(!id) return true;
    const date=parseSheetDate(v[0],'Europe/Rome');
    const warned=String(v[4]??'').startsWith('⚠ ');
    let poll;
    try { poll=parsePollCell(v[7]); } catch { return !warned; }
    if(!v[0] || date===null || !splitRecipients(to).length || (!text && !id.startsWith('file-'))
      || (id.startsWith('poll-') && !poll)) return !warned;
    return date<=now;
  });
}
