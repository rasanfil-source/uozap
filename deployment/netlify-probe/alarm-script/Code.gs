// Standalone project, restricted to the operator. Never share keys with sheet editors.
function mac_(message) {
  const key = PropertiesService.getScriptProperties().getProperty('RITMO_ALARM_KEY');
  if (!/^[a-f0-9]{64}$/.test(key || '')) throw Error('Chiave sveglia assente');
  return Utilities.computeHmacSha256Signature(message, key)
    .map(b => ('0' + (b & 255).toString(16)).slice(-2)).join('');
}
function doPost(event) {
  const data = JSON.parse(event.postData.contents);
  if (!/^\d{13}$/.test(data.stamp) || Math.abs(Date.now()-Number(data.stamp))>90000 ||
      data.signature !== mac_('refresh:'+data.stamp)) return ContentService.createTextOutput('denied');
  sincronizza_();
  return ContentService.createTextOutput('ok');
}
function installaRitmo() {
  const id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  const sheet = SpreadsheetApp.openById(id);
  if (!sheet.getSheetByName('Messaggi')) throw Error('Scheda Messaggi assente');
  ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()==='modificaRitmo')
    .forEach(t=>ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('modificaRitmo').forSpreadsheet(sheet).onEdit().create();
  ScriptApp.newTrigger('modificaRitmo').forSpreadsheet(sheet).onChange().create();
  sincronizza_();
}
function modificaRitmo(e) {
  if (e.range && e.range.getSheet().getName()!=='Messaggi') return;
  if (e.changeType && !['INSERT_ROW','REMOVE_ROW','OTHER','REMOVE_GRID','INSERT_GRID'].includes(e.changeType)) return;
  sincronizza_();
}
function svegliaRitmo(){ sincronizza_(); }
function imposta_(when) {
  const old = ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()==='svegliaRitmo');
  if (when) ScriptApp.newTrigger('svegliaRitmo').timeBased()
    .at(new Date(Math.max(Date.now()+5000,when))).create();
  old.forEach(t=>ScriptApp.deleteTrigger(t));
}
function sincronizza_() {
  const lock=LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    const base=PropertiesService.getScriptProperties().getProperty('RITMO_ENGINE_URL');
    if (!/^https:\/\/[a-z0-9-]+\.netlify\.app$/.test(base)) throw Error('URL motore non valido');
    const path='/.netlify/functions/wake', stamp=String(Date.now());
    const result=UrlFetchApp.fetch(base+path,{method:'post',followRedirects:false,
      headers:{'x-ritmo-time':stamp,'x-ritmo-signature':mac_(['POST',path,stamp,''].join('\n'))}});
    const next=JSON.parse(result.getContentText()).next;
    if (!Number.isSafeInteger(next) || next<0) throw Error('Risposta sveglia non valida');
    imposta_(next);
  } catch (error) {
    imposta_(Date.now()+5*60000);
    throw error;
  } finally { lock.releaseLock(); }
}
