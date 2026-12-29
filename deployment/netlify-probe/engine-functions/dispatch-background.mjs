import {refreshAlarm} from '../alarm.mjs';
import {execute,diagnosis} from '../economy.mjs';
import { verifyMachine } from '../machine-auth.mjs';
import { attachmentStore } from '../attachments.mjs';
import { controls, store, settings, notice, sessionKey, sessionStore } from '../engine-state.mjs';
import { runSheetTick } from '../run-sheet-tick.mjs';
import { cloudWhatsApp } from '../cloud-whatsapp.mjs';
import { withNetlifySession } from '../netlify-session.mjs';
import { checkPairing, pairingHealth } from '../check-pairing.mjs';
import { sessionEnvelope } from '../session-envelope.mjs';
import * as runtime from '@whiskeysockets/baileys';
import pino from 'pino';
export default async function(request) {
  try {
  if(request.method!=='POST') return;
  const raw=await request.text();
  if(raw.length>1000 || !verifyMachine(request,raw,process.env.RITMO_MACHINE_KEY)) return;
  const {action,token}=JSON.parse(raw);
  if(action==='tick'&&!token)return;
  const cfg=await settings();
  if(!['tick','restore','pair'].includes(action)) return;
  const work=async(eligible)=>{
    const key=await sessionKey();
    const blobs=await sessionStore();
    if(action==='tick') {
      const canContinue = async () => {
        const current = await settings();
        return !current.paused && current.dryRun === cfg.dryRun;
      };
      await runSheetTick({eligible,env:{...process.env,DRY_RUN:cfg.dryRun?'true':'false'},blobs,journal:store('ritmo-message-journal'),key,bufferJSON:runtime.BufferJSON,openWhatsApp:cloudWhatsApp,attachments:attachmentStore(store('ritmo-attachments'),key),canContinue,leaseMs:1_200_000,maxRunMs:720_000});
      await notice({status:'ready',dryRun:cfg.dryRun,message:'Ultima elaborazione completata'}).catch(()=>console.warn('Ritmo: stato non aggiornato'));
    } else {
      const seal=sessionEnvelope(key,'pairing-notice');
      const publish=(status,qr)=>store('ritmo-pairing-notices').set('current',seal.seal(Buffer.from(JSON.stringify({status,qr,at:Date.now(),expiresAt:Date.now()+25_000}))));
      await withNetlifySession({blobs,key,sessionId:'ritmo',bufferJSON:runtime.BufferJSON,leaseMs:1_200_000},async session=>{
        await publish('connecting');
        const result=await checkPairing({runtime,store:session,logger:pino({level:'silent'}),onQr:action==='pair'?(qr)=>publish('scan',qr):undefined,timeoutMs:action==='pair'?90_000:25_000});
        await publish(result.status);
        await notice(pairingHealth(result.status));
      });
    }
  };
  if(action==='tick'){
    if(await execute(controls(),token,cfg,work))await refreshAlarm();
  }
  else try{await work()}catch(e){
    await notice({status:'error',message:'Collegamento non riuscito · '+diagnosis(e,'SESSIONE')});
  }
  } catch {
    // An uncommitted reservation expires under the timer's control.
    console.error('Ritmo: stato del worker non disponibile');
  }
}
