const statusLine = document.querySelector('#status');
const image = document.querySelector('#qr');
const messages = {
  connecting: 'Connessione a WhatsApp in corso…',
  scan: 'Inquadra il QR con WhatsApp.',
  'awaiting-refresh': 'In attesa del prossimo QR…',
  'paired-reconnect-required': 'Abbinato. Puoi verificare la riconnessione.',
  connected: 'Account collegato.',
  restored: 'Sessione recuperata senza un nuovo QR.',
  failed: 'La connessione non è riuscita.',
  waiting: 'In attesa di avvio…',
};
let timer;
async function launch(mode) {
  clearTimeout(timer);
  image.hidden = true;
  statusLine.textContent = 'Avvio in corso…';
  try {
    const response = await fetch('/.netlify/functions/pairing-background?mode=' + mode, { method: 'POST' });
    if (response.status !== 202) throw new Error();
    const started = Date.now();
    async function poll() {
      try {
        const result = await fetch('/.netlify/functions/pairing-status', { cache: 'no-store' });
        if (!result.ok) throw new Error();
        const { status, image: qr } = await result.json();
        image.hidden = !qr;
        if (qr) image.src = qr;
        else image.removeAttribute('src');
        statusLine.textContent = messages[status] ?? 'Stato inatteso.';
        if (Date.now() - started < 100_000
          && !['paired-reconnect-required', 'connected', 'restored', 'failed'].includes(status)) {
          timer = setTimeout(poll, 2000);
        }
      } catch {
        image.hidden = true;
        statusLine.textContent = 'Impossibile leggere lo stato della connessione.';
      }
    }
    timer = setTimeout(poll, 2000);
  } catch {
    statusLine.textContent = 'Impossibile avviare la connessione.';
  }
}
document.querySelector('#pair').addEventListener('click', () => launch('pair'));
document.querySelector('#restore').addEventListener('click', () => launch('restore'));
document.querySelector('#self-test').addEventListener('click', async event => {
  const button = event.currentTarget;
  button.disabled = true;
  clearTimeout(timer);
  try {
    const response = await fetch('/.netlify/functions/sheet-worker-background?mode=self-test', { method: 'POST' });
    if (response.status !== 202) throw new Error();
    statusLine.textContent = 'Collaudo richiesto. Controlla la colonna Stato nel foglio.';
  } catch {
    statusLine.textContent = 'Avvio del collaudo non confermato. Controlla il foglio prima di riprovare.';
    button.disabled = false;
  }
});
