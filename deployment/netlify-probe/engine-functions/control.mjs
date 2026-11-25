import { verifyMachine, engineRequest } from '../machine-auth.mjs';
import { controls, settings, store, sessionKey } from '../engine-state.mjs';
import { sheetValues } from '../lite-sheet.mjs';
import { sessionEnvelope } from '../session-envelope.mjs';
import { parseSheetDate } from '../../../wa-scheduler/src/util.js';
import { randomUUID } from 'node:crypto';
import { attachmentStore, MAX_FORM_BYTES, validateAttachment } from '../attachments.mjs';
import { normalizePhone, splitRecipients } from '../../../wa-scheduler/src/util.js';
import { normalizePoll } from '../../../wa-scheduler/src/poll.js';
import { messageId } from '../../../wa-scheduler/src/message-id.js';
import { saveList } from '../save-list.mjs';
const headers={'cache-control':'no-store','x-content-type-options':'nosniff'};
export default async function(request,context) {
  const raw=request.method==='POST'?await request.text():'';
  if(raw.length>MAX_FORM_BYTES || !verifyMachine(request,raw,process.env.RITMO_MACHINE_KEY)) return new Response(null,{status:404,headers});
  try {
    if(request.method==='GET') {
      const [cfg,clock,health,rows]=await Promise.all([settings(),controls().get('clock',{type:'json'}),controls().get('health',{type:'json'}),sheetValues(process.env)]);
      const sealed=await store('ritmo-pairing-notices').get('current');
      let pairing=sealed?JSON.parse(sessionEnvelope(await sessionKey(),'pairing-notice').open(sealed).toString()):{status:'waiting'};
      if(pairing.qr && pairing.expiresAt<Date.now()) pairing={status:'awaiting-refresh'};
      const lists = await controls().get('lists', {type:'json'}) || {};
      return Response.json({settings:cfg,clock,health,rows,pairing,lists:Object.keys(lists),sheetId:process.env.SHEET_ID},{headers});
    }
    if(request.method!=='POST') return new Response(null,{status:405,headers});
    const data=JSON.parse(raw);
    if(data.action==='settings') {
      if(typeof data.paused!=='boolean'||typeof data.dryRun!=='boolean') return new Response(null,{status:400,headers});
      await controls().setJSON('settings',{paused:data.paused,dryRun:data.dryRun});
    } else if (data.action === 'save-list') {
      const name = typeof data.name === 'string' ? data.name.trim() : '';
      const entries = typeof data.recipients === 'string' ? splitRecipients(data.recipients) : [];
      const numbers = entries.map(entry => /^\+[\d ().-]+$/.test(entry) && normalizePhone(entry, '39'));
      if (!/^[\p{L}\p{N}][\p{L}\p{N} _-]{0,59}$/u.test(name) || !numbers.length
        || numbers.length > 500 || numbers.some(number => !number)) {
        return new Response(null,{status:400,headers});
      }
      if (!await saveList(controls(), name, [...new Set(numbers)].map(number => '+' + number))) {
        return new Response(null,{status:400,headers});
      }
    } else if(data.action==='add') {
      const lists = data.list ? await controls().get('lists', {type:'json'}) || {} : {};
      const to = data.list && Object.hasOwn(lists, data.list) ? lists[data.list].join('; ')
        : !data.list && typeof data.to === 'string' ? data.to.trim() : '';
      if(typeof data.date!=='string'||parseSheetDate(data.date,'Europe/Rome')===null || !to || to.length>12000
        || typeof data.text!=='string' || (!data.text.trim() && !data.attachment) || data.text.length>4000) return new Response(null,{status:400,headers});
      let file;
      if (data.attachment) {
        try { file = validateAttachment(data.attachment); }
        catch { return new Response(null,{status:400,headers}); }
      }
      let poll;
      if (data.poll) {
        if (data.attachment) return new Response(null,{status:400,headers});
        try { poll = normalizePoll({name:data.text,values:data.poll.values}); }
        catch { return new Response(null,{status:400,headers}); }
      }
      const { GoogleSheet }=await import('../../../wa-scheduler/src/sheet.js');
      const sheet=new GoogleSheet({sheetId:process.env.SHEET_ID,tabs:{messages:'Messaggi',contacts:'Rubrica',groups:'Gruppi'}},{info(){},warn(){}},{credentialsJson:process.env.GOOGLE_SERVICE_ACCOUNT_JSON,sheetsOnly:true});
      const simulation = data.simulation === true || (await settings()).dryRun;
      const id = messageId(randomUUID(), {file,poll,simulation});
      if (file) await attachmentStore(store('ritmo-attachments'), await sessionKey()).save(id, file);
      await sheet.appendMessage({date:data.date,to,text:poll?.name ?? data.text,id,poll});
    } else if(data.action==='pair'||data.action==='restore') {
      const r=await engineRequest(context.site.url.replace(/\/$/,''),process.env.RITMO_MACHINE_KEY,'/.netlify/functions/dispatch-background',{action:data.action});
      if(r.status!==202) throw new Error('Worker non disponibile');
    } else return new Response(null,{status:400,headers});
    return Response.json({ok:true},{headers});
  } catch { return Response.json({error:'Operazione non completata. Controlla lo stato prima di riprovare.'},{status:503,headers}); }
}
