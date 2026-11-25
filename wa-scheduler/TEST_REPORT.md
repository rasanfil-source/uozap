# Verifica · Ritmo / WA Scheduler 2.0.1

Data: 17 novembre 2026. Ambiente di esecuzione: Windows, PowerShell 7.

## Risultati automatici

- **71 test passati, zero fallimenti**, con Node **22.16.0** (versione minima dichiarata).
- Stessi **71 test passati** con Node **24.12.0**.
- Verifica sintattica di tutti i file JavaScript, inclusa l'anteprima HTML autonoma, e coerenza di versione/engines fra package.json e package-lock.json.
- Installazione con lockfile e caricamento reale di `@googleapis/sheets` e `@whiskeysockets/baileys`: riusciti. Nessuna connessione ai due servizi.
- `npm audit --omit=dev`: **zero vulnerabilità note** alla data della verifica. Non equivale a una garanzia di assenza di difetti.

## Copertura

| Area | Test |
|---|---:|
| Scheduler, parsing, invii ordinati, scadenze, simulazione, gruppi e destinatari | 27 |
| Conferme per singolo destinatario, crash, registro durabile, blocchi, coordinatore, connessione | 31 |
| API dashboard, token, origine/Host, append senza retry dopo risposta persa | 8 |
| Adattatore Sheets, rilettura completa, ID duplicati, colonna Azione, migrazione | 5 |

Le modifiche a test preesistenti riflettono politiche esplicite: ID duplicati bloccati invece di rinominati automaticamente; conferma per destinatario invece di cambio del solo Stato; blocco SQLite che resta su disco; niente deduzione della vitalità di un altro worker dal suo timestamp.

Le verifiche aggiuntive riproducono sia un errore sincrono di invio sia un timeout dopo una richiesta accettata; nessuno dei due viene ritentato alla cieca. Il caso Mario/Anna/Luca prova che `RICEVUTO` salta Anna e continua con Luca, mentre `NON RICEVUTO` ritenta Anna senza duplicare Mario. Sono verificati anche un codice decisionale vecchio, un errore di disco prima/dopo l'invio e il recupero di un checkpoint in volo.

Il blocco locale è verificato fra **due processi reali**, con terminazione improvvisa del proprietario e successiva riacquisizione. Il coordinatore Firestore è verificato con un adattatore REST simulato che applica creazione condizionale e controllo di versione. La riconnessione è verificata con socket ed eventi simulati, comprese eccezioni alla riapertura, backoff, 401 e arresto senza timer residui.

## Interfaccia

Verifica manuale nella demo del browser:

- caricamento di agenda e stati, creazione di un messaggio fittizio e aggiornamento dei conteggi;
- filtro Da verificare e conferma ricevuta per Anna;
- anteprima del testo nella composizione;
- desktop e breakpoint mobile 390 × 844, senza overflow orizzontale del documento;
- layout, leggibilità e controlli nelle schermate salvate in `docs/`.

`ritmo-demo.html` contiene risorse inline e un adattatore locale in memoria. È un'anteprima con dati fittizi; non è la versione collegata ai servizi. La verifica visuale è stata eseguita sulla dashboard HTTP; il file autonomo condivide UI e stili, ed è stato verificato sintatticamente.

## Non eseguito

- Abbinamento a un account WhatsApp reale, ricezione sul secondo numero o gruppo reale.
- Autenticazione effettiva del service account, quote e permessi del foglio reale.
- Creazione/lettura del documento nel Firestore reale.
- Deploy su Oracle/Linux o benchmark RAM della VM Micro.
- Certificazione completa WCAG, test con tutti gli screen reader o ogni browser.

Questi punti richiedono il tuo ambiente. Il pacchetto resta predefinito su `DRY_RUN=true`; la procedura di collaudo reale è nel README §5. Un esito incerto richiede sempre una decisione consapevole: non è tecnicamente possibile garantire un singolo invio certo su un protocollo che non conferma l'esito.
