# Ritmo in cloud

## Programmare e controllare

1. Apri `/app/` sul sito del pannello. Se l’icona del telefono apre il pannello, apri prima `/app/` nel browser e installa da quella pagina. La PWA richiede una connessione per salvare e non accoda copie offline.
2. In **Scrivi** scegli destinatario, testo e orario futuro in `Europe/Rome`. «Me stesso» indica l’account WhatsApp collegato e ha precedenza su una voce omonima in Rubrica. Più destinatari separati da `;` ricevono messaggi individuali.
3. Controlla **Messaggi → In programma** e poi **Storico**. «Aggiorna» rilegge i dati. Se la sveglia non è confermata o il salvataggio ha esito incerto, cerca la riga anche nel foglio prima di riprovare. Non creare una seconda copia per sbloccare la prima.
4. Per il QR, la modalità o la pausa apri **Opzioni → Pannello di controllo**. Scegli **Verifica collegamento**. Se serve un nuovo abbinamento scegli **Collega dispositivo** e scansiona il QR ancora valido da WhatsApp → Dispositivi collegati. Attendi l’esito prima di ripetere. L’ultima elaborazione, anche simulata, non conferma che il telefono sia collegato.

Dal pannello puoi anche programmare un sondaggio con due opzioni diverse, entrambe selezionabili, oppure un allegato JPEG, PNG, PDF, DOC o DOCX fino a 4.000.000 byte. Le liste accettano fino a 256 numeri internazionali distinti. Dopo la migrazione delle liste su Fogli usa il collegamento di gestione del pannello. Se una lista cambia durante la composizione riapri e ricontrolla i destinatari. Le righe già salvate mantengono i destinatari registrati.

## Foglio e recupero

Il pannello mostra le ultime 40 righe compilate. Per il controllo completo apri il foglio. Mantieni le schede `Messaggi`, `Rubrica` e `Gruppi`. Per una riga di testo manuale usa solo A (data e ora), B (destinatari) e C (testo). D ed E contengono stato ed esito, F l’ID, G l’eventuale decisione e H i dati dei sondaggi. Consulta lo [schema completo](../../wa-scheduler/README.md#2-il-foglio). Non ordinare fisicamente né cancellare le righe durante il lavoro del motore.

| Situazione | Come intervenire |
|---|---|
| In pausa | La pausa è globale. Salva nuove righe solo se intendi elaborarle alla ripresa. |
| Orario superato | È un avviso dell’interfaccia. Un messaggio in attesa può ancora partire entro la finestra cloud di tre ore. Per escludere una riga mai avviata, a motore fermo metti `SOSPESO` in D e conserva l’ID. |
| SCADUTO | Non partirà automaticamente. Verifica gli esiti e crea una nuova riga futura solo per chi deve ancora ricevere. |
| SIMULATO | Nessun WhatsApp inviato. Per la prova reale crea una riga nuova. Un ID di simulazione resta di prova. |
| IN INVIO o DA VERIFICARE | Non modificare la riga in lavorazione. Per un esito incerto controlla la chat della singola persona, poi segui le istruzioni in E usando G come descritto nella [guida alle conferme](../../wa-scheduler/README.md#6-esiti-incerti-e-conferma-per-destinatario). |
| RIGHE_INVARIATE | Dopo un’elaborazione alcune righe da trattare risultano ancora uguali. Controlla i numeri di riga indicati, i permessi di scrittura, i dati e l’esito WhatsApp. Il solo fatto che il foglio non riceva nuovi messaggi è normale. |
| PRENOTAZIONE_FOGLIO o ESITO_FOGLIO | Nel primo caso verifica la possibilità di scrivere prima dell’invio. Nel secondo controlla anche la chat perché il messaggio potrebbe essere già partito. |
| Tentativi esauriti o protezione attiva | Correggi la causa e verifica tutte le righe interessate prima di usare **Riattiva i controlli automatici**. Il riarmo è distinto dalla ripresa dopo una pausa. |

## Prova controllata

La modalità vale per l’intera coda. Anche la simulazione può modificare lo stato di righe reali. I tentativi esauriti in una modalità non escludono la stessa riga nell’altra. Prima del cambio, a motore fermo, usa `SOSPESO` anche per le righe con prenotazione fallita dopo aver verificato che nulla sia partito. Parti in pausa, controlla il foglio e isola eventuali righe estranee prima di proseguire. Con un esito in sospeso chiarisci prima cosa è già partito.

1. Seleziona **Simulazione**, crea una sola riga futura di prova e riprendi. Verifica che il motore aggiorni la riga fino a `SIMULATO` senza traffico verso il destinatario.
2. Metti in pausa, verifica il collegamento WhatsApp e ricontrolla la coda. Solo dopo l’autorizzazione all’invio reale seleziona **Invii reali**, crea una nuova riga futura per **Me stesso** e riprendi.
3. Controlla `INVIATO` nel foglio e una sola copia nella chat personale. Lo stato attesta la conferma del client e non prova la consegna al dispositivo. In caso di dubbio interrompi la prova senza ripetere l’invio.
4. Ripristina la modalità e la pausa iniziali. Conserva gli esiti di prova. Non riattivare vecchie righe senza verificarle.

## Configurazione e aggiornamenti

| Dove | Impostazioni |
|---|---|
| Pannello privato | Accesso Netlify riservato. `RITMO_OWNER_EMAIL` identifica il proprietario. `RITMO_PANEL_ORIGIN` è l’origine HTTPS del pannello senza slash finale. `RITMO_ENGINE_URL` è l’origine del motore. |
| Entrambi i siti | La stessa `RITMO_MACHINE_KEY` segreta autentica le chiamate interne. Non inserirla nel frontend. |
| Motore | `SHEET_ID`, `GOOGLE_SERVICE_ACCOUNT_JSON` con accesso Editor al foglio, archivio `RITMO_SESSION_STORE` e chiave di sessione `RITMO_SESSION_KEY` oppure chiave già trasferita nel servizio. Conserva gli archivi di sessione, controllo, allegati e registro durante gli aggiornamenti. |
| Sveglia | `RITMO_ALARM_KEY` solo sul motore e in Apps Script. `RITMO_ALARM_URL` solo sul motore. Segui la [procedura Google](alarm-script/README.md). |

Non sostituire le chiavi esistenti durante un aggiornamento. Tieni segreti, sessioni e configurazioni locali fuori da Git e dai pacchetti. Se la configurazione della modalità è incompleta il motore parte in pausa e simulazione.

### Pubblicazione sui siti esistenti

Prima esegui le [prove locali](../../wa-scheduler/TEST_REPORT.md). Verifica permessi, crediti e destinazioni. Conserva gli identificativi delle ultime pubblicazioni funzionanti. Mantieni in pausa durante l’aggiornamento. Il motore usa `netlify.engine.toml`, il pannello `netlify.toml`. Il pannello comprende la PWA. Non caricare la sola cartella pubblica perché mancherebbero le funzioni.

Su Windows con PowerShell, Node 22 e CLI Netlify autenticata, verifica `deployment/engine.json` locale (campi `id` e `url`) e il sito pannello in [deploy-ritmo.ps1](../deploy-ritmo.ps1). Dalla radice del repository, solo per una sveglia già verificata, i due comandi seguenti pubblicano in produzione e consumano crediti. Esegui il secondo dopo il controllo del primo.

```powershell
./deployment/deploy-ritmo.ps1 -Target Engine -AlarmReady -Production
./deployment/deploy-ritmo.ps1 -Target Panel -Production
```

Per una versione del solo frontend basta il pannello. Controlla lo stato delle funzioni, la cadenza di `clock`, l’apertura di `/` e `/app/` e la modalità prima della prova. In caso di errore mantieni la pausa e ripristina la versione funzionante del sito interessato. Un ripristino del codice non annulla scritture su Fogli o invii già avvenuti.

Gli strumenti amministrativi che importano `netlify-admin.mjs` richiedono `NETLIFY_CLI_ROOT` impostato sulla cartella del pacchetto netlify-cli. Dipendono dalla versione della CLI. `engine-access.mjs` modifica la configurazione solo con `--apply`. `prepare-engine.mjs` serve alla prima configurazione con valori leggibili e richiede `RITMO_TEAM_SLUG` e `RITMO_ENGINE_NAME` per creare un sito. `migrate-engine.mjs` richiede l’archivio originale in `RITMO_SESSION_STORE` e blocca il vecchio worker durante la migrazione. Non servono per un aggiornamento ordinario.
