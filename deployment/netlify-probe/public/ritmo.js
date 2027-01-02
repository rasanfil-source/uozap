const $=id=>document.getElementById(id);let state,refreshTimer;
let generation=0, changing=false, notice='', readError='';
function displayAlerts(){
  $('alert').textContent=[notice,readError].filter(Boolean).join(' ');
  $('alert').hidden=!$('alert').textContent;
}
function alertMessage(text){notice=text;displayAlerts();}
async function api(data) {
  const r=await fetch('/.netlify/functions/ritmo-api',{
    method:data?'POST':'GET',headers:data?{'content-type':'application/json'}:{},
    body:data?JSON.stringify(data):undefined,cache:'no-store',signal:AbortSignal.timeout(35000)
  });
  if(r.status===409){
    const conflict=await r.json();
    if(conflict.code==='NOT_APPENDED')throw Object.assign(Error('Riga non registrata. Puoi riprovare.'),{rejected:true});
    throw Object.assign(Error(conflict.error),{duplicate:conflict.code==='DUPLICATE_REQUEST',rejected:conflict.code!=='DUPLICATE_REQUEST'});
  }
  if(r.status===400){
    const message=data?.action==='save-list'
      ?'Controlla nome e numeri internazionali della lista. Verifica nomi duplicati e limiti delle liste.'
      :'Controlla che l’orario sia futuro e verifica destinatari e allegato.';
    throw Object.assign(Error(message),{rejected:true});
  }
  if(!r.ok)throw Error(r.status===404?'Percorso non disponibile. Verifica indirizzo e accesso a Netlify.':
    [401,403].includes(r.status)?'Accedi a Netlify con il tuo account, poi ricarica questa pagina.':
    'Servizio non disponibile. Prima di ripetere una modifica, controlla il foglio.');
  return r.json();
}
function formatDate(value){if(typeof value!=='number')return String(value??'').replace(/^(\d{4})-(\d{2})-(\d{2})[T ]/,'$3/$2/$1 ');const d=new Date(Date.UTC(1899,11,30)+Math.round(value*86400000));return new Intl.DateTimeFormat('it-IT',{dateStyle:'short',timeStyle:'short',timeZone:'UTC'}).format(d);}
function showEconomy(data){
  const g=data.economy;
  const migrated=Number.isInteger(data.listSheet);
  listButton.hidden=migrated;
  migrateButton.hidden=migrated||!data.lists?.length;
  listLink.hidden=!migrated;
  if(migrated)listLink.href='https://docs.google.com/spreadsheets/d/'+encodeURIComponent(data.sheetId)+'/edit#gid='+data.listSheet;
  $('restart-auto').hidden=!(g?.stop||g?.isolated?.length)||!!g?.phase;
  const lines=[];
  if(data.alarm)lines.push(data.alarm.lastWake?'Ultimo segnale da Apps Script '+new Date(data.alarm.lastWake).toLocaleString('it-IT',{timeZone:'Europe/Rome'}):'Nessun segnale recente registrato da Apps Script.');
  if(data.alarm && !data.alarm.configured)lines.push(data.alarm.safetyMinutes>1
    ? 'Sveglia non configurata. Il controllo periodico è ogni '+data.alarm.safetyMinutes+' minuti.'
    : 'Collegamento alla sveglia incompleto sul motore.');
  if(data.sheetError)lines.push('Foglio irraggiungibile. Conteggi non disponibili.');
  if(data.health?.status==='error' && !g?.failures)lines.push('Ultima verifica WhatsApp non riuscita.');
  if(!g)lines.push('Protezione automatica non verificata su questo motore.');
  else {
    if(g.stop)lines.push('Programmazione sospesa per protezione. Correggi il problema prima di riattivarla.');
    else if(g.phase)lines.push(g.phase==='running'?'Elaborazione in corso':'Avvio in attesa');
    else if(g.next>Date.now())lines.push('Prossimo controllo '+new Date(g.next).toLocaleString('it-IT',{timeZone:'Europe/Rome'}));
    for(const retry of g.waiting||[])lines.push('Riga '+retry.row+(retry.count>3?' · IN INVIO bloccato. Verifica ogni 30 minuti, prossima alle ':' · tentativo '+retry.count+' di 3 alle ')+new Date(retry.next).toLocaleTimeString('it-IT',{timeZone:'Europe/Rome'}));
    if(g.isolated?.length)lines.push('Tentativi esauriti per le righe '+g.isolated.join(', ')+'. Le altre restano attive. Controlla il foglio prima di riattivare.');
    if(g.reason==='PRENOTAZIONE_FOGLIO')lines.push('Scrittura di IN INVIO non confermata. Controlla la riga e i tentativi prima di riprogrammare.');
    if(g.reason==='NOTA_FOGLIO')lines.push('Annotazione non salvata. Controlla i dati della riga.');
    if(g.reason==='ESITO_FOGLIO')lines.push('Esito salvato nel registro. Verifica la consegna prima di riprogrammare.');
    if(g.reason==='RIGHE_INVARIATE')lines.push('Nessun avanzamento sul foglio. Controlla Stato, Esito e Azione.');
    if(g.reason && g.failures)lines.push(g.reason+' · '+g.failures+' tentativi falliti');
    if(g.elapsed)lines.push('Ultimo lavoro automatico: '+(g.elapsed/1000).toFixed(1)+' s · circa '+(g.elapsed/360000).toFixed(4)+' crediti a 1 GB (solo elaborazione)');
  }
  const late=data.rows.flatMap((v,i)=>statusOf(v)==='SCADUTO'?[i+2]:[]);
  if(late.length)lines.push('Orario superato per le righe '+late.join(', ')+'. Nessun nuovo invio automatico. Controlla Esito e riprogramma solo i destinatari mancanti.');
  $('economy').textContent=lines.join(' · ');
  if(data.sheetError){$('pending').textContent='—';$('sent').textContent='—';$('empty').hidden=true;}
  if(g?.stop){
    $('mode').textContent='Blocco automatico';
    $('pause').disabled=data.settings.paused;
    $('clock').textContent='Controlli sospesi';
  } else if(g?.next>Date.now() && !lateClock(data)) $('clock').textContent=g.phase?'Lavoro prenotato':'Attesa programmata';
}
$('restart-auto').onclick=()=>{if((state?.economy?.stop||state?.economy?.isolated?.length) && confirm('Riattivare i controlli? Se la programmazione è attiva, i messaggi in scadenza potranno essere elaborati.'))action({action:'reset-auto'},$('restart-auto'));};
const statusOf=v=>String(v[3]??'').trim().toUpperCase();
function lateClock(data){
  const interval=data.alarm?.safetyMinutes || (data.alarm?.configured ? 30 : 1);
  const gate=data.economy;
  if(gate?.reason && !gate.phase && gate.next>Date.now() && gate.next-Date.now()<=1800000)return false;
  return !data.settings.paused && !data.economy?.stop &&
    (!data.clock?.at || Date.now()-data.clock.at>(2*interval+(interval===1?1:5))*60000);
}
function render(data){state=data;$('compose').disabled=false;const cfg=data.settings;$('sheet').href=`https://docs.google.com/spreadsheets/d/${encodeURIComponent(data.sheetId)}/edit`;$('pending').textContent=data.queue?.count ?? data.rows.filter(v=>v.slice(0,3).some(x=>String(x??'').trim())&&['','DA INVIARE','IN INVIO'].includes(statusOf(v))).length;$('sent').textContent=data.rows.filter(v=>['INVIATO','SIMULATO'].includes(statusOf(v))).length;$('mode').textContent=cfg.paused?'In pausa':cfg.dryRun?'Simulazione attiva':'Invii automatici';const last=data.clock?.at;$('clock').textContent=last?`Ultimo controllo: ${new Intl.DateTimeFormat('it-IT',{timeStyle:'short',timeZone:'Europe/Rome'}).format(last)}`:'Timer non ancora verificato';if(lateClock(data))$('clock').textContent='Ultimo controllo in ritardo. Verifica il timer.';$('delivery').value=cfg.dryRun?'simulation':'live';$('pause').disabled=false;$('pause').textContent=cfg.paused?'Riprendi programmazione':'Metti in pausa';$('health').textContent=data.health?.at && Date.now()-data.health.at>=86400000?'Verifica WhatsApp da aggiornare. Ultimo esito registrato · '+(data.health.message||'sconosciuto'):data.health?.message||'Nessuna verifica recente';renderRows(data);renderConnection(data);
}
let parseDate, page=0;
const pageSize=40;
const paging=document.createElement('div');
paging.className='section-head';
const previousPage=document.createElement('button'),nextPage=document.createElement('button'),counter=document.createElement('span');
previousPage.textContent='Precedenti';nextPage.textContent='Successivi';
previousPage.className=nextPage.className='subtle';
previousPage.onclick=()=>{page--;renderRows(state)};
nextPage.onclick=()=>{page++;renderRows(state)};
counter.setAttribute('aria-live','polite');
paging.append(previousPage,counter,nextPage);
$('messaggi').append(paging);
function renderRows(data){
  const all=data.rows.filter(v=>v[0]||v[1]||v[2]).map(v=>({
    v,active:['','DA INVIARE','IN INVIO','DA VERIFICARE'].includes(statusOf(v)),
    when:parseDate(v[0],'Europe/Rome')??0
  }));
  all.sort((a,b)=>Number(b.active)-Number(a.active)||(a.active?a.when-b.when:b.when-a.when));
  const pages=Math.max(1,Math.ceil(all.length/pageSize));
  page=Math.max(0,Math.min(page,pages-1));
  paging.hidden=pages<=1;previousPage.disabled=page===0;nextPage.disabled=page===pages-1;
  counter.textContent='Pagina '+(page+1)+' di '+pages;
  $('rows').textContent='';
  const rows=all.slice(page*pageSize,(page+1)*pageSize).map(item=>item.v);
  $('empty').hidden=rows.length>0;
  for(const v of rows){const tr=document.createElement('tr');let message=v[2]??'';if(v[7])try{message=`Sondaggio: ${JSON.parse(v[7]).name}`;}catch{}for(const text of [formatDate(v[0]),v[1],message]){const td=document.createElement('td'),span=document.createElement('span');span.textContent=text??'';span.className='preview';span.title=text??'';td.append(span);tr.append(td);}const td=document.createElement('td'),badge=document.createElement('span');const raw=statusOf(v);
      const pending=!raw || raw==='DA INVIARE';
      const status=pending && (Number.isInteger(v[0]) || String(v[4]||'').startsWith('⚠'))?'DA CONTROLLARE':
        pending && /^(?:file-|poll-)?[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}-sim$/i.test(v[5])?'SIMULAZIONE PROGRAMMATA':
        raw||'IN PROGRAMMA';badge.className='badge '+(status==='INVIATO'?'ok':/ERRORE|BLOCCATO|DA VERIFICARE|DA CONTROLLARE/.test(status)?'error':/SCADUTO|PARZIALE|SIMULATO/.test(status)?'warn':'');badge.textContent=status;badge.title=v[4]||'';td.append(badge);
      if(['DA VERIFICARE','PARZIALE','ERRORE'].includes(raw))
        import('./app/review.js').then(({reviewButtons})=>reviewButtons(td,v,data.settingsVersion,api,()=>refresh()));
        if(v[4]){
          const details=document.createElement('details'), summary=document.createElement('summary');
          summary.textContent='Esito';
          details.append(summary,document.createTextNode(String(v[4])));
          td.append(details);
        }
        tr.append(td);$('rows').append(tr);}
}
let qrTimer;
function renderConnection(data){
  clearTimeout(qrTimer);
  const p=data.pairing||{};
  const g=data.economy||{};
  const staleSuccess=['connected','restored'].includes(p.status) &&
    ((data.health?.status==='error' && data.health.at>=p.at) ||
    (g.failures && g.at>=p.at && /WHATSAPP|SESSIONE|QR/.test(g.reason||'')));
  const qr=$('qr');
  qr.hidden=true;
  qr.removeAttribute('src');
  const stamp=p.at?' · '+new Date(p.at).toLocaleString('it-IT',{timeZone:'Europe/Rome'}):'';
  const descriptions={
    scan:'Scansiona questo QR da WhatsApp → Dispositivi collegati.',
    connecting:'Collegamento in corso…',
    restored:'Ultima verifica riuscita',
    connected:'Ultimo collegamento riuscito',
    failed:'Collegamento non riuscito. Se hai rimosso il dispositivo, scegli Collega dispositivo.',
    'paired-reconnect-required':'Abbinamento salvato. Premi Verifica collegamento.',
    'awaiting-refresh':'Attendo un nuovo codice QR…'
  };
  const label=$('pairing-status');
  label.textContent=staleSuccess?'Ultima connessione non riuscita. Verifica WhatsApp.':
    (descriptions[p.status]||'Nessuna verifica recente.')+stamp;
  if(p.image && p.expiresAt>Date.now()){
    qr.src=p.image;
    qr.hidden=false;
    qrTimer=setTimeout(()=>{
      qr.hidden=true;
      qr.removeAttribute('src');
      label.textContent='Codice scaduto. Attendo un nuovo QR…';
    },Math.min(25000,p.expiresAt-Date.now()));
  }
}
async function refresh(recentPairing){
  if(changing)return;
  const token=++generation;
  try{
    const data=await api();
    parseDate ??= (await import('./app/scheduler-utils.js')).parseSheetDate;
    if(token!==generation)return;
    $('delivery').disabled=false;
    if(recentPairing?.at>(data.pairing?.at??0))data.pairing=recentPairing;
    render(data);showEconomy(data);
    readError='';displayAlerts();
  }catch(e){
    if(token!==generation)return;
    readError=e.message;displayAlerts();
    $('mode').textContent='Stato da verificare';
    $('pause').disabled=$('delivery').disabled=true;
  }
}
async function configure(change){
  if(changing || !state)return;
  changing=true;
  ++generation;
  $('pause').disabled=$('delivery').disabled=true;
  $('mode').textContent='Verifica in corso…';
  let writing=false;
  try{
    const live=change.dryRun===false || (change.paused===false && !state.settings.dryRun);
    let queue;
    if(live){
      const current=await api();
      if(current.settingsVersion!==state.settingsVersion || !current.queue)
        throw Error('Coda non disponibile o impostazioni cambiate. Verifica il pannello.');
      queue=current.queue.version;
      const prompt=change.paused===false?'Riprendere gli invii reali? I messaggi ancora validi possono partire subito.':
        'Passare alla modalità reale? La programmazione resterà in pausa. Le righe di prova senza ID resteranno simulate.';
      if(!confirm(prompt+' Righe in attesa o in corso: '+current.queue.count+'. Orario raggiunto o da verificare: '+current.queue.due+'. Righe manuali senza ID: '+current.queue.manual+'.'))return;
    }
    writing=true;
    const result=await api({action:'settings',version:state.settingsVersion,queue,...change});
    alertMessage(result.alarmOk===false?'Impostazioni salvate. Sveglia non confermata.':'');
  }catch(e){alertMessage((writing?'Modifica non confermata. ':'')+e.message);}
  finally{changing=false;await refresh();}
}
async function action(data,button){button.disabled=true;try{const result=await api(data);alertMessage(result.alarmOk===false?'Modifica salvata, sveglia non confermata.':'');await refresh();return true;}catch(e){alertMessage(e.message);}finally{button.disabled=false;}}
$('refresh').onclick=refresh;
$('compose').onclick=()=>{const date=new Date(Date.now()+5*60000);const p=Object.fromEntries(new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(date).map(x=>[x.type,x.value]));$('date').value=`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;$('compose-mode').textContent=state?.settings.dryRun?'Modalità simulazione: questa riga non invierà messaggi.':'Il messaggio sarà inviato dal tuo WhatsApp all’orario indicato.';$('composer').showModal();};
$('close').onclick=()=>$('composer').close();
$('pause').onclick=()=>state&&configure({paused:!state.settings.paused});
$('delivery').onchange=()=>state&&configure({dryRun:$('delivery').value!=='live'});
for(const name of ['pair','restore'])$(name).onclick=async()=>{
  if(name==='pair' && !confirm('Generare un nuovo QR? Dopo la scansione il nuovo dispositivo sostituirà il collegamento salvato.'))return;
  const buttons=[$('pair'),$('restore')];
  const before=state?.pairing?.at || 0;
  const beforeHealth=state?.health?.at || 0;
  buttons.forEach(b=>b.disabled=true);
  clearInterval(refreshTimer);
  $('qr').hidden=true;
  $('pairing-status').textContent='Richiesta avviata. Attendo il risultato…';
  try {
    await api({action:name});
    const until=Date.now()+(name==='pair'?105000:40000);
    while(Date.now()<until){
      await new Promise(resolve=>setTimeout(resolve,3000));
      if(document.hidden && Date.now()<until)continue;
      const result=await api({action:'pair-status'});
      if((state?.pairing?.at||0)>result.pairing?.at)continue;
      const fresh=result.pairing?.at>before;
      const failed=result.health?.status==='error' && result.health.at>beforeHealth;
      if(!fresh && !failed)continue;
      if(failed && !fresh){
        $('health').textContent=result.health.message;
        $('pairing-status').textContent='Verifica non riuscita. Controlla il motivo indicato sopra.';
        return;
      }
      if(state)Object.assign(state,result);
      renderConnection({...state,...result});
      if(result.health?.message)$('health').textContent=result.health.message;
      if(failed || ['connected','restored','failed','paired-reconnect-required'].includes(result.pairing?.status)){await refresh(result.pairing);return;}
    }
    $('pairing-status').textContent='Tempo scaduto. Verifica lo stato prima di riprovare.';
  }catch(e){$('pairing-status').textContent=e.message;}
  finally{
    buttons.forEach(b=>b.disabled=false);
    refreshTimer=setInterval(()=>{if(!document.hidden)refresh();},180000);
  }
};
const listPicker = document.createElement('select');
listPicker.setAttribute('aria-label', 'Lista di distribuzione');
$('recipient').after(listPicker);
listPicker.onchange = () => { $('recipient').required = !listPicker.value; $('recipient').disabled = Boolean(listPicker.value); };
const fileInput = document.createElement('input');
fileInput.type = 'file';
fileInput.accept = '.jpg,.jpeg,.png,.pdf,.doc,.docx';
fileInput.setAttribute('aria-label', 'Allegato facoltativo, massimo 4 MB');
$('text').after(fileInput);
$('text').required = false;
const pollMode = $('poll-mode');
const pollOptions = $('poll-options');
const textLabel = document.querySelector('label[for="text"]');
const pollOption1 = $('poll-option-1');
const pollOption2 = $('poll-option-2');
function syncMessageType() {
  const active = pollMode.checked;
  $('text').maxLength = active ? 255 : 4000;
  $('text').required = active;
  pollOptions.hidden = !active;
  if (active) fileInput.value='';
  fileInput.hidden = active;
  textLabel.textContent = active ? 'Domanda del sondaggio' : 'Il tuo messaggio';
  $('text').placeholder = active ? 'Scrivi la domanda…' : 'Scrivi quello che vuoi far arrivare…';
  pollOption1.required = active;
  pollOption2.required = active;
}
pollMode.addEventListener('change', syncMessageType);
syncMessageType();
const listButton = document.createElement('button');
listButton.className = 'subtle';
listButton.textContent = 'Importa lista';
$('compose').after(listButton);
const importDialog = document.createElement('dialog');
importDialog.innerHTML = '<form><h2>Importa lista di distribuzione</h2><label for="list-name">Nome lista</label><input id="list-name" required maxlength="60"><label for="list-numbers">Massimo 256 numeri con prefisso internazionale, uno per riga</label><textarea id="list-numbers" rows="8" required></textarea><p class="hint">Salvare lo stesso nome sostituisce la lista per i nuovi messaggi.</p><button class="primary">Salva lista</button><button type="button" class="subtle">Chiudi</button><p role="status"></p></form>';
document.body.append(importDialog);
const removeList=document.createElement('button');
removeList.type='button';removeList.className='subtle';removeList.textContent='Elimina lista salvata';
const oldLists=document.createElement('select');
oldLists.setAttribute('aria-label','Lista da eliminare');
importDialog.querySelector('form').append(oldLists,removeList);
listButton.onclick=async()=>{
  oldLists.hidden=removeList.hidden=true;
  oldLists.replaceChildren();
  importDialog.querySelector('[role=status]').textContent='';
  importDialog.showModal();
  if(!state?.lists?.length)return;
  try {
    const {catalog}=await api({action:'catalog'});
    for(const entry of catalog){
      const option=new Option(entry.name,entry.name);option.dataset.revision=entry.revision;oldLists.add(option);
    }
    oldLists.hidden=removeList.hidden=!catalog.length;
  }catch(error){importDialog.querySelector('[role=status]').textContent=error.message}
};
removeList.onclick=async()=>{
  const entry=oldLists.selectedOptions[0];
  if(!entry || !confirm('Eliminare la lista «'+entry.value+'»? Le programmazioni già salvate resteranno invariate.'))return;
  removeList.disabled=true;
  try{
    await api({action:'delete-list',name:entry.value,revision:entry.dataset.revision});
    importDialog.close();await refresh();alertMessage('Lista eliminata.');
  }catch(error){importDialog.querySelector('[role=status]').textContent=error.message}
  finally{removeList.disabled=false}
};
importDialog.querySelector('[type=button]').onclick = () => importDialog.close();
importDialog.querySelector('form').onsubmit = async event => {
  event.preventDefault();
  const submit = importDialog.querySelector('.primary');
  const status = importDialog.querySelector('[role=status]');
  submit.disabled = true;
  try {
    await api({action:'save-list', name:$('list-name').value, recipients:$('list-numbers').value});
    importDialog.querySelector('form').reset();
    status.textContent='';
    importDialog.close();
    await refresh();
    alertMessage('Lista salvata.');
  } catch (error) { status.textContent = error.message; }
  finally { submit.disabled = false; }
};
const migrateButton=document.createElement('button');
migrateButton.textContent='Trasferisci le liste nel foglio';
migrateButton.hidden=true;
const listLink=document.createElement('a');
listLink.textContent='Gestisci liste in Google Sheets';
listLink.hidden=true;
listLink.target='_blank';
listLink.rel='noopener';
listButton.after(migrateButton,listLink);
migrateButton.onclick=async()=>{
  if(!confirm('Copiare tutte le liste nel foglio Liste? Chi ha accesso al file potrà vedere i numeri. Le programmazioni esistenti resteranno invariate.'))return;
  migrateButton.disabled=true;
  try{
    const result=await api({action:'migrate-list'});
    await refresh();
    alertMessage('Liste trasferite e verificate: '+result.count+' contatti.');
  }catch(e){alertMessage(e.message)}
  finally{migrateButton.disabled=false}
};
let catalog=[];
const openComposer = $('compose').onclick;
let composerSimulation, composerVersion;
let draftId, uncertainDraft;
// Keep only an opaque request ID in this tab, never message data.
function rememberDraft(id){
  uncertainDraft=id;
  try {
    if(id)sessionStorage.setItem('ritmo-pending-add',id);
    else sessionStorage.removeItem('ritmo-pending-add');
  } catch {}
}
try { uncertainDraft=sessionStorage.getItem('ritmo-pending-add'); } catch {}
$('message-form').addEventListener('input',()=>{draftId=crypto.randomUUID();});
$('compose').onclick = async () => {
  if (!state || $('save').disabled) return;
  catalog=[];
  if(Number.isInteger(state.listSheet)||state.lists?.length){
    $('compose').disabled=true;
    try{
      const data=await api({action:'catalog'});
      catalog=data.catalog;
      if(data.excluded?.length)alertMessage('Liste escluse per dati non validi: '+data.excluded.join(', ')+'. Controlla la scheda Liste.');
    }
    catch(e){alertMessage('Liste non disponibili. '+e.message);}
    finally{$('compose').disabled=false;}
  }
  draftId=crypto.randomUUID();
  composerSimulation = state.settings.dryRun;
  composerVersion = state.settingsVersion;
  listPicker.textContent='';listPicker.append(new Option('Destinatari manuali', ''),
    ...catalog.map(item=>new Option(item.name+' · '+item.count+'/256',item.name)));
  listPicker.onchange();
  openComposer();
};
$('message-form').onsubmit = async event => {
  event.preventDefault();
  const button = $('save');
  if(button.disabled)return;
  const file = fileInput.files[0];
  const text = $('text').value;
  const isPoll = pollMode.checked;
  const options = [pollOption1.value.trim(), pollOption2.value.trim()];
  if(isPoll && (!text.trim() || text.trim().length>255)){
    $('text').setCustomValidity('La domanda deve contenere da 1 a 255 caratteri.');
    $('text').reportValidity();
    $('text').setCustomValidity('');
    return;
  }
  if ((isPoll && (file || !options.every(Boolean) || options[0].toLocaleLowerCase() === options[1].toLocaleLowerCase()))
      || (!isPoll && !file && !text.trim()) || file?.size > 4_000_000) {
    $('text').setCustomValidity(isPoll ? 'Inserisci la domanda e due opzioni diverse. I sondaggi non hanno allegati.' : 'Inserisci testo o scegli un allegato di massimo 4 MB.');
    $('text').reportValidity();
    $('text').setCustomValidity('');
    return;
  }
  button.disabled = true;
  const requestId=draftId;
  const draft={action:'add',requestId,date:$('date').value.replace('T',' '),to:$('recipient').value,
    list:listPicker.value,revision:catalog.find(item=>item.name===listPicker.value)?.revision,
    settingsVersion:composerVersion,simulation:composerSimulation,text,poll:isPoll?{values:options}:undefined};
  try {
    let attachment;
    if (file) {
      const encoded = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result.split(',')[1]);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      attachment = { name:file.name, type:file.type, base64:encoded };
    }
    if(draftId!==requestId || !$('composer').open)return;
    const [{duplicate,listDuplicate},latest]=await Promise.all([import('./app/model.js'),api()]);
    if(latest.sheetError || !Array.isArray(latest.rows))throw Error('Coda non disponibile. Nessuna nuova richiesta inviata.');
    draft.attachment=attachment;
    const exists=draft.list ? await listDuplicate(latest.rows,draft) : duplicate(latest.rows,draft);
    if(attachment && !exists){
      const files=latest.rows;
      const plain={...draft,compareFiles:true};
      if((draft.list?await listDuplicate(files,plain):duplicate(files,plain)) &&
        !confirm('È già previsto un allegato per gli stessi destinatari e orario. Hai verificato che il file è diverso?'))return;
    }
    if(exists)throw Error('Messaggio già presente per questo orario e questi destinatari. Controlla il foglio.');
    if(draftId!==requestId || !$('composer').open)return;
    if(uncertainDraft && uncertainDraft!==requestId){
      const recorded=latest.rows.some(row=>String(row[5]||'').replace(/^(file-|poll-)/,'').replace(/-sim$/,'')===uncertainDraft);
      if(!confirm((recorded?'La programmazione precedente risulta salvata.':'Il salvataggio precedente è ancora incerto.')+
        ' Hai controllato il foglio e vuoi creare una programmazione distinta?'))return;
    }
    rememberDraft(requestId);
    let saved;
    try {
      saved=await api(draft);
      if(saved?.ok!==true)throw Error('Salvataggio non confermato.');
    } catch (error) {
      if(error.duplicate && draftId===requestId){
        if(confirm('Verifica il foglio. La richiesta precedente potrebbe ancora comparire. Preparare una nuova richiesta con rischio di duplicazione?'))draftId=crypto.randomUUID();
        throw error;
      }
      if(error.rejected)rememberDraft(null);
      else throw Error('Salvataggio non confermato. Controlla il foglio prima di riprovare.');
      throw error;
    }
    rememberDraft(null);
    $('composer').close();
    $('message-form').reset();
    syncMessageType();
    alertMessage(saved.alarmOk===false?'Messaggio salvato, sveglia non confermata. Non reinserirlo. Verifica il timer.':'Messaggio aggiunto alla programmazione.');
    await refresh();
  } catch (error) {
    $('compose-mode').textContent=error.message;
    alertMessage(error.message);
  } finally { button.disabled = false; }
};
refresh();refreshTimer=setInterval(()=>{if(!document.hidden)refresh();},180000);
