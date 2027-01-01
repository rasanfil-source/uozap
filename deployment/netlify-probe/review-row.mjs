import {fingerprint} from '../../wa-scheduler/src/scheduler.js';
import {parseSheetDate} from '../../wa-scheduler/src/util.js';
import {isSimulationId,isLiveId,retiredProbe} from '../../wa-scheduler/src/message-id.js';
import {timezone} from './sheet-config.mjs';
import {maxLateMs} from './timing.mjs';

export function reviewPatch(row,record,data,dryRun,now=Date.now()){
  const v=data.row, id=row.id;
  if(!id || id===retiredProbe || (dryRun?isLiveId(id):isSimulationId(id)) ||
     !record || row.pollError || record.fingerprint!==fingerprint(row,timezone) ||
     !Array.isArray(v) || row.date!==v[0] || row.to!==String(v[1]??'') ||
     row.text!==String(v[2]??'') || row.status!==v[3] || row.note!==v[4] ||
     id!==String(v[5]).trim() || row.action!==String(v[6]??'').trim() ||
     (row.poll && row.pollCell!==v[7]) ||
     (row.action && row.action!=='ALLEGATO:'+id))return null;
  const status=row.status.trim().toUpperCase();
  if(status==='DA VERIFICARE' && record.finalStatus===status && record.inflight && record.inflightJid &&
     record.decisionCode===data.code && /^[a-f0-9]{8}$/.test(data.code) &&
     row.note.includes(data.code) && ['RICEVUTO','NON RICEVUTO'].includes(data.choice))
    return {action:data.choice+' '+data.code};
  const due=record.resumeAt || parseSheetDate(row.date,timezone);
  if(['PARZIALE','ERRORE'].includes(status) && data.choice==='RIPRENDI' &&
     !record.inflight && !record.inflightJid && !record.decisionCode &&
     due && now-due<=maxLateMs)return {status:'DA INVIARE'};
  return null;
}
