import {verifyMachine} from '../machine-auth.mjs';
import {tick} from '../alarm.mjs';
import {controls} from '../engine-state.mjs';
import {snapshot} from '../economy.mjs';
import {incidents} from '../alerts.mjs';
export default async function(request,context){
  if(request.method!=='POST'||!verifyMachine(request,'',process.env.RITMO_ALARM_KEY))
    return new Response(null,{status:404});
  try { await controls().setJSON('alarm-last-wake',{at:Date.now()}); }
  catch { console.warn('Ritmo: stato sveglia non aggiornato'); }
  let rows;
  const next=await tick(context, values=>{rows=values});
  const {state}=await snapshot(controls());
  return Response.json({next,alerts:incidents(rows,state)},{headers:{'cache-control':'no-store'}});
}
