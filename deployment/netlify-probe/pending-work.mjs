import { parseSheetDate } from '../../wa-scheduler/src/util.js';
export function needsWork(values,now=Date.now(),dryRun) {
  return values.some(v=> {
    if(v[5]==='ritmo-collaudo-reale-01') return false;
    const status=String(v[3]||'').trim().toUpperCase();
    if (status==='IN INVIO' && dryRun !== undefined) {
      const mode = /^in corso · (live|prova) · /.exec(v[4])?.[1];
      if (mode && mode !== (dryRun ? 'prova' : 'live')) return false;
    }
    if(status==='IN INVIO' || (status==='DA VERIFICARE' && /^(RICEVUTO|NON RICEVUTO) [a-f0-9]{8}$/.test(String(v[6]||'')))) return true;
    if(status && status!=='DA INVIARE') return false;
    if(!v[0] && !String(v[1]||'').trim() && !String(v[2]||'').trim()) return false;
    if(!v[5]) return true;
    const date=parseSheetDate(v[0],'Europe/Rome');
    if(date===null || !v[1] || (!v[2] && !String(v[5]).startsWith('file-'))
      || (String(v[5]).startsWith('poll-') && !v[7])) return !String(v[4]||'').startsWith('⚠ ');
    return date<=now;
  });
}
