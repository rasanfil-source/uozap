import {sessionLeaseMs} from '../timing.mjs';
import {refreshAlarm} from '../alarm.mjs';
import {execute,diagnosis} from '../economy.mjs';
import { verifyMachine } from '../machine-auth.mjs';
import { attachmentStore } from '../attachments.mjs';
import { controls, store, settings, notice, sessionKey, sessionStore } from '../engine-state.mjs';
import { runSheetTick } from '../run-sheet-tick.mjs';
import { cloudWhatsApp } from '../cloud-whatsapp.mjs';
import { withNetlifySession } from '../netlify-session.mjs';
import { checkPairing, pairDevice, pairingHealth } from '../check-pairing.mjs';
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
      try {
        await runSheetTick({eligible,env:{...process.env,DRY_RUN:cfg.dryRun?'true':'false'},blobs,journal:store('ritmo-message-journal'),key,bufferJSON:runtime.BufferJSON,openWhatsApp:cloudWhatsApp,attachments:attachmentStore(store('ritmo-attachments'),key),canContinue,leaseMs:sessionLeaseMs,maxRunMs:720_000});
      } catch (error) {
        const message = error?.code === 'SHEET_RESULT' ? 'Esito salvato nel registro, aggiornamento del foglio non confermato.'
          : error?.code === 'SHEET_NOTE' ? 'Annotazione non salvata. Controlla i dati della riga.'
          : error?.code === 'SHEET_CLAIM' ? 'Prenotazione sul foglio non riuscita. Controlla la programmazione.'
          : null;
        if (message) await notice({status:'sheet-error', message}).catch(()=>{});
        throw error;
      }
      await notice({status:'ready',dryRun:cfg.dryRun,message:'Ultima elaborazione completata'}).catch(()=>console.warn('Ritmo: stato non aggiornato'));
    } else {
      const seal=sessionEnvelope(key,'pairing-notice');
      const publish=(status,qr)=>store('ritmo-pairing-notices').set('current',seal.seal(Buffer.from(JSON.stringify({status,qr,at:Date.now(),expiresAt:Date.now()+25_000}))));
      await withNetlifySession({blobs,key,sessionId:'ritmo',bufferJSON:runtime.BufferJSON,leaseMs:sessionLeaseMs},async session=>{
        let writes=Promise.resolve();
        const queue=(status,qr)=>writes=writes.catch(()=>{}).then(()=>publish(status,qr));
        try {
          await queue('connecting');
          const options={runtime,store:session,logger:pino({level:'silent'})};
          const result=action==='pair'
            ? await pairDevice({...options,onQr:qr=>queue('scan',qr),timeoutMs:90_000})
            : await checkPairing({...options,timeoutMs:25_000});
          await queue(result.status);
          await notice(pairingHealth(result.status));
        } catch(e) {
          await queue('failed').catch(()=>{});
          throw e;
        }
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
