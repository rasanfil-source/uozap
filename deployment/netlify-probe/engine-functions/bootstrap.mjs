import { verifyMachine } from '../machine-auth.mjs';
import { controls } from '../engine-state.mjs';
import { sessionEnvelope } from '../session-envelope.mjs';
import { timingSafeEqual } from 'node:crypto';
// One-way transfer from the private panel's protected environment, never a key export.
export default async function(request){
  if(request.method!=='POST')return new Response(null,{status:404});
  const raw=await request.text();
  if(raw.length>1000 || !verifyMachine(request,raw,process.env.RITMO_MACHINE_KEY))return new Response(null,{status:404});
  try {
    const {key}=JSON.parse(raw);
    if(!/^[a-f0-9]{64}$/.test(key||''))return new Response(null,{status:400});
    const envelope=sessionEnvelope(Buffer.from(process.env.RITMO_MACHINE_KEY,'hex'),'engine-key');
    const bytes=Buffer.from(key,'hex'),existing=await controls().get('session-key');
    if(existing) return new Response(null,{status:timingSafeEqual(envelope.open(existing),bytes)?204:409});
    const result=await controls().set('session-key',envelope.seal(bytes),{onlyIfNew:true});
    return new Response(null,{status:result.modified?204:409});
  } catch{return new Response(null,{status:503});}
}
