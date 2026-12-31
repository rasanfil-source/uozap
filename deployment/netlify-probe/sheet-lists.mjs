import {normalizePhone} from '../../wa-scheduler/src/util.js';
import {randomInt,createHash} from 'node:crypto';
export const LIMIT=256;
const columns=['Lista','Telefono','Nome','Attivo'];
export class ListError extends Error {}
export function parseLists(values){
  if(!columns.every((key,i)=>values[0]?.[i]===key))throw new ListError('Intestazioni non valide nel foglio Liste.');
  const lists=new Map(),names=new Map();
  for(const [i,row] of values.entries()){
    if(!i||!row.some(v=>String(v??'').trim()))continue;
    const name=String(row[0]??'').trim(),phone=String(row[1]??'').trim();
    const key=name.toLocaleLowerCase('it');
    if(!/^[\p{L}\p{N}][\p{L}\p{N} _-]{0,59}$/u.test(name)||names.has(key)&&names.get(key)!==name)
      throw new ListError('Nome lista non valido o ambiguo alla riga '+(i+1));
    names.set(key,name);
    const active=String(row[3]??'').trim().toUpperCase();
    if(['NO','FALSE','FALSO'].includes(active))continue;
    if(!['SI','SÌ','TRUE','VERO'].includes(active))throw new ListError('Indica SI o NO alla riga '+(i+1));
    const digits=/^\+[1-9][\d ().-]*$/.test(phone)&&normalizePhone(phone);
    if(!digits)throw new ListError('Numero internazionale non valido alla riga '+(i+1));
    if(!lists.has(name))lists.set(name,new Set());
    const set=lists.get(name);set.add('+'+digits);
    if(set.size>LIMIT)throw new ListError('Oltre 256 contatti attivi alla riga '+(i+1)+'. Nessun invio.');
  }
  return Object.fromEntries([...lists].map(([k,set])=>[k,[...set]]));
}
// Exclude every spelling of a conflicting name without changing stored data.
export function availableLists(values,excluded=[]) {
  parseLists(values.slice(0,1)); // A damaged header affects the whole sheet.
  const groups=new Map(), result=[];
  for(const row of values.slice(1)){
    const key=String(row[0]??'').trim().toLocaleLowerCase('it');
    if(!groups.has(key))groups.set(key,[values[0]]);
    groups.get(key).push(row);
  }
  for(const group of groups.values()){
    try { result.push(...Object.entries(parseLists(group))); }
    catch(error){
      if(!(error instanceof ListError))throw error;
      // Never send a subset of a damaged list.
      excluded.push(String(group[1][0]??'').trim() || '(senza nome)');
      console.warn('Ritmo: lista non valida esclusa integralmente');
    }
  }
  return Object.fromEntries(result);
}
export function availableLegacy(source,excluded){
  return availableLists([columns,...Object.entries(source).flatMap(([k,arr])=>arr.map(n=>[k,n,'','SI']))],excluded);
}
export function legacy(source){
  return parseLists([columns,...Object.entries(source).flatMap(([k,arr])=>arr.map(n=>[k,n,'','SI']))]);
}
export function revision(numbers){
  return createHash('sha256').update(JSON.stringify([...numbers].sort())).digest('hex');
}
export async function migrate(db,api,spreadsheetId){
  const record=await db.getWithMetadata('lists',{type:'json'});
  const src=record?.data||{};
  if(!record?.etag||Number.isInteger(src._sheetId)||!Object.values(src).every(Array.isArray))
    throw new ListError('Origine non disponibile o già trasferita.');
  const lists=Object.entries(legacy(src));
  if(!lists.length || lists.length!==Object.keys(src).length)throw new ListError('Lista vuota.');
  const rows=[columns,...lists.flatMap(([name,numbers])=>numbers.map(n=>[name,n,'','SI']))];
  const rowCount=Math.max(1000,rows.length);
  const meta=await api.get({spreadsheetId,fields:'sheets(properties(sheetId,title))'});
  const existing=meta.data.sheets.find(s=>s.properties.title==='Liste');
  const sheetId=existing?.properties.sheetId??randomInt(1,2147483647);
  if(!existing){
    const range={sheetId,startRowIndex:1,endRowIndex:rowCount,startColumnIndex:1,endColumnIndex:2};
    await api.batchUpdate({spreadsheetId,requestBody:{requests:[
      {addSheet:{properties:{sheetId,title:'Liste',gridProperties:{frozenRowCount:1,rowCount,columnCount:4}}}},
      {repeatCell:{range,cell:{userEnteredFormat:{numberFormat:{type:'TEXT'}}},fields:'userEnteredFormat.numberFormat'}},
      {updateCells:{start:{sheetId,rowIndex:0,columnIndex:0},rows:rows.map(r=>({values:r.map(stringValue=>({userEnteredValue:{stringValue}}))})),fields:'userEnteredValue'}},
      {setDataValidation:{range:{...range,startColumnIndex:3,endColumnIndex:4},rule:{condition:{type:'ONE_OF_LIST',values:['SI','NO'].map(userEnteredValue=>({userEnteredValue}))},strict:true,showCustomUi:true}}},
      {updateDimensionProperties:{range:{sheetId,dimension:'COLUMNS',startIndex:0,endIndex:4},properties:{pixelSize:185},fields:'pixelSize'}}
    ]}});
  }
  const check=(await api.values.get({spreadsheetId,range:"'Liste'!A:D",valueRenderOption:'FORMULA'})).data.values||[];
  if(check.length!==rows.length||rows.some((r,i)=>r.some((v,j)=>v!==(check[i]?.[j]??''))))
    throw new ListError('Il foglio Liste non coincide con le liste originali. Nessuna sovrascrittura.');
  const result=await db.setJSON('lists',{_sheetId:sheetId,_archive:src},{onlyIfMatch:record.etag});
  if(!result.modified)throw new ListError('Origine cambiata. Verifica le liste prima di riprovare.');
  return {count:rows.length-1,sheetId};
}
