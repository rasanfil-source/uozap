let verifiedUntil=0;
import {engineRequest} from './machine-auth.mjs';
export async function bootstrapEngine(deadline){
  if(!/^[a-f0-9]{64}$/.test(process.env.RITMO_SESSION_KEY||''))return false;
  if(Date.now()<verifiedUntil)return true;
  const r=await engineRequest(process.env.RITMO_ENGINE_URL,process.env.RITMO_MACHINE_KEY,'/.netlify/functions/bootstrap',{key:process.env.RITMO_SESSION_KEY},deadline);
  if(r.status!==204)throw new Error('Trasferimento cifratura non completato');
  verifiedUntil=Date.now()+600000;
  return true;
}
