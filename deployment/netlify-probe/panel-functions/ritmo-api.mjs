import { authorize } from '../pairing-access.mjs';
import { engineRequest } from '../machine-auth.mjs';
import QRCode from 'qrcode';
import {bootstrapEngine} from '../bootstrap-engine.mjs';
import { MAX_FORM_BYTES } from '../attachments.mjs';
const headers={'cache-control':'no-store','x-content-type-options':'nosniff'};
export default async function(request,context) {
  if(!['GET','POST'].includes(request.method)||!authorize(request,context)) return new Response(null,{status:404,headers});
  try {
    await bootstrapEngine();
    let data;
    if(request.method==='POST') {
      const raw=await request.text(); if(raw.length>MAX_FORM_BYTES) return new Response(null,{status:413,headers});
      data=JSON.parse(raw);
      if(!['add','settings','pair','restore','pair-status','save-list','reset-auto','catalog','migrate-list'].includes(data.action)) return new Response(null,{status:400,headers});
    }
    const response=await engineRequest(process.env.RITMO_ENGINE_URL,process.env.RITMO_MACHINE_KEY,'/.netlify/functions/control',data);
    if(response.status===409)return Response.json({error:(await response.json()).error},{status:409,headers});
    if(response.status===400) return Response.json({error:'Controlla i campi, il formato dei numeri o il file allegato.'},{status:400,headers});
    if(!response.ok) return Response.json({error:'Servizio temporaneamente non disponibile. Controlla il foglio prima di ripetere una modifica.'},{status:503,headers});
    const result=await response.json();
    if(result.pairing?.qr) {
      result.pairing.image=await QRCode.toDataURL(result.pairing.qr,{width:320});
      delete result.pairing.qr;
    }
    return Response.json(result,{headers});
  } catch { return Response.json({error:'Connessione al servizio non riuscita. Riprova tra poco.'},{status:503,headers}); }
}
