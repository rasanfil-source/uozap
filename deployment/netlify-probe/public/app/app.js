import {reviewButtons} from './review.js';
import { norm, safeContactName } from './scheduler-utils.js';
import { quietQueue, serviceStatus, local, dayName, presets, recipients, validate, messages, duplicate, listDuplicate } from './model.js';
import { request, newAfterReview } from './api.js';

const $ = id=>document.getElementById(id);
function el(tag,cls='',value='') {
  const node=document.createElement(tag);
  node.className=cls;
  node.textContent=value;
  return node;
}
function icon(name) {
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  const use=document.createElementNS(svg.namespaceURI,'use');
  use.setAttribute('href','#i-'+name);
  svg.setAttribute('aria-hidden','true');
  svg.append(use);
  return svg;
}
function button(cls,text,onClick) {
  const b=el('button',cls,text);
  b.type='button';
  b.onclick=onClick;
  return b;
}
let toastTimer;
function toast(text) {
  clearTimeout(toastTimer);
  $('toast').textContent=text;
  $('toast').hidden=false;
  toastTimer=setTimeout(()=>$('toast').hidden=true,4600);
}
function showView(view) {
  document.body.dataset.view=view;
  for(const name of ['write','agenda']) $(name).setAttribute('aria-pressed',String(name===view));
  window.scrollTo(0,0);
}
$('write').onclick=()=>showView('write');
$('agenda').onclick=()=>showView('agenda');
document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>b.closest('dialog').close());
$('settings').addEventListener('click',ev=>{
  if(ev.target===$('settings')) {
    const rect=ev.target.getBoundingClientRect();
    if(ev.clientX<rect.left || ev.clientX>rect.right || ev.clientY<rect.top || ev.clientY>rect.bottom) ev.target.close();
  }
});

let duplicateClaim=false;
let state, lists, saving=false, uncertain=false, available=false, reading;
let tab='pending', limit=25, selected=[];
const to=$('to'), message=$('message');
function error(text='',target) {
  $('error').textContent=text;
  $('error').hidden=!text;
  if(target) $(target).focus();
}
function clearError() { if(!uncertain) error(); }
$('composer').addEventListener('input',clearError);

// I suggerimenti derivano solo dalle righe della sessione corrente.
let optionIndex=-1, distribution=null, catalog, loadingCatalog;
function clearList(){
  distribution=null;
  to.readOnly=false;
  $('self').disabled=false;
}
function chooseList(item){
  if(selected.length)return error('Rimuovi prima i destinatari singoli.');
  distribution=item;
  selected=[item.name+' · '+item.count+'/256'];
  to.value='';
  to.readOnly=true;
  $('self').disabled=true;
  closeRecents();drawChips();clearError();message.focus();
}
function loadCatalog(){
  if(!state?.hasLists || catalog || loadingCatalog || !available)return;
  loadingCatalog=request({action:'catalog'}).then(({items,excluded})=>{
    if(!state)return;
    catalog=items;
    if(excluded.length)error('Liste escluse per dati non validi: '+excluded.join(', ')+'. Controlla la scheda Liste.');
    if(!$('recents').hidden)showRecents();
  }).catch(e=>{
    if(e.message==='login')unavailable(e);
    else error('Liste non disponibili. Verifica il foglio dal pannello.');
  }).finally(()=>{loadingCatalog=null;});
}
function closeRecents() {
  $('recents').hidden=true;
  to.setAttribute('aria-expanded','false');
  to.removeAttribute('aria-activedescendant');
  optionIndex=-1;
}
function drawChips() {
  $('chips').querySelectorAll('button').forEach(b=>b.remove());
  for(const name of selected) {
    const entry=button('chip',name,()=>{
      clearList();selected=selected.filter(n=>n!==name);
      drawChips();
      clearError();
      to.focus();
    });
    entry.append(icon('close'));
    entry.setAttribute('aria-label','Rimuovi '+name);
    to.before(entry);
  }
  to.placeholder=selected.length?'Aggiungi…':'Nome, gruppo o numero';
  $('individual').hidden=selected.length<2;
}
function selectNames(value) {
  if(distribution)return false;
  const names=recipients([...selected,value].join(';'));
  if(names.join('; ').length>1000) {
    error('Troppi destinatari. Riduci l’elenco a 1000 caratteri.');
    closeRecents();
    return false;
  }
  selected=names;
  to.value='';
  closeRecents();
  drawChips();
  clearError();
  return true;
}
let directory, directoryLoad;
const searchKey=s=>norm(s).normalize('NFD').replace(/\p{M}/gu,'');
const originalHint=$('hint').textContent;
function loadDirectory(){
  if(directory || directoryLoad || !available)return;
  const task=request({action:'directory'});
  directoryLoad=task;
  task.then(names=>{
    if(directoryLoad===task && state)directory=names;
  }).catch(e=>{
    if(directoryLoad!==task)return;
    if(e.message==='login')unavailable(e);
    else directory=[];
    $('hint').textContent='Rubrica non disponibile. Riprova con Aggiorna.';
  }).finally(()=>{
    if(directoryLoad!==task)return;
    directoryLoad=null;
    if(!$('recents').hidden)showRecents();
  });
}
function showRecents() {
  if(distribution)return;
  loadCatalog();
  closeRecents();
  loadDirectory();
  const q=searchKey(to.value);
  const known=new Set(selected.map(norm));
  const matches=n=>!known.has(norm(n)) && q.split(' ').every(word=>searchKey(n).includes(word));
  const names=(directory||[]).filter(n=>safeContactName(n) && matches(n));
  if(q)names.sort((a,b)=>Number(searchKey(b).startsWith(q))-Number(searchKey(a).startsWith(q)));
  const contacts=names.slice(0,20);
  const seen=new Set(contacts.map(norm));
  const options=(lists?.recent||[]).filter(n=>matches(n)&&!seen.has(norm(n))).slice(0,8);
  if(directoryLoad || directory?.length)$('hint').textContent=directoryLoad?'Carico la rubrica…':
    names.length>20?'Primi 20 risultati. Scrivi ancora per restringere la ricerca.':originalHint;
  $('suggestions').textContent='';
  const choices=selected.length?[]:(catalog||[]).filter(c=>searchKey(c.name).includes(q));
  if(q && !contacts.length && !directoryLoad && !options.length && !choices.length && !loadingCatalog)return;
  $('recents').hidden=false;
  to.setAttribute('aria-expanded','true');
  function addContacts(){
    contacts.forEach((name,i)=>{
      const entry=button('option',name,()=>{selectNames(name);to.focus();});
      entry.setAttribute('role','option');
      entry.setAttribute('aria-selected','false');
      entry.id='contact-'+i;
      entry.tabIndex=-1;
      $('suggestions').append(entry);
    });
  }
  if(q)addContacts();
  choices.forEach((item,i)=>{
    const entry=button('option','Lista · '+item.name+' · '+item.count+'/256',()=>chooseList(item));
    entry.setAttribute('role','option');entry.setAttribute('aria-selected','false');
    entry.tabIndex=-1;entry.id='list-'+i;
    $('suggestions').append(entry);
  });
  options.forEach((value,i)=>{
    const entry=button('option',value,()=>{selectNames(value);to.focus();});
    entry.prepend(icon('clock'));
    entry.setAttribute('role','option');
    entry.setAttribute('aria-selected','false');
    entry.tabIndex=-1;
    entry.id='recent-'+i;
    $('suggestions').append(entry);
  });
  if(!q)addContacts();
}
to.addEventListener('click',showRecents);
to.addEventListener('input',()=>{
  if(to.value.includes(';')) {
    const i=to.value.lastIndexOf(';');
    const rest=to.value.slice(i+1).trimStart();
    if(selectNames(to.value.slice(0,i))) to.value=rest;
  }
  showRecents();
});
to.addEventListener('paste',event=>{
  const pasted=event.clipboardData?.getData('text') || '';
  if(!/[;\n]/.test(pasted)) return;
  event.preventDefault();
  selectNames(to.value.slice(0,to.selectionStart)+pasted+to.value.slice(to.selectionEnd));
});
to.addEventListener('keydown',event=>{
  if(event.isComposing||distribution) return;
  const items=Array.from($('suggestions').children);
  if(event.key==='Enter') {
    event.preventDefault();
    if(optionIndex>=0) items[optionIndex].click();
    else if(to.value.trim()) selectNames(to.value);
    else message.focus();
  } else if(event.key==='Escape') closeRecents();
  else if(['ArrowDown','ArrowUp'].includes(event.key)) {
    event.preventDefault();
    if($('recents').hidden) { showRecents(); return; }
    if(!items.length) return;
    optionIndex=(optionIndex+(event.key==='ArrowDown'?1:-1)+items.length)%items.length;
    items.forEach((b,i)=>b.setAttribute('aria-selected',String(i===optionIndex)));
    to.setAttribute('aria-activedescendant',items[optionIndex].id);
    items[optionIndex].scrollIntoView({block:'nearest'});
  } else if(event.key==='Backspace' && !to.value && selected.length) {
    event.preventDefault();
    to.value=selected.pop();
    drawChips();
    closeRecents();
  }
});
$('toggle').onclick=()=>{
  if(!$('recents').hidden) return closeRecents();
  to.focus();
  showRecents();
};
$('self').onclick=()=>{
  if(selectNames(to.value+';Me stesso')) message.focus();
};
function dismiss(event) {
  if(!event.target.closest('.recipient')) closeRecents();
  if(!event.target.closest('#emoji,#smile')) hideEmoji();
}
document.addEventListener('focusin',dismiss);
document.addEventListener('pointerdown',dismiss);
message.onfocus=()=>{ if(to.value.trim()) selectNames(to.value); };
const upload=$('upload'), preview=$('attachment'), thumbnail=preview.querySelector('img');
function clearFile(){
  upload.value='';
  thumbnail.removeAttribute('src');
  preview.hidden=thumbnail.hidden=true;
  preview.querySelector('span').textContent='';
}
$('attach').onclick=()=>upload.click();
$('removeFile').onclick=clearFile;
function encodeFile(file){
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result);
    reader.onerror=reader.onabort=reject;
    reader.readAsDataURL(file);
  });
}
function validFile(file){
  return file.size>0 && file.size<=4000000 && file.name.length<=180 &&
    ['image/jpeg','image/png','application/pdf','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document'].includes(file.type);
}
upload.onchange=async()=>{
  const file=upload.files[0];
  if(!file)return clearFile();
  if(!validFile(file)){clearFile();return error('Scegli JPEG, PNG, PDF, DOC o DOCX fino a 4 MB.');}
  error();
  preview.hidden=false;
  preview.querySelector('span').textContent=file.name;
  thumbnail.hidden=true;
  if(file.type.startsWith('image/'))try{
    const src=await encodeFile(file);
    if(upload.files[0]===file){thumbnail.src=src;thumbnail.hidden=false;}
  }catch{if(upload.files[0]===file){clearFile();error('Impossibile leggere il file.');}}
};
function count() { $('count').textContent=message.value.length+' / 4000'; }
message.oninput=count;
function hideEmoji() {
  $('emoji').hidden=true;
  $('smile').setAttribute('aria-expanded','false');
}
$('smile').onclick=()=>{
  if(!$('emoji').hidden) return hideEmoji();
  $('emoji').hidden=false;
  $('smile').setAttribute('aria-expanded','true');
};
document.addEventListener('keydown',event=>{ if(event.key==='Escape') hideEmoji(); });
for(const value of '😊 🙂 😄 😂 🤗 😍 🙏 👍 👏 🤝 👋 💪 🎉 🎂 ❤️ 💚 ☀️ 🌷 🌿 ✨ 🕊️ 📌 📅 ⏰ ✅ 📍 📖 🎬'.split(' ')) {
  $('emoji').append(button('',value,()=>{
    const size=message.value.length+value.length-(message.selectionEnd-message.selectionStart);
    if(size<=4000) {
      message.setRangeText(value,message.selectionStart,message.selectionEnd,'end');
      count();
      clearError();
    }
    message.focus();
  }));
}

// La data e l’ora si riferiscono sempre all’orologio di Roma.
function setWhen(value) {
  $('day').value=value.day;
  $('time').value=value.time;
  paintTime();
}
function paintTime() {
  const now=Date.now();
  const today=local(now).day;
  $('day').min=today;
  $('dayLabel').textContent=dayName($('day').value,today,true);
  $('timeLabel').textContent=$('time').value || 'Ora';
  $('presets').textContent='';
  for(const entry of presets(now)) {
    const choice=button('',entry.label,()=>{
      const current=presets(Date.now()).find(p=>p.label===entry.label);
      if(current) { setWhen(current);clearError(); } else paintTime();
    });
    choice.setAttribute('aria-pressed',String(entry.day===$('day').value && entry.time===$('time').value));
    $('presets').append(choice);
  }
}
$('day').oninput=$('time').oninput=paintTime;
setWhen(presets(Date.now())[0]);

// Lettura e consultazione degli invii.
function avatar(name) {
  const item=el('span','avatar');
  item.setAttribute('aria-hidden','true');
  const parts=recipients(name);
  if(norm(name)==='me stesso') {
    item.classList.add('sky');
    item.append(icon('user'));
  } else if(parts.length>1 || /@g\.us$|^gruppo\b/i.test(name)) item.append(icon('users'));
  else {
    const words=name.trim().split(/\s+/);
    const initials=[words[0],words.length>1?words[words.length-1]:''].map(s=>Array.from(s)[0]||'').join('');
    item.textContent=initials.toUpperCase() || '?';
    item.classList.add(['peach','lilac','lemon','sky'][(name.codePointAt(0)||0)%4]);
  }
  return item;
}
const statusText=s=>s[0]+s.slice(1).toLowerCase();
async function alertKey(sheet,row){
  const bytes=new TextEncoder().encode(JSON.stringify([sheet,row.id,row.at,row.to,row.text,row.status,row.note]));
  const digest=await crypto.subtle.digest('SHA-256',bytes);
  return 'ritmo.notice.'+Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
}
function details(row) {
  const dismiss=$('dismiss');
  dismiss.hidden=!row.alertKey;
  dismiss.textContent=row.dismissed?'Ripristina avviso':'Nascondi avviso su questo dispositivo';
  dismiss.onclick=()=>{
    if(!row.alertKey)return;
    try{
      if(row.dismissed)localStorage.removeItem(row.alertKey);
      else localStorage.setItem(row.alertKey,'1');
      row.dismissed=!row.dismissed;
      $('detail').close();
      showMessages();
    }catch{dismiss.textContent='Salvataggio locale non disponibile';}
  };
  $('detailTitle').textContent=row.to || 'Senza destinatario';
  $('detailDate').textContent=row.day ? dayName(row.day,local(Date.now()).day)+' · '+row.time+' · Ora italiana' : 'Data da verificare';
  $('bubble').textContent=row.text||(row.file?'Allegato':'');
  $('detailStatus').textContent=statusText(row.status);
  $('detailNote').textContent=row.status==='IN INVIO'?'Il servizio sta elaborando il messaggio.':row.note || (row.issue?'Verifica questa riga nel foglio.':'');
  const matches=state.rows.filter(v=>v[5]===row.id);
  if(matches.length===1 && matches[0][4]===row.note)
    reviewButtons($('detailNote'),matches[0],state.settingsVersion,request,()=>{ $('detail').close();return refresh(); });
  $('copy').hidden=!row.text || row.text.length>4000 || saving || uncertain;
  $('copy').onclick=()=>{
    if(saving || uncertain) return;
    if((upload.files.length || message.value || selected.length || to.value) &&
        !confirm('Sostituire la bozza e scegliere nuovi destinatari?')) return;
    $('detail').close();
    showView('write');
    clearList();catalog=undefined;selected=[];
    to.value='';
    drawChips();
    setWhen(presets(Date.now())[0]);
    clearFile();message.value=row.text;
    count();
    clearError();
    to.focus();
  };
  $('detail').showModal();
}
function messageCard(row) {
  const card=button('message','',()=>details(row));
  const summary=el('span','summary');
  const head=el('span','summary-head');
  const time=el('span','when',row.time||'—');
  time.prepend(icon(row.status==='INVIATO'?'check':'clock'));
  head.append(el('strong','',row.to||'Senza destinatario'),time);
  const preview=el('span','preview',(row.poll?'Sondaggio · ':row.file?'Allegato · ':'')+(row.text || (row.file?'Senza didascalia':'Testo mancante')));
  preview.dir='auto';
  summary.append(head,preview);
  if(row.issue || !row.waiting || row.status==='IN INVIO' || row.simulation) {
    summary.append(el('span',row.issue?'result issue':'result',statusText(row.status)));
  } else if(row.at < Date.now()-120000) summary.append(el('span','result issue','In attesa di aggiornamento'));
  card.append(avatar(row.to),summary);
  return card;
}
function showMessages() {
  $('messages').textContent='';
  const pending=tab==='pending';
  $('pending').setAttribute('aria-pressed',String(pending));
  $('history').setAttribute('aria-pressed',String(!pending));
  const items=pending?lists?.upcoming:lists?.history;
  const total=lists?.upcoming.length;
  $('pendingCount').textContent=total??'–';
  $('mobileCount').textContent=total || '';
  const issues=lists?.history.filter(x=>x.issue&&!x.dismissed).length || 0;
  $('attention').hidden=!issues;
  $('attention').textContent=issues+' da verificare';
  $('attention').title='Esiti da controllare';
  $('more').hidden=!items || items.length<=limit;
  if(!items) return;
  if(!items.length) {
    const empty=el('div','empty');
    empty.append(icon(pending?'clock':'check'),el('h3','',pending?'Nessun invio in programma':'Nessun messaggio nello storico'),
      el('p','',pending?'Qui vedrai i prossimi messaggi.':'Qui troverai gli esiti degli invii.'));
    $('messages').append(empty);
    return;
  }
  const today=local(Date.now()).day;
  let previous=null;
  for(const row of items.slice(0,limit)) {
    if(row.day!==previous) {
      $('messages').append(el('h3','day',row.day?dayName(row.day,today):'Data da verificare'));
      previous=row.day;
    }
    $('messages').append(messageCard(row));
  }
}
function changeTab(next) {
  tab=next;
  limit=25;
  showMessages();
}
$('pending').onclick=()=>changeTab('pending');
$('history').onclick=()=>changeTab('history');
$('more').onclick=()=>{ limit+=25;showMessages(); };

function updateControls() {
  $('fields').disabled=saving;
  $('schedule').disabled=saving || uncertain || !available || Boolean(state?.economy?.stop);
  $('scheduleText').textContent=saving?'Salvataggio…':uncertain?'Verifica il foglio':
    state?.settings.dryRun?'Programma simulazione':state?.settings.paused?'Aggiungi in pausa':'Programma messaggio';
  $('checked').hidden=!uncertain;
}
function indicator(label,kind,notice='') {
  $('status').textContent=label;
  $('mode').setAttribute('aria-label',label+'. Stato del servizio');
  $('mode').dataset.state=kind;
  $('warningText').textContent=notice;
  $('warning').hidden=!notice;
  $('retry').disabled=!!reading;
}
async function render(data) {
  available=true;
  state=data;
  lists=messages(data.rows);
  if(crypto.subtle){
    await Promise.all(lists.history.filter(row=>row.issue).map(async row=>{
      try{
        const key=await alertKey(data.sheetId,row);
        row.dismissed=localStorage.getItem(key)==='1';
        row.alertKey=key;
      }catch{ /* Senza memoria locale l'avviso resta visibile. */ }
    }));
  }
  const last=data.clock?.at;
  const status=serviceStatus(data,lists.upcoming);
  indicator(status.label,status.kind,status.notice);
  $('sheet').hidden=!data.sheetId;
  if(data.sheetId) $('sheet').href='https://docs.google.com/spreadsheets/d/'+encodeURIComponent(data.sheetId)+'/edit';
  $('health').textContent=[status.label+'.',status.next,
      last?'Ultimo controllo del timer · '+new Date(last).toLocaleString('it-IT',{timeZone:'Europe/Rome'})+'.':'',
      data.health?.at && Date.now()-data.health.at>=86400000?'Verifica WhatsApp da aggiornare.':data.health?.message].filter(Boolean).join(' ');
  showMessages();
  updateControls();
}
function unavailable(err) {
  available=false;
  const login=err.message==='login';
  if(login) {
    directory=directoryLoad=undefined;
    $('dismiss').onclick=null;
    state=lists=catalog=undefined;
    clearList();selected=[];to.value='';message.value='';clearFile();drawChips();count();
    closeRecents();
    $('suggestions').textContent='';
    $('detail').close();
    $('detailTitle').textContent=$('bubble').textContent=$('detailNote').textContent='';
    $('copy').onclick=null;
    $('sheet').removeAttribute('href');
    $('sheet').hidden=true;
    showMessages();
  }
  const offline=!navigator.onLine;
  const text=err.message==='sheet'?'Foglio non disponibile. Salvataggio sospeso.':login?'Accedi al pannello privato con il tuo account Netlify e aggiorna la pagina.':
    offline?'Sei offline. La bozza resta qui finché la pagina rimane aperta.':
    'Non riesco ad aggiornare i dati. Controlla la rete e l’accesso al pannello privato.';
  indicator(login?'Accedi':offline?'Offline':'Non aggiornato','warn',text);
  $('health').textContent=text;
  updateControls();
}
async function refresh() {
  if(reading) return reading;
  $('reload').disabled=$('retry').disabled=true;
  reading=request(undefined,state).then(async data=>{await render(data);return true;}).catch(err=>{unavailable(err);return false;}).finally(()=>{
    reading=null;
    $('reload').disabled=$('retry').disabled=saving;
  });
  return reading;
}
$('reload').onclick=$('retry').onclick=()=>{ if(!saving) {directory=directoryLoad=catalog=undefined;$('hint').textContent=originalHint;closeRecents();refresh();} };
$('options').onclick=$('mode').onclick=()=>$('settings').showModal();
$('detail').addEventListener('click',event=>{
  const box=event.currentTarget.getBoundingClientRect();
  if(event.target===event.currentTarget && (event.clientX<box.left || event.clientX>box.right ||
    event.clientY<box.top || event.clientY>box.bottom))event.currentTarget.close();
});
$('checked').onclick=async()=>{
  if(!await refresh()) return;
  if(duplicateClaim)newAfterReview(state.rows);
  duplicateClaim=false;
  uncertain=false;
  error();
  updateControls();
  changeTab('pending');
};

// Una sola scrittura, mai ritentata in automatico. La stessa richiesta HTTP conserva la chiave anti-duplicato.
$('composer').onsubmit=async event=>{
  event.preventDefault();
  if(saving || uncertain || !available) return;
  closeRecents();
  hideEmoji();
  const data={action:'add',date:$('day').value+' '+$('time').value,
    to:recipients([...selected,to.value].join(';')).join('; '),text:message.value};
  const file=upload.files[0];
  if(file && !validFile(file))return error('Allegato non valido o superiore a 4 MB.');
  if(file)data.attachment={name:file.name,type:file.type};
  const problem=validate(data);
  if(problem) return error(problem[1],problem[0]);
  const before=state.settings;
  const stopped=Boolean(state.economy?.stop);
  if(stopped)return error('Programmazione bloccata. Controlla il pannello.');
  data.simulation=before.dryRun;
  if(distribution){
    data.list=distribution.name;
    data.revision=distribution.revision;
  }
  saving=true;
  updateControls();
  error();
  try {
    if(file)try{data.attachment.base64=(await encodeFile(file)).split(',')[1];}
    catch{return error('Impossibile leggere il file.');}
    if(reading) await reading;
    if(!await refresh()) return error('Nessuna richiesta di salvataggio inviata. Aggiorna i dati prima di riprovare.');
    if(state.economy?.stop || before.dryRun!==state.settings.dryRun || before.paused!==state.settings.paused)
      return error('La modalità di Ritmo è cambiata. Controllala prima di confermare di nuovo.');
    data.settingsVersion=state.settingsVersion;
    if(data.list?await listDuplicate(state.rows,data):duplicate(state.rows,data)) return error('Questo messaggio è già registrato per lo stesso orario e gli stessi destinatari.');
    const compare={...data,compareFiles:true};
    if(file && (data.list?await listDuplicate(state.rows,compare):duplicate(state.rows,compare)) && !confirm('Allegato già presente per questo orario. Hai verificato che il file sia diverso?'))return;
    const invalid=validate(data);
    if(invalid) return error(invalid[1]);
    let result;
    try {
      result=await request(data.list?{...data,to:''}:data);
    } catch (e) {
      if(e.message==='login'){unavailable(e);return;}
      if(e.message==='rejected') return error('Messaggio non salvato. Controlla orario, destinatari e testo.');
      if(e.message==='revision'){
        clearList();selected=[];catalog=undefined;drawChips();
        return error('Lista modificata o non valida. Controllala e selezionala di nuovo.');
      }
      if(e.message==='notSaved')return error('Il foglio non ha registrato il messaggio. Puoi riprovare.');
      if(e.message==='conflict')return error('Impostazioni cambiate. Aggiorna i dati e controlla la modalità.');
      duplicateClaim=e.message==='duplicate';
      uncertain=true;
      error(e.message==='duplicate'?'Salvataggio già tentato. Controlla il foglio prima di riprovare.':'Salvataggio non confermato. La riga potrebbe essere già presente. Controlla il foglio prima di riprovare.');
      await refresh();
      return;
    }
    clearList();catalog=undefined;selected=[];
    $('composer').reset();clearFile();
    drawChips();
    count();
    setWhen(presets(Date.now())[0]);
    changeTab('pending');
    showView('agenda');
    if(result?.alarmOk===false) toast('Messaggio salvato. Sveglia non confermata, controlla il pannello. Non reinserirlo.');
    else toast((state.settings.paused?'Registrato in pausa':state.settings.dryRun?'Simulazione programmata':'Messaggio programmato')+' · '+data.date.slice(-5));
    await refresh();
  } finally {
    saving=false;
    $('reload').disabled=$('retry').disabled=false;
    updateControls();
  }
};
function sync() {
  if(!document.hidden && !saving) { paintTime();refresh(); }
}
document.addEventListener('visibilitychange',sync);
{
  window.addEventListener('online',sync);
  window.addEventListener('offline',()=>unavailable(new Error('offline')));
  if('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'}).catch(()=>{
      $('installLabel').textContent='Come aggiungere Ritmo alla schermata Home';
    });
  }
  let promptInstall;
  const installed=()=>matchMedia('(display-mode: standalone)').matches || navigator.standalone===true;
  $('install').hidden=installed();
  window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();promptInstall=event;});
  window.addEventListener('appinstalled',()=>{ $('install').hidden=true; });
  $('install').onclick=async()=>{
    if(promptInstall) {
      const offer=promptInstall;
      promptInstall=null;
      try { await offer.prompt(); return; } catch { /* istruzioni nel pannello */ }
    }
    $('instructions').hidden=!$('instructions').hidden;
  };
}
refresh();
let idleMinutes=0;
setInterval(()=>{
  if(document.hidden || saving)return;
  if(available && quietQueue(lists?.upcoming) && ++idleMinutes<3){paintTime();return;}
  idleMinutes=0;
  sync();
},60000);
