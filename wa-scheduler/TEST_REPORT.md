# Verifica di Ritmo · 30 dicembre 2026

## Collaudo ripetibile senza pubblicare

Linux, Node 22.16.0 e Chromium. Su questa revisione sono passati 106 test del worker e 65 test cloud, senza salti. La verifica Playwright è separata dai 171 test Node.

| Prova | Cosa controlla |
|---|---|
| Worker | Scadenze, riprese, destinatari, sondaggi, registri, incertezze, blocchi, permessi della dashboard e richieste a Fogli |
| Cloud | PWA, pannello, firme, sveglia, coda, gestione degli errori, conferme di scrittura, sessione e WhatsApp simulato |
| Chromium | Riarmo, composizione, allegato, sondaggio, collegamento e QR simulati, passaggio alla PWA e risposta di sveglia non confermata |
| Avvisi PWA | Margini, distanza tra testo e pulsante e ingombro della scritta a 320, 360, 375, 390, 520, 768 e 1024 pixel, anche con testo a 26 px e parole lunghe |

Dalla radice del repository, con Python 3.11 o successivo e Playwright con Chromium già installati, esegui le seguenti istruzioni. Se usi un Chromium di sistema imposta `CHROMIUM_PATH` al suo eseguibile.

```sh
cd wa-scheduler
npm ci
npm run check
npm test
cd ../deployment/netlify-probe
npm ci
npm test
python test/browser-local.py
```

Il test di flusso comprende due righe arretrate e una con tentativi esauriti, tutte già impostate su `SOSPESO` in un foglio fittizio. Verifica che la simulazione non le modifichi, che la prova personale produca una sola chiamata al destinatario fittizio e che la pausa venga ripristinata.

La prova diretta compila solo A–C, sposta l’orario e verifica una sola chiamata fittizia. Copre anche il passaggio fra prova e reale in entrambi i sensi durante la pausa. Un secondo test esegue un lotto di 20 messaggi attraverso il client Google con trasporto e tempo simulati, controllando separatamente le finestre di lettura e scrittura.

Chromium verifica anche l’arrivo di risposte vecchie dopo il salvataggio e il ripristino dopo un errore 404. La demo viene aperta nel browser e provata con decisioni errate, valide e ripetute. `npm run check` controlla la sintassi dei moduli e confronta la demo con la generazione in memoria. Per rigenerarla usa `npm run build-preview`.

Le prove sostituiscono le chiamate ai servizi con risposte controllate. Non dimostrano l’accesso agli account né la ricezione su un telefono. PowerShell non è stato eseguito su Linux. La [prova in produzione](../deployment/netlify-probe/README.md#prova-controllata) usa una coda controllata e va tenuta separata dalle prove automatiche.

## Archivio · WA Scheduler 2.0.1, solo worker locale

Data: 17 novembre 2026. Ambiente di esecuzione: Windows, PowerShell 7.

### Risultati automatici storici

- **71 test passati, zero fallimenti**, con Node **22.16.0** (versione minima dichiarata).
- Stessi **71 test passati** con Node **24.12.0**.
- Verifica sintattica di tutti i file JavaScript, inclusa l'anteprima HTML autonoma, e coerenza di versione/engines fra package.json e package-lock.json.
- Installazione con lockfile e caricamento reale di `@googleapis/sheets` e `@whiskeysockets/baileys`: riusciti. Nessuna connessione ai due servizi.
- `npm audit --omit=dev`: **zero vulnerabilità note** alla data della verifica. Non equivale a una garanzia di assenza di difetti.

### Copertura storica

| Area | Test |
|---|---:|
| Scheduler, parsing, invii ordinati, scadenze, simulazione, gruppi e destinatari | 27 |
| Conferme per singolo destinatario, crash, registro durabile, blocchi, coordinatore, connessione | 31 |
| API dashboard, token, origine/Host, append senza retry dopo risposta persa | 8 |
| Adattatore Sheets, rilettura completa, ID duplicati, colonna Azione, migrazione | 5 |

Le modifiche a test preesistenti riflettono politiche esplicite: ID duplicati bloccati invece di rinominati automaticamente; conferma per destinatario invece di cambio del solo Stato; blocco SQLite che resta su disco; niente deduzione della vitalità di un altro worker dal suo timestamp.

Le verifiche aggiuntive riproducono sia un errore sincrono di invio sia un timeout dopo una richiesta accettata; nessuno dei due viene ritentato alla cieca. Il caso Mario/Anna/Luca prova che `RICEVUTO` salta Anna e continua con Luca, mentre `NON RICEVUTO` ritenta Anna senza duplicare Mario. Sono verificati anche un codice decisionale vecchio, un errore di disco prima/dopo l'invio e il recupero di un checkpoint in volo.

Il blocco locale è verificato fra **due processi reali**, con terminazione improvvisa del proprietario e successiva riacquisizione. Il coordinatore Firestore è verificato con un adattatore REST simulato che applica creazione condizionale e controllo di versione. La riconnessione è verificata con socket ed eventi simulati, comprese eccezioni alla riapertura, backoff, 401 e arresto senza timer residui.

### Interfaccia locale

Verifica manuale nella demo del browser:

- caricamento di agenda e stati, creazione di un messaggio fittizio e aggiornamento dei conteggi;
- filtro Da verificare e conferma ricevuta per Anna;
- anteprima del testo nella composizione;
- desktop e breakpoint mobile 390 × 844, senza overflow orizzontale del documento;
- layout, leggibilità e controlli della demo.

`ritmo-demo.html` contiene risorse inline e un adattatore locale in memoria. È un'anteprima con dati fittizi; non è la versione collegata ai servizi. La verifica visuale è stata eseguita sulla dashboard HTTP; il file autonomo condivide UI e stili, ed è stato verificato sintatticamente.

### Non eseguito nel novembre 2026

- Abbinamento a un account WhatsApp reale, ricezione sul secondo numero o gruppo reale.
- Autenticazione effettiva del service account, quote e permessi del foglio reale.
- Creazione/lettura del documento nel Firestore reale.
- Deploy su Oracle/Linux o benchmark RAM della VM Micro.
- Certificazione completa WCAG, test con tutti gli screen reader o ogni browser.

Questi punti richiedono il tuo ambiente. Il pacchetto resta predefinito su `DRY_RUN=true`; la procedura di collaudo reale è nel README §5. Un esito incerto richiede sempre una decisione consapevole: non è tecnicamente possibile garantire un singolo invio certo su un protocollo che non conferma l'esito.
