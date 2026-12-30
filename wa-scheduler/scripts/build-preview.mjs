import fs from 'node:fs';
import { sampleRows } from '../src/dashboard.js';
const read=file=>fs.readFileSync(file,'utf8').replaceAll('\r\n','\n');
function installDemo(sampleRows,parseSheetDate) {
  const timezone='Europe/Rome';
  const mock={demo:true,dryRun:true,timezone,ready:false,workerAlive:false,sheetUrl:null,
    contacts:[['Mario','Persona'],['Anna','Persona'],['Luca','Persona'],['Laura','Persona'],['Giulia','Persona'],['Gruppo volontari','Gruppo'],['Equipe organizzativa','Gruppo']],
    rows:sampleRows(timezone).map(r=>({...r,when:parseSheetDate(r.date,timezone),delivered:r.id==='demo-2'?['Mario']:[],
      uncertain:r.id==='demo-2'?'Anna':null,decisionCode:r.id==='demo-2'?'abcd1234':null}))};
  globalThis.fetch=async(input,options={})=>{
    const url=String(input);
    let result,status=200;
    try {
      if(url==='/api/info')result={demo:true,requiresToken:false};
      else if(url==='/api/state')result=structuredClone(mock);
      else if(options.method==='POST'){
        const p=JSON.parse(options.body||'{}');
        if(url==='/api/messages'){
          const when=parseSheetDate(p.date,timezone);
          if(!(when>Date.now()) || !p.to.trim() || !p.text.trim())throw Error('Completa i campi e scegli un orario futuro.');
          if(!mock.rows.some(r=>r.id===p.id))mock.rows.push({...p,status:'DA INVIARE',note:'Demo locale. Nessun invio.',action:'',when,delivered:[],uncertain:null,decisionCode:null});
        }else{
          const [,id,kind]=url.match(/^\/api\/messages\/([^/]+)\/(decision|retry)$/)||[];
          const r=mock.rows.find(x=>x.id===id);
          if(!r)throw Error('Messaggio non trovato');
          if(kind==='decision'){
            if(r.status!=='DA VERIFICARE' || !r.uncertain || !r.decisionCode || p.code!==r.decisionCode ||
              !['RICEVUTO','NON RICEVUTO'].includes(p.decision))throw Error('Decisione non valida');
            if(p.decision==='RICEVUTO')r.delivered.push(r.uncertain);
            r.uncertain=null;r.decisionCode=null;
          }else if(r.uncertain || !['ERRORE','PARZIALE'].includes(r.status))throw Error('Ripresa non consentita');
          r.status='DA INVIARE';r.note='Decisione registrata nella demo. Nessun invio reale.';
        }
        result={ok:true};
      }else throw Error('Questa anteprima usa soltanto dati fittizi.');
    }catch(error){status=400;result={error:error.message};}
    return {ok:status===200,status,json:async()=>result};
  };
}
// Build the demo clock in the browser, with the same Rome/DST rules as the worker.
const dateHelpers=read('src/util.js').match(/let offsetFormatter[\s\S]*?export function formatLocal[^]*?\n}/)?.[0];
if(!dateHelpers)throw Error('Funzioni data mancanti');
const shim=`{\n`+dateHelpers.replaceAll('export function ', 'function ')+
  `\n(`+installDemo.toString()+`)(`+sampleRows.toString()+`,parseSheetDate);\n}`;
let html=read('web/index.html');
html=html.replace('href="/"','href="#"');
const logo='data:image/svg+xml;base64,'+Buffer.from(read('web/logo.svg')).toString('base64');
html=html.replaceAll('href="/logo.svg"',`href="${logo}"`).replaceAll('src="/logo.svg"',`src="${logo}"`)
  .replace('<link rel="stylesheet" href="/style.css">',`<style>${read('web/style.css')}</style>`)
  .replace('<script type="module" src="/app.js"></script>',`<script type="module">${shim}\n${read('web/app.js')}</script>`);
html=html.replaceAll('\r\n','\n');
if(!html.includes(logo) || !html.includes('<style>') || !html.includes(shim.replaceAll('\r\n','\n')) ||
    /\b(?:href|src)="(?!#|data:)/i.test(html))throw Error('Risorse mancanti nella demo');
if(process.argv.includes('--check')){
  if(read('ritmo-demo.html')!==html)throw Error('Anteprima non allineata. Esegui npm run build-preview.');
  process.exit(0);
}
fs.writeFileSync('ritmo-demo.html',html.replaceAll('\n','\r\n'));
console.log('Creata ritmo-demo.html: anteprima autonoma, senza rete e senza account.');
