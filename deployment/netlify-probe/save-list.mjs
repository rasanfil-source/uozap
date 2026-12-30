export async function saveList(store, name, recipients) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const record = await store.getWithMetadata('lists', {type:'json', consistency:'strong'});
    const lists = record?.data || {};
    if (Number.isInteger(lists._sheetId)) return false;
    if (record && !record.etag) throw new Error('Versione delle liste non disponibile');
    if (Object.keys(lists).some(key => key !== name && key.toLocaleLowerCase('it') === name.toLocaleLowerCase('it'))) return false;
    if (!Object.hasOwn(lists, name) && Object.keys(lists).length >= 30) return false;
    const condition = record ? {onlyIfMatch:record.etag} : {onlyIfNew:true};
    const result = await store.setJSON('lists', {...lists, [name]:recipients}, condition);
    if (result.modified) return true;
  }
  throw new Error('Liste modificate contemporaneamente. Riprova.');
}
