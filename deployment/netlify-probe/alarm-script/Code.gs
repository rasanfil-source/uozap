// Standalone project, restricted to the operator. Never share keys with sheet editors.
function mac_(message) {
  const key = PropertiesService.getScriptProperties().getProperty('RITMO_ALARM_KEY');
  if (!/^[a-f0-9]{64}$/.test(key || '')) throw Error('Chiave sveglia assente');
  return Utilities.computeHmacSha256Signature(message, key)
    .map(b => ('0' + (b & 255).toString(16)).slice(-2)).join('');
}
function doPost(event) {
  let data;
  try { data = JSON.parse(event.postData.contents); }
  catch (_) { return ContentService.createTextOutput('denied'); }
  if (!data || typeof data.stamp !== 'string' || typeof data.signature !== 'string')
    return ContentService.createTextOutput('denied');
  if (!/^\d{13}$/.test(data.stamp) || Math.abs(Date.now()-Number(data.stamp))>90000 ||
      data.signature !== mac_('refresh:'+data.stamp)) return ContentService.createTextOutput('denied');
  console.info('Ritmo GAS: richiesta del motore');
  sincronizza_();
  return ContentService.createTextOutput('ok');
}
// Explicit installation only. Ordinary wakeups never change sheet structure.
function preparaSchedeRitmo_(book) {
  const headers={
    Messaggi:['Data e ora (gg/mm/aaaa hh:mm)','Destinatario','Testo','Stato','Esito','ID','Azione'],
    Rubrica:['Nome','Numero con prefisso oppure nome esatto del gruppo'],
    Gruppi:['Nome gruppo','ID gruppo','Aggiornato']
  };
  for (const [name,columns] of Object.entries(headers)) {
    const tab=book.getSheetByName(name) || book.insertSheet(name);
    if(tab.getLastRow()===0)tab.appendRow(columns);
  }
}
function installaRitmo() {
  const id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  if (!Session.getEffectiveUser().getEmail()) throw Error('Indirizzo per gli avvisi non disponibile');
  const sheet = SpreadsheetApp.openById(id);
  preparaSchedeRitmo_(sheet);
  ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()==='modificaRitmo')
    .forEach(t=>ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('modificaRitmo').forSpreadsheet(sheet).onEdit().create();
  ScriptApp.newTrigger('modificaRitmo').forSpreadsheet(sheet).onChange().create();
  sincronizza_();
}
function modificaRitmo(e) {
  if (!e) return;
  if (e.range && e.range.getSheet().getName()!=='Messaggi') return;
  if (e.changeType && !['INSERT_ROW','REMOVE_ROW','OTHER','REMOVE_GRID','INSERT_GRID'].includes(e.changeType)) return;
  console.info('Ritmo GAS: modifica del foglio');
  sincronizza_();
}
function svegliaRitmo(e){
  console.info('Ritmo GAS: sveglia temporale');
  sincronizza_(e && e.triggerUid);
}

// Only called under the script lock. The timestamp is meaningful only if
// the matching trigger still exists and is not the one currently firing.
function imposta_(when, recovery, fired) {
  const props=PropertiesService.getScriptProperties();
  const key='RITMO_NEXT_TRIGGER';
  const old=ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()==='svegliaRitmo');
  const raw=props.getProperty(key);
  let saved;
  try { saved=JSON.parse(raw || 'null'); } catch (_) { saved=null; }
  const id=t=>String(t.getUniqueId());
  const current=saved && old.find(t=>id(t)===saved.id && id(t)!==String(fired));
  const now=Date.now();
  function remove(t){
    try { ScriptApp.deleteTrigger(t); }
    catch (_) { console.warn('Ritmo GAS: rimozione trigger da riprovare'); }
  }
  if (!when) {
    old.forEach(remove);
    if(raw)props.deleteProperty(key);
    return;
  }
  const reusable=current && Number.isSafeInteger(saved.at) && saved.at>now &&
    (saved.at===when || (recovery && saved.at<when));
  if (!reusable) {
    const at=Math.max(now+5000,when);
    // Create first: a quota error must never erase the last working alarm.
    const trigger=ScriptApp.newTrigger('svegliaRitmo').timeBased().at(new Date(at)).create();
    try { props.setProperty(key,JSON.stringify({id:id(trigger),at})); }
    catch (error) {
      // Do not leak a new trigger on every failed property write. If there
      // is no previous alarm left, keep this one as a last resort.
      if(old.some(t=>id(t)!==String(fired) && (t!==current || saved.at>now)))remove(trigger);
      throw error;
    }
  }
  for(const t of old){
    if(reusable && t===current)continue;
    // On migration the old trigger has no known time. Until a successful
    // synchronization it might be earlier than the recovery attempt.
    if(recovery && t!==current && id(t)!==String(fired))continue;
    remove(t);
  }
}
function sincronizza_(fired) {
  const lock=LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    let next, alerts;
    let stage='config';
    try {
      const base=PropertiesService.getScriptProperties().getProperty('RITMO_ENGINE_URL');
      if (!/^https:\/\/[a-z0-9-]+\.netlify\.app$/.test(base)) throw Error('URL motore non valido');
      const path='/.netlify/functions/wake', stamp=String(Date.now());
      const signature=mac_(['POST',path,stamp,''].join('\n'));
      stage='offline';
      const result=UrlFetchApp.fetch(base+path,{method:'post',followRedirects:false,
        headers:{'x-ritmo-time':stamp,'x-ritmo-signature':signature}});
      stage='response';
      ({next,alerts}=JSON.parse(result.getContentText()));
      if(!Number.isSafeInteger(next) || next<0 || (alerts && !Array.isArray(alerts.events)))
        throw Error('Risposta sveglia non valida');
    } catch (error) {
      const status={config:'CONFIGURAZIONE SVEGLIA NON VALIDA',offline:'MOTORE IRRAGGIUNGIBILE',response:'RISPOSTA MOTORE NON VALIDA'}[stage];
      try { imposta_(Date.now()+5*60000,true,fired); }
      catch { console.warn('Ritmo: impossibile creare la sveglia di recupero'); }
      try { avvisa_({events:[{id:stage,status}],complete:false}); }
      catch { console.warn('Ritmo: avviso di connessione da riprovare'); }
      throw error;
    }
    let triggerError;
    try { imposta_(next,false,fired); }
    catch (error) {
      triggerError=error;
      alerts=alerts || {events:[],complete:false};
      alerts.events.push({id:'trigger',status:'SVEGLIA NON PROGRAMMATA'});
      try { imposta_(Date.now()+5*60000,true,fired); }
      catch { console.warn('Ritmo: sveglia di recupero non disponibile'); }
    }
    if (alerts) {
      try { avvisa_(alerts); }
      catch {
        const retry=Date.now()+5*60000;
        if(!next || retry<next || triggerError){
          try { imposta_(retry,true,fired); }
          catch { console.warn('Ritmo: recupero avviso non programmato'); }
        }
        console.warn('Ritmo: avviso email da riprovare');
      }
    }
    if(triggerError)throw triggerError;
  } finally { lock.releaseLock(); }
}

// Called under the script lock. Never accept a recipient from the sheet or webhook.
function avvisa_({events,complete}) {
  const props=PropertiesService.getScriptProperties();
  // Keep each property below the Apps Script per-value limit.
  const key='RITMO_SENT_ALERTS';
  const pages=Number(props.getProperty(key+'_PAGES')||1);
  const previous=[];
  for(let i=0;i<pages;i++)previous.push(...JSON.parse(props.getProperty(key+'_'+i)||'[]'));
  const seen=new Set(previous);
  const current=new Set(events.map(e=>e.id));
  const unknown=events.filter(e=>!seen.has(e.id));
  const keep=previous.filter(id=>complete?current.has(id):!['offline','config','response','trigger'].includes(id)||current.has(id));
  if(unknown.length){
    const address=Session.getEffectiveUser().getEmail();
    if(!address) throw Error('Avvisi senza destinatario');
    const lines=unknown.map(e=>(e.row?'Riga '+e.row+' · ':'')+e.status);
    const configured=props.getProperty('RITMO_PANEL_URL')||'';
    const panel=/^https:\/\/[a-z0-9-]+\.netlify\.app\/?$/.test(configured)?configured:'https://ritmo-wa-probe.netlify.app/';
    MailApp.sendEmail(address,'Ritmo · Verifica la programmazione',
      lines.join('\n')+'\n\nApri '+panel+' e controlla Stato ed Esito nel foglio Messaggi. Prima di riprovare verifica le consegne su WhatsApp.');
    keep.push(...unknown.map(e=>e.id));
  }
  const updated=JSON.stringify(keep);
  if(updated===JSON.stringify(previous))return;
  const size=250;
  const count=Math.max(1,Math.ceil(keep.length/size));
  for(let i=0;i<count;i++)props.setProperty(key+'_'+i,JSON.stringify(keep.slice(i*size,(i+1)*size)));
  props.setProperty(key+'_PAGES',String(count));
  for(let i=count;i<pages;i++)props.deleteProperty(key+'_'+i);
}
