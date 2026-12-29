const $=id=>document.getElementById(id);let state,refreshTimer;
function alertMessage(text){$('alert').textContent=text;$('alert').hidden=!text;}
async function api(data){const r=await fetch('/.netlify/functions/ritmo-api',{method:data?'POST':'GET',headers:data?{'content-type':'application/json'}:{},body:data?JSON.stringify(data):undefined,cache:'no-store'});if(r.status===409)throw new Error((await r.json()).error);if(!r.ok)throw new Error(r.status===401?'Accedi a Netlify con il tuo account, poi ricarica questa pagina.':'Servizio non disponibile. Prima di ripetere una modifica, controlla il foglio.');return r.json();}
function formatDate(value){if(typeof value!=='number')return value;const d=new Date(Date.UTC(1899,11,30)+Math.round(value*86400000));return new Intl.DateTimeFormat('it-IT',{dateStyle:'short',timeStyle:'short',timeZone:'UTC'}).format(d);}
function showEconomy(data){
  const g=data.economy;
  const migrated=Number.isInteger(data.listSheet);
  listButton.hidden=migrated;
  migrateButton.hidden=migrated||data.lists?.length!==1||!/^cineforum$/i.test(data.lists?.[0]);
  listLink.hidden=!migrated;
  if(migrated)listLink.href='https://docs.google.com/spreadsheets/d/'+encodeURIComponent(data.sheetId)+'/edit#gid='+data.listSheet;
  $('restart-auto').hidden=!(g?.stop||g?.isolated?.length)||!!g?.phase;
  const lines=[];
  if(data.sheetError)lines.push('Foglio irraggiungibile. Conteggi non disponibili.');
  if(!g)lines.push('Protezione automatica non verificata su questo motore.');
  else {
    if(g.stop)lines.push('Programmazione sospesa per protezione. Correggi il problema prima di riattivarla.');
    else if(g.phase)lines.push(g.phase==='running'?'Elaborazione in corso':'Avvio in attesa');
    else if(g.next>Date.now())lines.push('Prossimo controllo '+new Date(g.next).toLocaleString('it-IT',{timeZone:'Europe/Rome'}));
    for(const retry of g.waiting||[])lines.push('Riga '+retry.row+' · tentativo '+retry.count+' di 3 alle '+new Date(retry.next).toLocaleTimeString('it-IT',{timeZone:'Europe/Rome'}));
    if(g.isolated?.length)lines.push('Tentativi esauriti per le righe '+g.isolated.join(', ')+'. Le altre restano attive. Controlla il foglio prima di riattivare.');
    if(g.reason==='PRENOTAZIONE_FOGLIO')lines.push('Prenotazione fallita. Verifica i permessi di scrittura del foglio Messaggi e gli ID delle righe.');
    if(g.reason==='RIGHE_INVARIATE')lines.push('Nessun avanzamento sul foglio. Controlla Stato, Esito e Azione.');
    if(g.reason && g.failures)lines.push(g.reason+' · '+g.failures+' tentativi falliti');
    if(g.elapsed)lines.push('Ultimo lavoro automatico: '+(g.elapsed/1000).toFixed(1)+' s · circa '+(g.elapsed/360000).toFixed(4)+' crediti a 1 GB (solo elaborazione)');
  }
  const late=data.rows.flatMap((v,i)=>v[3]==='SCADUTO'?[i+2]:[]);
  if(late.length)lines.push('Orario superato per le righe '+late.join(', ')+'. Nessun nuovo invio automatico. Controlla Esito e riprogramma solo i destinatari mancanti.');
  $('economy').textContent=lines.join(' · ');
  if(data.sheetError){$('pending').textContent='—';$('sent').textContent='—';$('empty').hidden=true;}
  if(g?.stop){
    $('mode').textContent='Blocco automatico';
    $('pause').disabled=true;
    $('clock').textContent='Controlli sospesi';
  } else if(g?.next>Date.now()) $('clock').textContent=g.phase?'Lavoro prenotato':'Attesa programmata';
}
$('restart-auto').onclick=()=>{if((state?.economy?.stop||state?.economy?.isolated?.length) && confirm('Riattivare i controlli? Se la programmazione è attiva, i messaggi in scadenza potranno essere elaborati.'))action({action:'reset-auto'},$('restart-auto'));};
function render(data){state=data;const cfg=data.settings;$('sheet').href=`https://docs.google.com/spreadsheets/d/${encodeURIComponent(data.sheetId)}/edit`;$('pending').textContent=data.rows.filter(v=>v[0]&&(!v[3]||v[3]==='DA INVIARE')).length;$('sent').textContent=data.rows.filter(v=>v[3]==='INVIATO').length;$('mode').textContent=cfg.paused?'In pausa':cfg.dryRun?'Simulazione attiva':'Invii automatici';const last=data.clock?.at;$('clock').textContent=last?`Ultimo controllo: ${new Intl.DateTimeFormat('it-IT',{timeStyle:'short',timeZone:'Europe/Rome'}).format(last)}`:'Timer non ancora verificato';if(last&&!cfg.paused&&!data.economy?.stop&&!(data.economy?.next>Date.now())&&Date.now()-last>7*3600000)$('clock').textContent='Ultimo controllo oltre sette ore fa. Verifica il timer.';$('delivery').value=cfg.dryRun?'simulation':'live';$('pause').disabled=false;$('pause').textContent=cfg.paused?'Riprendi programmazione':'Metti in pausa';$('health').textContent=data.health?.message||'Nessuna verifica recente';$('rows').textContent='';const rows=data.rows.filter(v=>v[0]||v[1]||v[2]).slice(-40).reverse();$('empty').hidden=rows.length>0;for(const v of rows){const tr=document.createElement('tr');let message=v[2]??'';if(v[7])try{message=`Sondaggio: ${JSON.parse(v[7]).name}`;}catch{}for(const text of [formatDate(v[0]),v[1],message]){const td=document.createElement('td'),span=document.createElement('span');span.textContent=text??'';span.className='preview';span.title=text??'';td.append(span);tr.append(td);}const td=document.createElement('td'),badge=document.createElement('span');const status=v[3]||'IN PROGRAMMA';badge.className='badge '+(status==='INVIATO'?'ok':/ERRORE|BLOCCATO|DA VERIFICARE/.test(status)?'error':/SCADUTO|PARZIALE|SIMULATO/.test(status)?'warn':'');badge.textContent=status;badge.title=v[4]||'';td.append(badge);tr.append(td);$('rows').append(tr);}const p=data.pairing||{};$('qr').hidden=!p.image;if(p.image)$('qr').src=p.image;const descriptions={scan:'Scansiona questo QR da WhatsApp → Dispositivi collegati.',connecting:'Collegamento in corso…',restored:'Collegamento verificato.',connected:'WhatsApp collegato.','paired-reconnect-required':'Abbinamento salvato. Premi Verifica collegamento.','awaiting-refresh':'Attendo un nuovo codice QR…'};if(descriptions[p.status])$('pairing-status').textContent=descriptions[p.status];}
async function refresh(){try{const data=await api();render(data);showEconomy(data);}catch(e){alertMessage(e.message);}}
async function action(data,button){button.disabled=true;try{const result=await api(data);alertMessage(result.alarmOk===false?'Modifica salvata, sveglia non confermata.':'');await refresh();return true;}catch(e){alertMessage(e.message);}finally{button.disabled=false;}}
$('refresh').onclick=refresh;
$('compose').onclick=()=>{const date=new Date(Date.now()+5*60000);const p=Object.fromEntries(new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(date).map(x=>[x.type,x.value]));$('date').value=`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;$('compose-mode').textContent=state?.settings.dryRun?'Modalità simulazione: questa riga non invierà messaggi.':'Il messaggio sarà inviato dal tuo WhatsApp all’orario indicato.';$('composer').showModal();};
$('close').onclick=()=>$('composer').close();
$('message-form').onsubmit=async event=>{event.preventDefault();const button=$('save');button.disabled=true;try{await api({action:'add',date:$('date').value.replace('T',' '),to:$('recipient').value,text:$('text').value});$('composer').close();$('message-form').reset();alertMessage('Messaggio aggiunto alla programmazione.');await refresh();}catch(e){alertMessage(e.message);$('composer').close();}finally{button.disabled=false;}};
$('pause').onclick=()=>state&&action({action:'settings',paused:!state.settings.paused,dryRun:state.settings.dryRun},$('pause'));
$('delivery').onchange=()=>state&&action({action:'settings',paused:state.settings.paused,dryRun:$('delivery').value!=='live'},$('delivery'));
for(const name of ['pair','restore'])$(name).onclick=async()=>{if(!await action({action:name},$(name)))return;$('pairing-status').textContent='Richiesta avviata. Attendo il risultato…';clearInterval(refreshTimer);let count=0;refreshTimer=setInterval(()=>{if(!document.hidden)refresh();if(++count>=24||['connected','restored'].includes(state?.pairing?.status)){clearInterval(refreshTimer);refreshTimer=setInterval(()=>{if(!document.hidden)refresh();},180000);}},5000);};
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
  pollOptions.hidden = !active;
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
listButton.onclick = () => importDialog.showModal();
importDialog.querySelector('[type=button]').onclick = () => importDialog.close();
importDialog.querySelector('form').onsubmit = async event => {
  event.preventDefault();
  const submit = importDialog.querySelector('.primary');
  const status = importDialog.querySelector('[role=status]');
  submit.disabled = true;
  try {
    await api({action:'save-list', name:$('list-name').value, recipients:$('list-numbers').value});
    importDialog.close();
    await refresh();
    alertMessage('Lista salvata.');
  } catch (error) { status.textContent = error.message; }
  finally { submit.disabled = false; }
};
const migrateButton=document.createElement('button');
migrateButton.textContent='Migra Cineforum in Liste';
migrateButton.hidden=true;
const listLink=document.createElement('a');
listLink.textContent='Gestisci liste in Google Sheets';
listLink.hidden=true;
listLink.target='_blank';
listLink.rel='noopener';
listButton.after(migrateButton,listLink);
migrateButton.onclick=async()=>{
  if(!confirm('Copiare Cineforum nel foglio Liste? Chi ha accesso al file potrà vedere i numeri. Le programmazioni esistenti resteranno invariate.'))return;
  migrateButton.disabled=true;
  try{
    const result=await api({action:'migrate-list'});
    await refresh();
    alertMessage('Cineforum trasferita e verificata: '+result.count+' contatti.');
  }catch(e){alertMessage(e.message)}
  finally{migrateButton.disabled=false}
};
let catalog=[];
const openComposer = $('compose').onclick;
let composerSimulation;
$('compose').onclick = async () => {
  if (!state) return;
  catalog=[];
  if(Number.isInteger(state.listSheet)||state.lists?.length){
    $('compose').disabled=true;
    try{catalog=(await api({action:'catalog'})).catalog;}
    catch(e){alertMessage('Liste non disponibili. '+e.message);}
    finally{$('compose').disabled=false;}
  }
  composerSimulation = state.settings.dryRun;
  listPicker.textContent='';listPicker.append(new Option('Destinatari manuali', ''),
    ...catalog.map(item=>new Option(item.name+' · '+item.count+'/256',item.name)));
  listPicker.onchange();
  openComposer();
};
$('message-form').onsubmit = async event => {
  event.preventDefault();
  const button = $('save');
  const file = fileInput.files[0];
  const text = $('text').value;
  const isPoll = pollMode.checked;
  const options = [pollOption1.value.trim(), pollOption2.value.trim()];
  if ((isPoll && (file || !options.every(Boolean) || options[0].toLocaleLowerCase() === options[1].toLocaleLowerCase()))
      || (!isPoll && !file && !text.trim()) || file?.size > 4_000_000) {
    $('text').setCustomValidity(isPoll ? 'Inserisci la domanda e due opzioni diverse. I sondaggi non hanno allegati.' : 'Inserisci testo o scegli un allegato di massimo 4 MB.');
    $('text').reportValidity();
    $('text').setCustomValidity('');
    return;
  }
  button.disabled = true;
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
    const saved=await api({action:'add', date:$('date').value.replace('T',' '), to:$('recipient').value,
      list:listPicker.value, revision:catalog.find(item=>item.name===listPicker.value)?.revision, simulation:composerSimulation, text, attachment, poll:isPoll?{values:options}:undefined});
    $('composer').close();
    $('message-form').reset();
    syncMessageType();
    alertMessage(saved.alarmOk===false?'Messaggio salvato, sveglia non confermata. Non reinserirlo. Verifica il timer.':'Messaggio aggiunto alla programmazione.');
    await refresh();
  } catch (error) {
    $('composer').close();
    alertMessage(error.message);
  } finally { button.disabled = false; }
};
refresh();refreshTimer=setInterval(()=>{if(!document.hidden)refresh();},180000);
