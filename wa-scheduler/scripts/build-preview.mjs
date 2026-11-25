import fs from 'node:fs';
import { sampleRows } from '../src/dashboard.js';
import { parseSheetDate } from '../src/util.js';
const timezone='Europe/Rome';
const state={demo:true,dryRun:true,timezone,ready:false,workerAlive:false,sheetUrl:null,contacts:[['Mario','Persona'],['Anna','Persona'],['Luca','Persona'],['Laura','Persona'],['Giulia','Persona'],['Gruppo volontari','Gruppo'],['Equipe organizzativa','Gruppo']],
  rows:sampleRows(timezone).map(r=>({...r,when:parseSheetDate(r.date,timezone),delivered:r.id==='demo-2'?['Mario']:[],uncertain:r.id==='demo-2'?'Anna':null,decisionCode:r.id==='demo-2'?'abcd1234':null}))};
const shim=`const mock=${JSON.stringify(state)};const builtAt=${Date.now()};const shift=Math.floor((Date.now()-builtAt)/86400000)*86400000;mock.rows.forEach(r=>r.when+=shift);globalThis.fetch=async(input,options={})=>{const url=String(input);let result;let status=200;try{if(url==='/api/info')result={demo:true,requiresToken:false};else if(url==='/api/state')result=structuredClone(mock);else if(options.method==='POST'){const p=JSON.parse(options.body||'{}');if(url==='/api/messages'){const parts=p.date.match(/^(\\d{2})\\/(\\d{2})\\/(\\d{4}) (\\d{2}):(\\d{2})$/);if(!parts||!p.to.trim()||!p.text.trim())throw new Error('Completa i campi.');if(!mock.rows.some(r=>r.id===p.id))mock.rows.push({...p,status:'DA INVIARE',note:'Demo locale: nessun invio.',action:'',when:new Date(+parts[3],+parts[2]-1,+parts[1],+parts[4],+parts[5]).getTime(),delivered:[],uncertain:null,decisionCode:null});}else{const id=url.split('/')[3],r=mock.rows.find(x=>x.id===id);if(!r)throw new Error('Messaggio non trovato');if(url.endsWith('/decision')){if(p.code!==r.decisionCode)throw new Error('Codice non valido');r.uncertain=null;r.decisionCode=null;}r.status='DA INVIARE';r.note='Decisione registrata nella demo. Nessun invio reale.';}result={ok:true};}else throw new Error('Questa anteprima usa soltanto dati fittizi.');}catch(error){status=400;result={error:error.message};}return {ok:status===200,status,json:async()=>result};};`;
let html=fs.readFileSync('web/index.html','utf8');
html=html.replace('href="/"','href="#"');
const logo='data:image/svg+xml;base64,'+fs.readFileSync('web/logo.svg').toString('base64');
html=html.replaceAll('href="/logo.svg"',`href="${logo}"`).replaceAll('src="/logo.svg"',`src="${logo}"`)
  .replace('<link rel="stylesheet" href="/style.css">',`<style>${fs.readFileSync('web/style.css','utf8')}</style>`)
  .replace('<script type="module" src="/app.js"></script>',`<script type="module">${shim}\n${fs.readFileSync('web/app.js','utf8')}</script>`);
fs.writeFileSync('ritmo-demo.html',html);
console.log('Creata ritmo-demo.html: anteprima autonoma, senza rete e senza account.');
