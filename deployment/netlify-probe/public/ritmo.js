const $=id=>document.getElementById(id);let state,refreshTimer;
function alertMessage(text){$('alert').textContent=text;$('alert').hidden=!text;}
async function api(data){const r=await fetch('/.netlify/functions/ritmo-api',{method:data?'POST':'GET',headers:data?{'content-type':'application/json'}:{},body:data?JSON.stringify(data):undefined,cache:'no-store'});if(!r.ok)throw new Error(r.status===401?'Accedi a Netlify con il tuo account, poi ricarica questa pagina.':'Servizio non disponibile. Prima di ripetere una modifica, controlla il foglio.');return r.json();}
function formatDate(value){if(typeof value!=='number')return value;const d=new Date(Date.UTC(1899,11,30)+Math.round(value*86400000));return new Intl.DateTimeFormat('it-IT',{dateStyle:'short',timeStyle:'short',timeZone:'UTC'}).format(d);}
function render(data){state=data;const cfg=data.settings;$('sheet').href=`https://docs.google.com/spreadsheets/d/${encodeURIComponent(data.sheetId)}/edit`;$('pending').textContent=data.rows.filter(v=>v[0]&&(!v[3]||v[3]==='DA INVIARE')).length;$('sent').textContent=data.rows.filter(v=>v[3]==='INVIATO').length;$('mode').textContent=cfg.paused?'In pausa':cfg.dryRun?'Simulazione attiva':'Invii automatici';const last=data.clock?.at;$('clock').textContent=last?`Ultimo controllo: ${new Intl.DateTimeFormat('it-IT',{timeStyle:'short',timeZone:'Europe/Rome'}).format(last)}`:'Timer non ancora verificato';if(last&&!cfg.paused&&Date.now()-last>180000)alertMessage('Il timer non risponde da oltre tre minuti. Gli invii possono essere in ritardo.');$('delivery').value=cfg.dryRun?'simulation':'live';$('pause').disabled=false;$('pause').textContent=cfg.paused?'Riprendi programmazione':'Metti in pausa';$('health').textContent=data.health?.message||'Nessuna verifica recente';$('rows').replaceChildren();const rows=data.rows.filter(v=>v[0]||v[1]||v[2]).slice(-40).reverse();$('empty').hidden=rows.length>0;for(const v of rows){const tr=document.createElement('tr');let message=v[2]??'';if(v[7])try{message=`Sondaggio: ${JSON.parse(v[7]).name}`;}catch{}for(const text of [formatDate(v[0]),v[1],message]){const td=document.createElement('td'),span=document.createElement('span');span.textContent=text??'';span.className='preview';span.title=text??'';td.append(span);tr.append(td);}const td=document.createElement('td'),badge=document.createElement('span');const status=v[3]||'IN PROGRAMMA';badge.className='badge '+(status==='INVIATO'?'ok':/ERRORE|BLOCCATO|DA VERIFICARE/.test(status)?'error':/SCADUTO|PARZIALE|SIMULATO/.test(status)?'warn':'');badge.textContent=status;badge.title=v[4]||'';td.append(badge);tr.append(td);$('rows').append(tr);}const p=data.pairing||{};$('qr').hidden=!p.image;if(p.image)$('qr').src=p.image;const descriptions={scan:'Scansiona questo QR da WhatsApp → Dispositivi collegati.',connecting:'Collegamento in corso…',restored:'Collegamento verificato.',connected:'WhatsApp collegato.','paired-reconnect-required':'Abbinamento salvato. Premi Verifica collegamento.','awaiting-refresh':'Attendo un nuovo codice QR…'};if(descriptions[p.status])$('pairing-status').textContent=descriptions[p.status];}
async function refresh(){try{render(await api());}catch(e){alertMessage(e.message);}}
async function action(data,button){button.disabled=true;try{await api(data);alertMessage('');await refresh();}catch(e){alertMessage(e.message);}finally{button.disabled=false;}}
$('refresh').onclick=refresh;
$('compose').onclick=()=>{const date=new Date(Date.now()+5*60000);const p=Object.fromEntries(new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(date).map(x=>[x.type,x.value]));$('date').value=`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;$('compose-mode').textContent=state?.settings.dryRun?'Modalità simulazione: questa riga non invierà messaggi.':'Il messaggio sarà inviato dal tuo WhatsApp all’orario indicato.';$('composer').showModal();};
$('close').onclick=()=>$('composer').close();
$('message-form').onsubmit=async event=>{event.preventDefault();const button=$('save');button.disabled=true;try{await api({action:'add',date:$('date').value.replace('T',' '),to:$('recipient').value,text:$('text').value});$('composer').close();$('message-form').reset();alertMessage('Messaggio aggiunto alla programmazione.');await refresh();}catch(e){alertMessage(e.message);$('composer').close();}finally{button.disabled=false;}};
$('pause').onclick=()=>state&&action({action:'settings',paused:!state.settings.paused,dryRun:state.settings.dryRun},$('pause'));
$('delivery').onchange=()=>state&&action({action:'settings',paused:state.settings.paused,dryRun:$('delivery').value!=='live'},$('delivery'));
for(const name of ['pair','restore'])$(name).onclick=async()=>{await action({action:name},$(name));$('pairing-status').textContent='Richiesta avviata. Attendo il risultato…';clearInterval(refreshTimer);let count=0;refreshTimer=setInterval(()=>{refresh();if(++count>=24){clearInterval(refreshTimer);refreshTimer=setInterval(()=>{if(!document.hidden)refresh();},60000);}},5000);};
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
importDialog.innerHTML = '<form><h2>Importa lista di distribuzione</h2><label for="list-name">Nome lista</label><input id="list-name" required maxlength="60"><label for="list-numbers">Numeri con prefisso internazionale, uno per riga</label><textarea id="list-numbers" rows="8" required></textarea><p class="hint">Salvare lo stesso nome sostituisce la lista per i nuovi messaggi.</p><button class="primary">Salva lista</button><button type="button" class="subtle">Chiudi</button><p role="status"></p></form>';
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
const openComposer = $('compose').onclick;
let composerSimulation;
$('compose').onclick = () => {
  if (!state) return;
  composerSimulation = state.settings.dryRun;
  listPicker.replaceChildren(new Option('Destinatari manuali', ''),
    ...(state?.lists || []).map(name => new Option(name, name)));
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
    await api({action:'add', date:$('date').value.replace('T',' '), to:$('recipient').value,
      list:listPicker.value, simulation:composerSimulation, text, attachment, poll:isPoll?{values:options}:undefined});
    $('composer').close();
    $('message-form').reset();
    syncMessageType();
    alertMessage('Messaggio aggiunto alla programmazione.');
    await refresh();
  } catch (error) {
    $('composer').close();
    alertMessage(error.message);
  } finally { button.disabled = false; }
};
refresh();refreshTimer=setInterval(()=>{if(!document.hidden)refresh();},60000);
