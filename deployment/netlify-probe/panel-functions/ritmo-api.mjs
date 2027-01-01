import { authorize } from '../pairing-access.mjs';
import { engineRequest } from '../machine-auth.mjs';
import QRCode from 'qrcode';
import {bootstrapEngine} from '../bootstrap-engine.mjs';
import { MAX_FORM_BYTES } from '../attachments.mjs';
const headers={'cache-control':'no-store','x-content-type-options':'nosniff'};
export default async function(request,context) {
  if(!['GET','POST'].includes(request.method)||!authorize(request,context)) return new Response(null,{status:404,headers});
  try {
    const deadline=AbortSignal.timeout(30000);
    await bootstrapEngine(deadline);
    const mobile=request.headers.get('x-ritmo-view')==='app';
    let data;
    if(request.method==='POST') {
      const raw=await request.text(); if(Buffer.byteLength(raw)>MAX_FORM_BYTES) return new Response(null,{status:413,headers});
      data=JSON.parse(raw);
      if(mobile && !['review','directory','catalog','add'].includes(data.action))return new Response(null,{status:400,headers});
      if(mobile && data.action==='add'){
        // Preserve the installed client's request key across HTTP retransmissions.
        const key=request.headers.get('x-ritmo-add')||'';
        if(!/^[a-f0-9]{32}$/.test(key))return new Response(null,{status:400,headers});
        data.requestId=[key.slice(0,8),key.slice(8,12),key.slice(12,16),key.slice(16,20),key.slice(20)].join('-');
      }
      if(!['review','directory','add','settings','pair','restore','pair-status','save-list','delete-list','reset-auto','catalog','migrate-list'].includes(data.action)) return new Response(null,{status:400,headers});
    }
    const version=request.headers.get('x-ritmo-rows')||'';
    const query=mobile && !data ? '?view=app'+(/^[a-f0-9]{64}$/.test(version)?'&rows='+version:'') : '';
    const response=await engineRequest(process.env.RITMO_ENGINE_URL,process.env.RITMO_MACHINE_KEY,'/.netlify/functions/control'+query,data,deadline);
    if(response.status===409){
      const {error,code}=await response.json();
      return Response.json({error,code},{status:409,headers});
    }
    if(response.status===400) return Response.json({error:'Controlla i campi, il formato dei numeri o il file allegato.'},{status:400,headers});
    if(!response.ok) return Response.json({error:'Servizio temporaneamente non disponibile. Controlla il foglio prima di ripetere una modifica.'},{status:503,headers});
    const result=await response.json();
    if(mobile)delete result.pairing;
    if(result.pairing?.qr) {
      result.pairing.image=await QRCode.toDataURL(result.pairing.qr,{width:320});
      delete result.pairing.qr;
    }
    return Response.json(result,{headers});
  } catch { return Response.json({error:'Connessione al servizio non riuscita. Riprova tra poco.'},{status:503,headers}); }
}
