const $ = selector => document.querySelector(selector);
const paths = {
  calendar:'M8 2v4m8-4v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm3 10h2m4 0h2m-8 4h2',
  history:'M3 11a9 9 0 1 1 2.6 7M3 4v7h7m2-4v6l4 2', users:'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-3.9M15 3a4 4 0 0 1 0 8M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  settings:'m9 3-1 3-3 1-2 4 2 3 1 3 4 2 3-2 3-1 2-4-2-3-1-3-4-2-3 1Zm6 9a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  lock:'M7 10V7a5 5 0 0 1 10 0v3M5 10h14v11H5V10Zm7 4v3', 'chevron-right':'m9 5 7 7-7 7',
  refresh:'M20 7a9 9 0 0 0-15-2L2 8m0-6v6h6m-4 9a9 9 0 0 0 15 2l3-3m0 6v-6h-6',
  plus:'M12 5v14M5 12h14', check:'m5 12 4 4L19 6', alert:'M12 8v5m0 4h.01M10 3 2 18a2 2 0 0 0 2 3h16a2 2 0 0 0 2-3L14 3a2 2 0 0 0-4 0Z',
  sheet:'M5 2h10l5 5v15H5V2Zm10 0v6h5M8 12h9M8 16h9M8 20h9m-5-8v8', external:'M14 3h7v7m0-7L10 14M10 3H4v17h17v-6',
  search:'M21 21l-5-5m2-6a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z', clock:'M12 7v5l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  'arrow-right':'M4 12h16m-6-6 6 6-6 6', shield:'M12 2 3 6v6c0 5 9 10 9 10s9-5 9-10V6l-9-4Zm-4 10 3 3 5-6', close:'m6 6 12 12M6 18 18 6',
  message:'M21 3H3v14h6l4 4v-4h8V3ZM7 8h10M7 12h6', copy:'M8 8h13v13H8V8Zm-5 8V3h13', sparkles:'m12 2 2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5L12 2Z',
};
function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  for (const [key, value] of Object.entries({ viewBox:'0 0 24 24', fill:'none', stroke:'currentColor', 'stroke-width':'1.5', 'stroke-linecap':'round', 'stroke-linejoin':'round', 'aria-hidden':'true' })) svg.setAttribute(key,value);
  const p = document.createElementNS(svg.namespaceURI,'path'); p.setAttribute('d',paths[name] || paths.message); svg.append(p); return svg;
}
document.querySelectorAll('[data-icon]').forEach(el => el.append(icon(el.dataset.icon)));
const el = (tag, className, text) => { const e=document.createElement(tag); if(className)e.className=className; if(text!==undefined)e.textContent=text; return e; };
let data, view='agenda', filter='all', selectedDay=null, search='', currentMessage=null, composingId=null;
let accessToken=sessionStorage.getItem('ritmo-token') || '';
let toastTimer;
function toast(message){ $('#toast-text').textContent=message; $('#toast').hidden=false; clearTimeout(toastTimer); toastTimer=setTimeout(()=>$('#toast').hidden=true,5000); }
async function api(url, options={}) {
  const res=await fetch(url,{...options,headers:{'Content-Type':'application/json','X-WA-Client':'dashboard',Authorization:`Bearer ${accessToken}`,...options.headers}});
  const result=await res.json().catch(()=>null);
  if(!res.ok){ if(res.status===401 && !$('#login-dialog').open)$('#login-dialog').showModal(); throw new Error(result?.error || 'Qualcosa non ha funzionato. Riprova.'); }
  if(!result)throw new Error('Risposta non valida dalla dashboard.');
  return result;
}
const post = (url,payload)=>api(url,{method:'POST',body:JSON.stringify(payload)});
const dayKey=when=>new Intl.DateTimeFormat('en-CA',{timeZone:data?.timezone || 'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit'}).format(when);
// Step by calendar days in the configured zone, independent of DST length.
function calendarDay(offset){
  const [year,month,day]=dayKey(Date.now()).split('-').map(Number);
  const utc=Date.UTC(year,month-1,day+offset,12);
  const iso=stamp=>new Date(stamp).toISOString().slice(0,10);
  const actual=Date.parse(dayKey(utc)), wanted=Date.parse(iso(utc));
  return utc+wanted-actual;
}
function dateInfo(when){
  if(!Number.isFinite(when))return {day:'Data da verificare',time:'—'};
  const key=dayKey(when), today=dayKey(Date.now()), tomorrow=dayKey(calendarDay(1));
  return {day:key===today?'Oggi':key===tomorrow?'Domani':new Intl.DateTimeFormat('it-IT',{timeZone:data.timezone,day:'numeric',month:'short'}).format(when),time:new Intl.DateTimeFormat('it-IT',{timeZone:data.timezone,hour:'2-digit',minute:'2-digit'}).format(when)};
}
function badge(row){
  const pending=!row.status || row.status==='DA INVIARE';
  if(pending && String(row.note||'').startsWith('⚠'))return el('span','status-badge error','Da controllare');
  if(pending && row.simulation)return el('span','status-badge','Simulazione programmata');
  const s=row.status || 'DA INVIARE';
  const text={'IN PROGRAMMA':'In programma','ANNULLATO':'Annullato','ELIMINATO':'Eliminato','CANCELLATO':'Cancellato','SOSPESO':'Sospeso','DA INVIARE':'In programma','IN INVIO':'In invio','INVIATO':'Inviato','SIMULATO':'Simulato','DA VERIFICARE':'Da verificare','PARZIALE':'Parziale','ERRORE':'Errore','SCADUTO':'Scaduto','BLOCCATO':'Bloccato'}[s] || s;
  const cls=s==='DA VERIFICARE'?'uncertain':['INVIATO','SIMULATO'].includes(s)?'complete':['ERRORE','PARZIALE','SCADUTO','BLOCCATO'].includes(s)?'error':'';
  return el('span',`status-badge ${cls}`,text);
}
const isPending=r=>['','DA INVIARE','IN INVIO'].includes(r.status);
const isUncertain=r=>r.status==='DA VERIFICARE' || r.uncertain;
function avatar(to){
  const multiple=/[;\r\n]/.test(to), type=data?.contacts?.find(([name])=>name===to)?.[1];
  const group=type?type.startsWith('Gruppo'):/gruppo|equipe|catech|team/i.test(to);
  const a=el('span',`recipient-avatar ${multiple?'multi':group?'':'person'}`);
  if(multiple || group)a.append(icon('users'));else a.textContent=to.slice(0,2).toUpperCase();
  return a;
}
function render(){
  if(!data)return;
  $('#demo-banner').hidden=!data.demo;
  $('#mode-pill').textContent=data.demo?'Demo interattiva':data.dryRun?'Modalità prova':'Invio reale';
  $('#mode-pill').classList.toggle('real',!data.demo && !data.dryRun);
  $('#connection-title').textContent=data.demo?'Uno spazio da esplorare':data.stopping?'Worker in arresto':data.ready?'WhatsApp collegato':data.workerAlive?'Worker attivo':'Worker non rilevato';
  $('#connection-sub').textContent=data.demo?'Nessun account collegato':data.dryRun?'Prova · nessun invio':data.ready?'Pronto per i tuoi messaggi':'Controlla il servizio';
  $('#connection-dot').classList.toggle('idle',!data.ready);
  const pending=data.rows.filter(isPending), complete=data.rows.filter(r=>r.status===(data.dryRun || data.demo?'SIMULATO':'INVIATO')), uncertain=data.rows.filter(isUncertain);
  $('#stat-pending').textContent=pending.length;
  $('#stat-complete').textContent=complete.length;
  $('#stat-complete-label').textContent=data.dryRun || data.demo?'Simulati':'Completati';
  $('#stat-complete-sub').textContent=data.dryRun || data.demo?'Prove, senza invii reali':'Invii registrati dal worker';
  $('#stat-uncertain').textContent=uncertain.length;
  $('#stat-contacts').textContent=data.contacts.length;
  $('#nav-count').textContent=pending.length;
  $('#total-count').textContent=data.rows.length;
  $('#uncertain-dot').hidden=!uncertain.length;
  $('#timezone-label').textContent=data.timezone;
  $('#sheet-link').title=data.demo?'Il foglio è disponibile quando colleghi il progetto':'Apri il foglio Google collegato';
  $('#attention-card').hidden=!uncertain.length;
  $('#attention-text').textContent=`${uncertain.length===1?'Un messaggio aspetta':`${uncertain.length} messaggi aspettano`} una tua verifica. Controlla la chat e decidi come proseguire.`;
  const next=pending.filter(r=>Number.isFinite(r.when)).sort((a,b)=>a.when-b.when)[0];
  if(next){ const dt=dateInfo(next.when); $('#next-time').textContent=`${dt.day}, alle ${dt.time}`; $('#next-recipient').textContent=next.to; $('#next-text').textContent=next.text; $('#next-footer').textContent=data.demo || data.dryRun?'È una prova: nessun invio reale.':'Programmato. Puoi pensarci meno.'; }
  else{ $('#next-time').textContent='Hai spazio per nuove parole';$('#next-recipient').textContent='Il prossimo momento lo scegli tu.';$('#next-text').textContent='Programma un messaggio e ritrovalo qui, pronto per partire.';$('#next-footer').textContent='Il tuo tempo, ritrovato.'; }
  $('#next-detail').onclick=()=>next?showDetail(next):openCompose();
  renderView();
  $('#contacts-list').replaceChildren(...data.contacts.map(([name])=>{const o=el('option');o.value=name;return o;}));
}
function renderWeek(){
  const strip=$('#week-strip'); strip.replaceChildren();
  const all=el('button',`day day-all ${selectedDay===null?'active':''}`); all.append(icon('calendar'),el('span','','Tutti'));all.setAttribute('aria-pressed',String(selectedDay===null));all.onclick=()=>{selectedDay=null;renderWeek();renderList();};strip.append(all);
  for(let i=0;i<7;i++){
    const when=calendarDay(i),key=dayKey(when);
    const b=el('button',`day ${selectedDay===key?'active':''}`);b.setAttribute('aria-label',new Intl.DateTimeFormat('it-IT',{timeZone:data.timezone,dateStyle:'full'}).format(when));b.setAttribute('aria-pressed',String(selectedDay===key));
    b.append(el('span','day-name',i===0?'Oggi':new Intl.DateTimeFormat('it-IT',{timeZone:data.timezone,weekday:'short'}).format(when)),el('span','day-number',new Intl.DateTimeFormat('it-IT',{timeZone:data.timezone,day:'2-digit'}).format(when)));
    const mark=el('span','day-mark');mark.style.visibility=data.rows.some(r=>Number.isFinite(r.when)&&dayKey(r.when)===key)?'visible':'hidden';b.append(mark);b.onclick=()=>{selectedDay=selectedDay===key?null:key;renderWeek();renderList();};strip.append(b);
  }
}
function renderList(){
  if(!data)return;
  let rows=data.rows.filter(r=>view!=='history' || !isPending(r) || isUncertain(r));
  if(filter==='pending')rows=rows.filter(isPending);if(filter==='uncertain')rows=rows.filter(isUncertain);
  if(selectedDay)rows=rows.filter(r=>Number.isFinite(r.when)&&dayKey(r.when)===selectedDay);
  if(search)rows=rows.filter(r=>`${r.to} ${r.text}`.toLocaleLowerCase('it').includes(search));
  rows.sort((a,b)=>(isPending(b)?1:0)-(isPending(a)?1:0) || (view==='history'?-1:1)*((a.when||0)-(b.when||0)));
  const list=$('#message-list');list.replaceChildren();
  if(!rows.length){const e=el('div','empty');e.append(icon('calendar'),el('h3','','Un po’ di spazio libero.'),el('p','',search || selectedDay || filter!=='all'?'Non ci sono messaggi con questi filtri.':'Il prossimo messaggio inizia dalle tue parole.'));list.append(e);}
  for(const row of rows){
    const b=el('button','message-row');b.type='button';b.setAttribute('aria-label',`${row.to}, ${row.text.slice(0,60)}, ${row.status || 'In programma'}`);
    const cell=el('span','recipient-cell'),info=el('span','recipient-info');info.append(el('strong','',row.to),el('p','',row.text));cell.append(avatar(row.to),info);
    const dt=dateInfo(row.when),when=el('span','when-cell');when.append(el('strong','',dt.day),el('small','',dt.time));const arrow=el('span','row-arrow');arrow.append(icon('chevron-right'));
    b.append(cell,when,badge(row),arrow);b.onclick=()=>showDetail(row);list.append(b);
  }
  $('#list-count').textContent=`${rows.length} ${rows.length===1?'messaggio':'messaggi'} ${selectedDay?'nel giorno selezionato':'in questo spazio'}`;
  document.querySelectorAll('[data-filter]').forEach(b=>{b.classList.toggle('active',b.dataset.filter===filter);b.setAttribute('aria-selected',String(b.dataset.filter===filter));});
}
function renderView(){
  const names={agenda:'Agenda',history:'Attività',contacts:'Destinatari',settings:'Impostazioni'};
  $('#page-name').textContent=names[view];
  document.querySelectorAll('[data-view]').forEach(b=>{b.classList.toggle('active',b.dataset.view===view);b.setAttribute('aria-current',b.dataset.view===view?'page':'false');});
  const secondary=$('#secondary-view');const isList=['agenda','history'].includes(view);$('#agenda-layout').hidden=!isList;secondary.hidden=isList;
  $('#list-title').textContent=view==='history'?'La tua attività':'La tua agenda';
  $('#list-subtitle').textContent=view==='history'?'Le parole passate e quelle da verificare.':'Tutto pronto, senza fretta.';
  if(isList){
    $('#week-strip').hidden=view==='history';
    $('[data-filter="pending"]').hidden=view==='history';
    renderWeek();renderList();return;
  }
  secondary.replaceChildren();const panel=el('div','secondary-panel');secondary.append(panel);
  if(view==='contacts'){
    panel.append(el('h2','','Persone e gruppi, vicini.'));const grid=el('div','contacts-grid');panel.append(grid);
    if(!data.contacts.length)grid.append(el('p','','Aggiungi persone e alias nella scheda Rubrica del tuo foglio Google.'));
    for(const [name,type] of data.contacts){const button=el('button','contact-card');button.append(avatar(name));const info=el('span');info.append(el('strong','',name),el('small','',`${type} · Scrivi un messaggio`));button.append(info);button.onclick=()=>openCompose({to:name});grid.append(button);}
  }else{
    panel.append(el('h2','','Il tuo spazio, come lo vuoi tu.'));
    const settings=[['Modalità',data.demo?'Demo interattiva':data.dryRun?'Prova · nessun invio reale':'Invio reale','Il passaggio agli invii reali si effettua nella configurazione del worker.'],['Fuso orario',data.timezone,'Tutti gli orari sono interpretati in questo fuso, anche da un altro dispositivo.'],['Connessione',data.demo?'Nessun account collegato':data.stopping?'Worker in arresto':data.ready?'WhatsApp collegato':data.workerAlive?'Worker attivo':'Worker non rilevato','La dashboard legge lo stato del worker; non abbina il tuo numero.'],['Accesso','Privato, su questo computer','Su un server usa un tunnel SSH. La dashboard non è pubblicata su Internet.'],['Esiti incerti','Conferma per destinatario','Una conferma riguarda soltanto la persona indicata. Gli altri restano in coda.']];
    if(!data.demo)settings.push(['Ultimo ciclo concluso',data.lastCompleted?new Date(data.lastCompleted).toLocaleString('it-IT',{timeZone:data.timezone}):'Non ancora registrato','Il segnale di attività continua anche durante le elaborazioni lunghe.']);
    for(const [label,value,hint] of settings){const r=el('div','settings-row'),l=el('div');l.append(el('strong','',label),el('small','',hint));r.append(l,el('span','settings-value',value));panel.append(r);}
  }
}
let generation=0;
async function refresh(showNotice=false){
  const token=++generation;
  $('#refresh').disabled=true;
  try{const next=await api('/api/state');if(token!==generation)return;data=next;render();if(showNotice)toast('Agenda aggiornata. Tutto al suo posto.');}
  catch(e){if(token===generation && !$('#login-dialog').open){toast(e.message);if(!data){const empty=el('div','empty');empty.append(icon('alert'),el('h3','','La tua agenda non è disponibile.'),el('p','',e.message));$('#message-list').replaceChildren(empty);}}}
  finally{if(token===generation)$('#refresh').disabled=false;}
}
function openCompose(copy={}){
  if(!data)return;
  composingId=crypto.randomUUID();$('#compose-form').reset();$('#recipient').value=String(copy.to || '').split(/[;\r\n]+/).map(x=>x.trim()).filter(Boolean).join('; ');$('#message-text').value=copy.text || '';$('#compose-error').hidden=true;
  let later=Date.now()+3600000;
  // Skip repeated local minutes during the autumn clock change.
  const wall=new Intl.DateTimeFormat('it-IT',{timeZone:data.timezone,dateStyle:'short',timeStyle:'short'});
  for(let i=0;i<180;i++){
    const label=wall.format(later);
    if(![-3600000,3600000].some(offset=>wall.format(later+offset)===label))break;
    later+=60000;
  }
  $('#send-date').value=dayKey(later);$('#send-time').value=dateInfo(later).time;
  $('#compose-mode').textContent=data.demo?'Demo interattiva: questo messaggio resterà nella demo.':data.dryRun?'Modalità prova: il messaggio verrà soltanto simulato.':'Invio reale: il messaggio partirà dal tuo numero WhatsApp.';
  $('#compose-mode').classList.toggle('real',!data.demo&&!data.dryRun);$('#compose-timezone').textContent=`Orario nel fuso ${data.timezone}`;
  updatePreview();$('#compose-dialog').showModal();
}
function updatePreview(){$('#chat-preview-text').textContent=$('#message-text').value || 'Le tue parole compariranno qui.';$('#char-count').textContent=$('#message-text').value.length;$('#chat-preview-time').firstChild.textContent=($('#send-time').value || '—')+' ';}
function showDetail(row){
  currentMessage=row;const host=$('#detail-body');host.replaceChildren();
  const summary=el('div','detail-summary');summary.append(el('h3','',row.to),badge(row));host.append(summary);
  const dt=dateInfo(row.when);host.append(el('p','detail-meta',`${dt.day}, alle ${dt.time} · ${data.timezone}`),el('div','detail-message',row.text));
  if(row.status==='DA VERIFICARE' && row.uncertain && row.decisionCode){
    const box=el('section','verification');box.append(el('h3','',`È arrivato a ${row.uncertain}?`),el('p','',`Controlla la conversazione WhatsApp con ${row.uncertain}. La tua conferma riguarda solo questo destinatario. Dopo la verifica, Ritmo potrà proseguire con gli altri.`));
    const statuses=el('div','recipient-statuses');
    for(const name of row.to.split(/[;\n]/).map(s=>s.trim()).filter(Boolean)){const line=el('div','recipient-status');line.append(el('span','',name),el('small','',row.delivered.includes(name)?'Invio registrato':name===row.uncertain?'Esito incerto':'Ancora da tentare'));statuses.append(line);}
    box.append(statuses,el('p','','Un messaggio senza conferma può ancora arrivare in ritardo. Se hai dubbi, lascia tutto in attesa.'));
    const buttons=el('div','decision-options');
    for(const [decision,text,cls] of [['RICEVUTO',`Sì, è arrivato a ${row.uncertain}`,'primary'],['NON RICEVUTO','Non è arrivato: autorizzo un nuovo tentativo','decision-no']]){
      const b=el('button',`button ${cls}`,text);b.type='button';b.onclick=async()=>{buttons.querySelectorAll('button').forEach(x=>x.disabled=true);try{await post(`/api/messages/${row.id}/decision`,{decision,code:row.decisionCode});$('#detail-dialog').close();toast(data.demo?'Decisione registrata nella demo.':'Decisione registrata. Il worker la leggerà al prossimo controllo.');await refresh();}catch(e){toast(e.message);buttons.querySelectorAll('button').forEach(x=>x.disabled=false);}};buttons.append(b);
    }
    box.append(buttons);host.append(box);
  }
  if(row.note)host.append(el('p','detail-note',row.note));
  if(['ERRORE','PARZIALE'].includes(row.status) && !row.uncertain){const retry=el('button','button quiet','Rimetti in programma i destinatari mancanti');retry.onclick=async()=>{if(retry.disabled)return;retry.disabled=true;try{await post(`/api/messages/${row.id}/retry`,{});$('#detail-dialog').close();toast('Messaggio rimesso in programma.');await refresh();}catch(e){toast(e.message);retry.disabled=false;}};host.append(retry);}
  const complex = row.poll || row.pollError || /^(file|poll)-/.test(row.id) || /^ALLEGATO:/i.test(row.action||'');
  $('#duplicate-message').disabled=Boolean(complex || row.uncertain) || row.status==='IN INVIO';
  $('#duplicate-message').title=complex?'Ricrea il sondaggio o ricarica il file dal pannello cloud.':row.uncertain?'Risolvi prima l’esito incerto':'';
  if(!$('#detail-dialog').open)$('#detail-dialog').showModal();
}
document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>{view=b.dataset.view;selectedDay=null;filter='all';renderView();});
document.querySelectorAll('[data-filter]').forEach(b=>b.onclick=()=>{filter=b.dataset.filter;renderList();});
document.querySelectorAll('[data-filter]').forEach(button=>button.addEventListener('keydown',event=>{
  const buttons=[...document.querySelectorAll('[data-filter]:not([hidden])')],index=buttons.indexOf(button);
  let target;
  if(event.key==='ArrowRight')target=(index+1)%buttons.length;
  else if(event.key==='ArrowLeft')target=(index+buttons.length-1)%buttons.length;
  else if(event.key==='Home')target=0;
  else if(event.key==='End')target=buttons.length-1;
  if(target!==undefined){event.preventDefault();buttons[target].focus();buttons[target].click();}
}));
document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>document.getElementById(b.dataset.close).close());
$('#new-message').onclick=()=>openCompose();$('#refresh').onclick=()=>refresh(true);
$('#search-toggle').onclick=()=>{$('#search-box').hidden=!$('#search-box').hidden;if(!$('#search-box').hidden)$('#search').focus();else{search=$('#search').value='';renderList();}};
$('#search').oninput=e=>{search=e.target.value.toLocaleLowerCase('it').trim();renderList();};
$('#sheet-link').onclick=()=>data?.sheetUrl?window.open(data.sheetUrl,'_blank','noopener,noreferrer'):toast('Nella demo il foglio Google non è collegato.');
$('#show-uncertain').onclick=()=>{search=$('#search').value='';view='agenda';filter='uncertain';selectedDay=null;renderView();$('#message-list').scrollIntoView({behavior:'smooth',block:'center'});};
$('#duplicate-message').onclick=()=>{const row=currentMessage;$('#detail-dialog').close();openCompose(row);};
$('#message-text').oninput=updatePreview;$('#send-time').oninput=updatePreview;
$('#compose-form').onsubmit=async e=>{
  e.preventDefault();const b=$('#save-message');b.disabled=true;$('#compose-error').hidden=true;
  const parts=$('#send-date').value.split('-');const date=`${parts[2]}/${parts[1]}/${parts[0]} ${$('#send-time').value}`;
  try{await post('/api/messages',{date,to:$('#recipient').value.trim(),text:$('#message-text').value,id:composingId});$('#compose-dialog').close();toast(data.demo?'Aggiunto alla demo. Nessun invio reale.':'Messaggio aggiunto alla tua agenda.');selectedDay=null;view='agenda';filter='all';await refresh();}
  catch(error){$('#compose-error').textContent=error.message;$('#compose-error').hidden=false;}finally{b.disabled=false;}
};
$('#login-form').onsubmit=async e=>{e.preventDefault();accessToken=$('#access-token').value.trim();try{data=await api('/api/state');sessionStorage.setItem('ritmo-token',accessToken);$('#login-error').hidden=true;$('#login-dialog').close();$('#access-token').value='';render();}catch(error){$('#login-error').hidden=false;$('#login-error').textContent=error.message;}};
$('#login-dialog').addEventListener('cancel',e=>{if(!data)e.preventDefault();});
try{const info=await (await fetch('/api/info')).json();if(info.requiresToken && !accessToken)$('#login-dialog').showModal();else await refresh();}catch(e){toast(`Impossibile collegarsi alla dashboard: ${e.message}`);}
setInterval(()=>{if(!data?.demo && !document.hidden && !$('#login-dialog').open && !$('#detail-dialog').open)refresh();},30000);
