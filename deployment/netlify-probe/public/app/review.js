export function reviewButtons(container,row,version,send,refresh){
  if(!row?.[5] || !version || (row[6] && row[6]!=='ALLEGATO:'+row[5]))return;
  const code=String(row[4]).match(/\bRICEVUTO ([a-f0-9]{8})\b/i)?.[1];
  const status=String(row[3]).trim().toUpperCase();
  const choices=status==='DA VERIFICARE' && code?['RICEVUTO','NON RICEVUTO']:
    ['PARZIALE','ERRORE'].includes(status)?['RIPRENDI']:[];
  for(const choice of choices){
    const button=document.createElement('button');
    button.type='button';
    button.textContent=choice;
    button.onclick=async()=>{
      const warning=choice==='NON RICEVUTO'?'Un nuovo tentativo potrebbe duplicare il messaggio.':
        choice==='RICEVUTO'?'Il destinatario sarà segnato come raggiunto.':'Riprendere solo i destinatari mancanti entro la scadenza?';
      if(!confirm([row[1],row[4],warning,'Hai verificato la chat e vuoi confermare?'].join('\n\n')))return;
      container.querySelectorAll('button[data-review]').forEach(b=>b.disabled=true);
      try{
        const result=await send({action:'review',row,version,choice,code});
        alert(result?.alarmOk===false?'Registrato. Sveglia non confermata.':'Registrato. Controlla l’esito al prossimo ciclo.');
      }catch{alert('Modifica non confermata. Aggiorna e verifica la riga prima di riprovare.');}
      await refresh();
    };
    button.dataset.review='';
    container.append(button);
  }
}
