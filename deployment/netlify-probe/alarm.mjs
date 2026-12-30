import {createHmac} from 'node:crypto';
import {schedule} from './economy.mjs';
import {engineRequest} from './machine-auth.mjs';
import {settings,controls} from './engine-state.mjs';
import {sheetValues} from './lite-sheet.mjs';

export async function tick(context,onRows,deadline){
  return schedule(controls(),await settings(),async()=>{
    const rows=await sheetValues(process.env,undefined,deadline);
    onRows?.(rows);
    return rows;
  },token=>
    engineRequest(context.site.url.replace(/\/$/,''),process.env.RITMO_MACHINE_KEY,
      '/.netlify/functions/dispatch-background',{action:'tick',token},deadline));
}

// The only instruction accepted by Apps Script is to recompute the next alarm.
export async function refreshAlarm(timeoutMs=18000){
  const url=process.env.RITMO_ALARM_URL, key=process.env.RITMO_ALARM_KEY;
  if(!url && !key)return true; // legacy minute timer during migration
  try{
    if(!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url) ||
       !/^[a-f0-9]{64}$/.test(key||'')) throw Error('Configurazione sveglia');
    const stamp=String(Date.now());
    const signature=createHmac('sha256',key).update('refresh:'+stamp).digest('hex');
    const res=await fetch(url,{method:'POST',body:JSON.stringify({stamp,signature}),
      signal:AbortSignal.timeout(timeoutMs)});
    if(!res.ok || (await res.text()).trim()!=='ok')throw Error('Sveglia non confermata');
    return true;
  }catch{
    console.warn('Ritmo: aggiornamento sveglia non confermato');
    return false;
  }
}
