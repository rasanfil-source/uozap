function provaRitmo() {
  const id = 'probe-' + Utilities.getUuid();
  const first = eseguiRitmo(id);
  const second = eseguiRitmo(id);
  if (!first.requestId || second.status !== 'duplicate') {
    throw new Error('La prova di persistenza non è riuscita.');
  }
  console.log(JSON.stringify({ first, second }));
}

function eseguiRitmo(id) {
  const base = 'https://firestore.googleapis.com/v1/projects/your-google-project/databases/(default)/documents';
  const options = {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    payload: JSON.stringify({ fields: { status: { stringValue: 'claimed' } } }),
    muteHttpExceptions: true
  };
  const claim = UrlFetchApp.fetch(base + '/netlify_probe?documentId=' + encodeURIComponent(id), options);
  if (claim.getResponseCode() === 409) return { status: 'duplicate' };
  if (claim.getResponseCode() !== 200) throw new Error('Firestore HTTP ' + claim.getResponseCode());
  // The OAuth token goes only to Firestore. Netlify receives an empty request.
  const response = UrlFetchApp.fetch('https://your-panel.example/.netlify/functions/probe', {
    method: 'post'
  });
  const result = JSON.parse(response.getContentText());
  if (!result.ok || !result.requestId) throw new Error('Risposta Netlify inattesa.');
  const saved = UrlFetchApp.fetch(base + '/netlify_probe/' + encodeURIComponent(id)
    + '?currentDocument.exists=true', {
    ...options,
    method: 'patch',
    payload: JSON.stringify({ fields: {
      status: { stringValue: 'completed' },
      requestId: { stringValue: result.requestId }
    } })
  });
  if (saved.getResponseCode() !== 200) throw new Error('Registro HTTP ' + saved.getResponseCode());
  return result;
}
