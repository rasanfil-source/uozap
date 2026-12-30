# Ritmo · messaggi WhatsApp programmati

Ritmo salva i messaggi in Google Fogli. Il motore li elabora all’orario italiano scelto anche quando il telefono che ospita la PWA è spento. Serve una sessione WhatsApp valida. La libreria Baileys è indipendente da WhatsApp e la consegna non è garantita.

## Dove iniziare

| Voglio… | Dove andare |
|---|---|
| Programmare da Google Fogli | In `Messaggi` compila A, B e C su una riga nuova. [Esempio e gestione della pausa](deployment/netlify-probe/README.md#programmare-direttamente-da-google-fogli) |
| Scrivere un messaggio o consultare lo storico | PWA del sito pannello, percorso `/app/`. Per installarla apri questo percorso sul telefono. |
| Mettere in pausa, cambiare modalità, vedere il QR | Radice `/` dello stesso sito, anche da Opzioni → Pannello di controllo. Il vecchio `/pairing.html` reindirizza qui. |
| Configurare il cloud, gestire gli arretrati o fare una prova | [Guida operativa cloud](deployment/netlify-probe/README.md) |
| Configurare trigger, chiave e notifiche | [Sveglia Google Apps Script](deployment/netlify-probe/alarm-script/README.md) |
| Usare il programma autonomo su un server | [Avvio rapido locale](wa-scheduler/QUICKSTART.md) e [manuale del worker](wa-scheduler/README.md) |
| Verificare le modifiche e ripetere i test | [Registro modifiche](wa-scheduler/CHANGELOG.md) e [rapporto di prova](wa-scheduler/TEST_REPORT.md) |

Il secondo sito Netlify esegue il motore. La sua pagina riservata non contiene l’interfaccia. **Usa un solo motore per ogni foglio.** Il worker locale e il servizio cloud hanno registri e blocchi separati. Eseguirli contemporaneamente sullo stesso foglio può causare doppie consegne.

## Prima di riattivare

Controlla in `Messaggi` anche le righe con orario superato. Finché sono in attesa possono ancora partire. La pausa conserva la scadenza originale. In caso di esito incerto controlla la chat prima di autorizzare un nuovo tentativo. Conserva intestazioni, ID, storico e registri.

## Sviluppo e rilascio

Usa Node 22.16 o successivo della serie 22 per entrambi i progetti. Esegui `npm ci` e `npm test` sia in `wa-scheduler` sia in `deployment/netlify-probe`. Segui il [collaudo locale](wa-scheduler/TEST_REPORT.md) prima di pubblicare. Una modifica su GitHub e una pubblicazione Netlify sono operazioni distinte. Controlla la versione attiva per ciascun sito.

### Ripresa e copie dei messaggi

Il motore conserva la prenotazione fra due destinatari. Dopo un arresto riprende i mancanti entro la scadenza, a parità di contenuto, modalità e prenotazione. Un esito incerto resta DA VERIFICARE. Controlla la chat prima di decidere.

Per ripetere un messaggio con allegato, crea un nuovo messaggio dall’app e allega di nuovo il file. Le nuove righe con file riportano in G (Azione) il riferimento ALLEGATO seguito da due punti e ID. Una copia che conserva questo riferimento senza il relativo ID viene fermata. Puoi sostituirlo con una decisione manuale quando richiesto. Copiare solo A–C equivale a creare un messaggio di testo. Le vecchie righe non vengono riscritte.

Se più liste differiscono soltanto per maiuscole, sono escluse dal catalogo utilizzabile finché i nomi non vengono distinti. Le altre restano disponibili. In caso di salvataggio incerto conserva lo stesso identificativo della richiesta. Una nuova richiesta con ID diverso può creare una seconda programmazione.

Nei log del motore cloud «Ritmo Google Fogli» riporta letture, scritture, ripetizioni, errori e durata cumulativa in millisecondi delle chiamate del worker. Questi contatori escludono sveglia e pannello.
