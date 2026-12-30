# uozap

Sorgenti di Ritmo, uno scheduler WhatsApp con worker locale e deployment cloud.

Per iniziare, consulta la [guida del worker](wa-scheduler/README.md).

Per il pannello Netlify configura `RITMO_OWNER_EMAIL` con l'indirizzo dell'operatore e `RITMO_PANEL_ORIGIN` con l'origine HTTPS del pannello, senza slash finale. Usa i tuoi riferimenti Netlify e Google al posto dei valori di esempio.

## Ritmo in cloud

Il pannello di controllo è in `/` e l’app installabile è in `/app/`. Usano lo stesso motore. I collegamenti storici a `/pairing.html` portano al pannello, dove si gestisce il QR. La [sveglia](deployment/netlify-probe/alarm-script/README.md) calcola il prossimo controllo. Soltanto il motore e lo script della sveglia usano la chiave dell’allarme.

Usa un solo motore per ogni foglio. Il worker locale e il servizio cloud hanno registri e blocchi separati. Eseguirli contemporaneamente sullo stesso foglio può causare doppie consegne. «Me stesso» indica l’account WhatsApp collegato e ha precedenza su una voce omonima della Rubrica.

Una pausa o il limite di tempo del processo conservano la scadenza originale. Solo una decisione esplicita per un esito incerto riapre la finestra. Per riprogrammare dopo una simulazione crea una nuova riga e conserva lo storico. Se i tentativi sono esauriti, controlla il foglio e le chat prima del riarmo.

## Verifiche senza pubblicare

Usa Node 22.16 o successivo della serie 22. Installa le dipendenze con `npm ci` in entrambe le cartelle. Lancia `npm test` in `wa-scheduler` e in `deployment/netlify-probe`. Con Python, Playwright e Chromium installati esegui anche `python test/browser-local.py` dalla seconda cartella. I test usano dati fittizi. Il test di flusso sostituisce le chiamate esterne e controlla le richieste costruite dal client Google, le firme, la coda, gli esiti e la protezione dai duplicati.

Per un rilascio del motore già collegato ad Apps Script, conserva l’opzione `-AlarmReady` descritta nella guida. Il comando PowerShell esegue entrambe le suite prima di avviare la pubblicazione. Il file locale `deployment/engine.json` identifica il motore con i campi `id` e `url`. Verifica il sito prima del rilascio.

Gli strumenti amministrativi in `deployment` che importano `netlify-admin.mjs` richiedono `NETLIFY_CLI_ROOT` impostato sulla cartella del pacchetto netlify-cli. Dipendono dalla versione della CLI. Non eseguirli durante il collaudo. `engine-access.mjs` verifica la configurazione e la cambia solo con `--apply`. `prepare-engine.mjs` serve alla prima configurazione con valori leggibili e richiede `RITMO_TEAM_SLUG` e `RITMO_ENGINE_NAME` per creare un sito. `migrate-engine.mjs` richiede il nome dell’archivio originale in `RITMO_SESSION_STORE` e blocca il vecchio worker durante la migrazione.
