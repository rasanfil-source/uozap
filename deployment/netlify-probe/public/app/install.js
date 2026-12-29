if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/app/sw.js', {scope:'/app/', updateViaCache:'none'})
    .catch(()=>console.warn('Aggiornamento del collegamento Ritmo non disponibile'));
}
