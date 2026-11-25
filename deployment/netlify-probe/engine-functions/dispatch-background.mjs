import { verifyMachine } from '../machine-auth.mjs';
import { attachmentStore } from '../attachments.mjs';
import { store, settings, notice, sessionKey } from '../engine-state.mjs';
import { runSheetTick } from '../run-sheet-tick.mjs';
import { cloudWhatsApp } from '../cloud-whatsapp.mjs';
import { withNetlifySession } from '../netlify-session.mjs';
import { checkPairing, pairingHealth } from '../check-pairing.mjs';
import { sessionEnvelope } from '../session-envelope.mjs';
import * as runtime from '@whiskeysockets/baileys';
import pino from 'pino';
export default async function(request) {
  if(request.method!=='POST') return;
  const raw=await request.text();
  if(raw.length>1000 || !verifyMachine(request,raw,process.env.RITMO_MACHINE_KEY)) return;
  const {action}=JSON.parse(raw), cfg=await settings();
  if(!['tick','restore','pair'].includes(action) || (action==='tick' && cfg.paused)) return;
  const blobs=store('your-google-project-session');
  try {
    const key=await sessionKey();
    if(action==='tick') {
      const canContinue = async () => {
        const current = await settings();
        return !current.paused && current.dryRun === cfg.dryRun;
      };
      await runSheetTick({env:{...process.env,DRY_RUN:cfg.dryRun?'true':'false'},blobs,journal:store('ritmo-message-journal'),key,bufferJSON:runtime.BufferJSON,openWhatsApp:cloudWhatsApp,attachments:attachmentStore(store('ritmo-attachments'),key),canContinue,leaseMs:1_200_000,maxRunMs:720_000});
      await notice({status:'ready',dryRun:cfg.dryRun,message:'Ultima elaborazione completata'});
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
  } catch(e) {
    if(e.code==='SESSION_BUSY' || e.message==='Session already in use') return;
    await notice({status:'error',message:action==='tick'?'Elaborazione interrotta: controlla gli esiti nel foglio.':'Riconnessione non riuscita. Controlla i dispositivi collegati.'});
    throw new Error('Operazione Ritmo non completata');
  }
}
