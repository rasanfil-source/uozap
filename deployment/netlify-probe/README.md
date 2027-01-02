# Ritmo in cloud

## Programmare e controllare

1. Apri `/app/` sul sito del pannello. Se l’icona del telefono apre il pannello, apri prima `/app/` nel browser e installa da quella pagina. La PWA richiede una connessione per salvare e non accoda copie offline.
2. In **Scrivi** scegli destinatario, testo e orario futuro in `Europe/Rome`. «Me stesso» indica l’account WhatsApp collegato e ha precedenza su una voce omonima in Rubrica. Più destinatari separati da `;` ricevono messaggi individuali.
3. Controlla **Messaggi → In programma** e poi **Storico**. «Aggiorna» rilegge i dati. Se la sveglia non è confermata o il salvataggio ha esito incerto, cerca la riga anche nel foglio prima di riprovare. Non creare una seconda copia per sbloccare la prima.
4. Per il QR, la modalità o la pausa apri **Opzioni → Pannello di controllo**. Scegli **Verifica collegamento**. Se serve un nuovo abbinamento scegli **Collega dispositivo** e scansiona il QR ancora valido da WhatsApp → Dispositivi collegati. Attendi l’esito prima di ripetere. L’ultima elaborazione, anche simulata, non conferma che il telefono sia collegato.

Per un numero diretto usa il prefisso internazionale con `+` o `00` e formatta la cella come testo. Evita nomi della Rubrica simili a numeri di telefono, identificativi WhatsApp o elenchi di destinatari. Se manca l'accesso alla Rubrica, i numeri senza prefisso esplicito devono attendere il controllo di eventuali omonimi.

Lascia invariata una riga **IN INVIO**. Se una modifica viene rilevata dopo la partenza, verifica l'esito originale nella chat prima di creare una nuova riga. Per **DA VERIFICARE** usa il codice riportato nell'esito corrente. Due destinatari della stessa lista possono richiedere due decisioni successive.

Dal pannello puoi anche programmare un sondaggio con due opzioni diverse, entrambe selezionabili, oppure un allegato JPEG, PNG, PDF, DOC o DOCX fino a 4.000.000 byte. Le liste accettano fino a 256 numeri internazionali distinti. Dopo la migrazione delle liste su Fogli usa il collegamento di gestione del pannello. Se una lista cambia durante la composizione riapri e ricontrolla i destinatari. Le righe già salvate mantengono i destinatari registrati.

## Programmare direttamente da Google Fogli

Apri la scheda **Messaggi** e usa una riga nuova. Puoi farlo anche dal telefono, senza aprire la PWA.

| A · Data e ora italiana | B · Destinatario | C · Testo |
|---|---|---|
| 15/02/2027 10:30 | Me stesso | Ricordami la riunione |

Scegli una data futura. Usa il formato `gg/mm/aaaa hh:mm` e conserva il prefisso internazionale dei numeri formattando B come testo normale. Puoi scrivere un nome della Rubrica, un numero, un gruppo o più destinatari separati da punto e virgola. Un numero esplicito ha la precedenza su una voce omonima della Rubrica. Lascia **D–H vuote**. Conserva intestazione e storico. Per allegati e sondaggi usa il pannello.

Con la programmazione attiva, la modifica di `Messaggi` fa ricalcolare la sveglia da Apps Script. In modalità reale una riga futura può avere F vuota fino all’elaborazione. Se sposti l’orario di una riga ancora da prenotare, la sveglia viene ricalcolata. La PWA visibile rilegge la coda ogni minuto e ogni tre minuti se vuota. Puoi sempre premere **Aggiorna**.

Puoi scrivere durante una pausa. Alla ripresa conta l’orario originale. Ogni cambio di modalità lascia la programmazione in pausa. Prima del cambio il motore assegna gli ID mancanti alle righe manuali in attesa, conservando la modalità in cui le trova. Evita modifiche contemporanee durante il cambio. Verifica le vecchie righe importate o con ID non standard. Per riprendere in modalità reale il pannello mostra anche gli arretrati e chiede conferma. Se la coda cambia nel frattempo, ricontrollala.

## Foglio e recupero

Il pannello mostra 40 righe per pagina, con le programmazioni e le verifiche in testa. Usa Precedenti e Successivi per scorrere tutte le pagine. Mantieni le schede `Messaggi`, `Rubrica` e `Gruppi`. Per una riga di testo manuale usa solo A (data e ora), B (destinatari) e C (testo). D ed E contengono stato ed esito, F l’ID, G l’eventuale decisione e H i dati dei sondaggi. Consulta lo [schema completo](../../wa-scheduler/README.md#2-il-foglio). Non ordinare fisicamente né cancellare le righe durante il lavoro del motore.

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

### Ripresa e costi

La prenotazione registra l’identità della riga prima di scrivere `IN INVIO`. Il motore recupera un’interruzione precedente al trasporto soltanto se registro, tentativo, modalità e contenuto coincidono. Un timeout durante la ricerca del numero può essere ritentato. Un invio con conferma mancante resta in verifica. Se il salvataggio è riuscito ma la sveglia tarda, conserva la riga e controlla il timer.

Ogni istanza del worker limita separatamente letture e scritture su Fogli a 48 per finestra mobile di 60 secondi. Altri processi possono consumare quota sullo stesso account. In caso di coda lunga sono possibili ritardi. I registri, le chiavi delle richieste e gli allegati non vengono eliminati automaticamente. Prima di ogni pulizia verifica le dipendenze dalle righe pendenti o con esito incerto e conserva una copia di sicurezza.

## Prova controllata

Una riga con ID di prova non viene inviata realmente. Una riga con ID reale generato da Ritmo rimane in attesa durante le simulazioni. I tentativi esauriti sulla stessa riga invariata restano bloccati anche cambiando modalità. Prima di una prova metti in pausa, controlla il foglio e isola le altre righe con `SOSPESO` dopo averne verificato gli esiti.

1. Seleziona **Simulazione**, crea una sola riga futura di prova e riprendi. Verifica che il motore aggiorni la riga fino a `SIMULATO` senza traffico verso il destinatario.
2. Metti in pausa, verifica il collegamento WhatsApp e ricontrolla la coda. Solo dopo l’autorizzazione all’invio reale seleziona **Invii reali**, crea una nuova riga futura per **Me stesso** e riprendi.
3. Controlla `INVIATO` nel foglio e una sola copia nella chat personale. Dalla 3.3.2 il successo automatico richiede l’accettazione del server per lo stesso ID. La consegna al dispositivo rimane da verificare. In caso di dubbio interrompi la prova senza ripetere l’invio.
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

La cadenza normale di `clock` è ogni 30 minuti anche senza `-AlarmReady`. Il timer al minuto richiede `-MinuteFallback` esplicito, solo sul motore. Per aggiornare GAS segui la [procedura della sveglia](alarm-script/README.md). Il deploy Netlify non aggiorna Apps Script.

Per una versione del solo frontend basta il pannello. Controlla lo stato delle funzioni, la cadenza di `clock`, l’apertura di `/` e `/app/` e la modalità prima della prova. In caso di errore mantieni la pausa e ripristina la versione funzionante del sito interessato. Un ripristino del codice non annulla scritture su Fogli o invii già avvenuti.

Gli strumenti amministrativi che importano `netlify-admin.mjs` richiedono `NETLIFY_CLI_ROOT` impostato sulla cartella del pacchetto netlify-cli. Dipendono dalla versione della CLI. `engine-access.mjs` modifica la configurazione solo con `--apply`. `prepare-engine.mjs` serve alla prima configurazione con valori leggibili e richiede `RITMO_TEAM_SLUG` e `RITMO_ENGINE_NAME` per creare un sito. `migrate-engine.mjs` richiede l’archivio originale in `RITMO_SESSION_STORE` e blocca il vecchio worker durante la migrazione. Non servono per un aggiornamento ordinario.

## Controlli prima del salvataggio

Configura manualmente sul pannello in produzione `RITMO_OWNER_EMAIL` e `RITMO_PANEL_ORIGIN` prima di usare `prepare-engine.mjs`. Lo script controlla la presenza delle variabili. Se le impostazioni cambiano mentre scrivi nel pannello, copia la bozza, aggiorna e riapri la composizione. La PWA accetta 1000 caratteri per i destinatari manuali, il motore 12000. Per liste di distribuzione il limite è 256 numeri. La domanda di un sondaggio richiede da 1 a 255 caratteri.

In simulazione «Me stesso» usa una identità personale fittizia riservata anche in presenza di un omonimo in Rubrica. La prova non verifica il collegamento reale.

## Salvataggi e dati manuali dalla 3.3.3

Se Ritmo indica che il foglio ha rifiutato la riga puoi riprovare. Se il salvataggio è incerto, mantieni aperta la scheda, verifica il foglio e conserva gli stessi dati. Ritmo tenta di riconoscere la riga. Crea una nuova richiesta soltanto se hai escluso che la prima sia già stata registrata o sia ancora in corso. Per due allegati allo stesso orario e per gli stessi destinatari verifica personalmente che siano file diversi. La colonna G contiene un riferimento e non permette di confrontare i file.

Usa il formato testo per i numeri e scrivi il prefisso internazionale con `+` oppure `00`. Un numero italiano che inizia con `390` senza segno viene rifiutato perché ambiguo. Per nomi brevi composti solo da cifre controlla prima la Rubrica. Una lista con voci non valide viene esclusa per intero dal catalogo fino alla correzione. Gli omonimi con recapiti diversi sono esclusi dai suggerimenti.

La preparazione della pubblicazione richiede le dipendenze installate nelle due cartelle del progetto e spazio temporaneo per copiarle. Il comando di pubblicazione resta riservato al rilascio autorizzato.

## Gestione dei dati e configurazione nella 3.3.5

- Il cloud usa `Europe/Rome` e le schede `Messaggi`, `Rubrica` e `Gruppi` definite in `sheet-config.mjs`. Le opzioni locali non cambiano questi valori. PWA e GAS richiedono la stessa convenzione.
- Nei vecchi fogli con H1 uguale a `Note` o `Appunti`, una nota testuale semplice resta nel foglio e viene esclusa dai dati del sondaggio. Gli ID di sondaggio o i contenuti strutturati incoerenti richiedono verifica. Prima di creare sondaggi sposta gli appunti in una colonna libera dopo H e libera H, intestazione compresa.
- In Esito, le posizioni dei destinatari partono da 1. I log dei tentativi riportano i conteggi per categoria. La diagnosi non autorizza il reinvio di un messaggio incerto.
- I nomi dei gruppi vengono ricontrollati per ogni nuova sessione cloud. La scheda Gruppi viene riscritta solo se cambia o se manca il riferimento temporale. La data indica l'ultima scrittura. Un errore di sincronizzazione viene segnalato nei log.
- I log `Ritmo archivio` misurano le creazioni confermate di allegati e bozze. `encryptedBytes` misura i byte dell'allegato cifrato e codificato. `initialBytes` misura il JSON iniziale della bozza. Una risposta persa può lasciare una creazione fuori dal conteggio. Le modifiche successive, i dati già presenti e lo spazio fatturato richiedono una misura separata.
- Nessuna cancellazione automatica. Prima di valutare una rimozione occorre riconciliare foglio, allegati, richieste e storico, escludere utilizzi pendenti, riprendibili o incerti e verificare un backup ripristinabile. I riferimenti che impediscono una seconda programmazione o consegna vanno preservati anche dopo la chiusura.
- `targets.json` contiene l'ID del pannello usato dagli strumenti di amministrazione, dal controllo della destinazione e dallo script PowerShell. L'ID motore resta nel file locale `deployment/engine.json`. In GAS verifica la proprietà `RITMO_PANEL_URL` come indicato nella guida della sveglia. Il controllo ordinario resta ogni 30 minuti.

## Programmazioni e consumi nella 3.3.6

- Restano l'attivazione tramite Apps Script e la verifica ogni 30 minuti. Una riga manuale senza ID e senza data ha due minuti dal primo controllo per completare la compilazione. Una data illeggibile viene segnalata subito. In modalità reale una riga manuale futura ancora senza ID può essere completata fino all'orario previsto. La correzione di una riga futura consente di togliere l'avviso al controllo successivo.
- Dopo l'isolamento, al primo controllo oltre il ritardo massimo è ammessa una verifica per registrare la scadenza della riga ancora in attesa. Il controllo non effettua invii e non supera una pausa o uno stop del servizio. Una mancata annotazione è distinta da un esito di invio non scritto.
- Prima della migrazione sono disponibili al massimo 30 liste salvate. Da **Importa lista** si può selezionare una lista ed eliminarla dopo conferma. La modifica viene rifiutata se la lista è cambiata o è già stata trasferita. Le programmazioni salvate mantengono i propri destinatari. Dopo la migrazione gestisci le liste nel foglio.
- La PWA visibile aggiorna la coda ogni tre minuti se vuota o con sole righe regolari distanti più di cinque minuti, ogni minuto negli altri casi. Restano i controlli al ritorno nella pagina e prima del salvataggio. Il motore legge comunque il foglio a ciascuna richiesta. Riutilizza le righe già visualizzate solo se l'impronta di foglio e contenuto coincide. Lo stato del servizio è sempre aggiornato con la risposta corrente.
- La conferma WhatsApp vale come accettazione del server. Per un allegato il limite cloud di 20 secondi comprende anche il caricamento tramite la libreria. Un errore dopo l'avvio del trasporto richiede verifica. Il recupero del file dall'archivio avviene prima del trasporto e può essere ripetuto se il guasto è temporaneo.

## Conferme e allegati nella 3.3.7

Nel dettaglio dello storico della PWA o nella riga del pannello, verifica la chat del destinatario indicato prima di scegliere RICEVUTO o NON RICEVUTO. La seconda scelta può far ripartire il messaggio. Una consegna tardiva può generare un duplicato. Il comando registra la decisione in G. Il motore la applica al ciclo successivo se la programmazione è attiva. In caso di errore aggiorna il foglio e verifica G prima di ripetere l’operazione.

RIPRENDI richiede una riga PARZIALE o ERRORE con registro coerente, senza destinatario incerto e nei limiti di ritardo. Il motore conserva le consegne registrate.

| Funzione | PWA | Pannello cloud | Dashboard locale |
|---|---|---|---|
| Conferma e ripresa | Sì | Sì | Sì, registro locale |
| Nuovo allegato | Graffetta | Selettore file | Usare il percorso cloud per le righe cloud |
| Abbinamento cloud | Dal pannello | Sì | Sessione indipendente |

La graffetta ammette JPEG, PNG, PDF, DOC e DOCX fino a 4.000.000 byte. È possibile omettere il testo. Un file non viene copiato da una vecchia riga. Se il salvataggio è incerto verifica lo storico prima di creare una nuova richiesta.

## Novità operative della 3.3.9

- Per un nuovo foglio eseguire l’installazione GAS prima di usare la PWA. La prima riga è riservata ai titoli. Prima di aggiungere un messaggio il cloud verifica A1:H1, conserva i titoli personalizzati, inserisce i titoli se la riga è vuota e rifiuta una prima cella che appare una data. Se la prima programmazione si trova già in riga 1, sospendere le operazioni, controllare la chat e sistemare i titoli prima della ripresa.
- In una cella numerica di Fogli il numero intero può significare sia data senza ora sia mezzanotte. Entrambi i motori sospendono queste programmazioni con una nota. Per indicare mezzanotte scrivere come testo, ad esempio digitando **'15/02/2027 00:00** con l’apostrofo iniziale in Google Fogli, oppure usare il pannello o la PWA. Le nuove programmazioni delle interfacce salvano data e ora come testo. Ricontrollare le eventuali programmazioni a mezzanotte già inserite a mano.
- Per cambiare modalità completare prima le righe manuali parziali senza ID. Restano separati i registri di simulazione e invio reale.
- IN INVIO BLOCCATO richiede di verificare la chat e il registro. Non creare una seconda riga per aggirare il blocco. Dopo i tentativi ordinari continuano i controlli di riconciliazione ogni mezz’ora. Una verifica di scadenza rinviata non può richiamare subito la stessa riga.
- Il limite per un allegato è 4.000.000 di byte. Il limite di 16.000 caratteri della PWA riguarda i dati senza allegato. I nuovi file sono salvati in un contenitore binario cifrato. Il motore 3.3.9 legge anche il formato precedente. Nessuna riscrittura o cancellazione automatica dei vecchi file. Un motore precedente non sa leggere i nuovi file binari. Aggiornare prima il motore e poi il pannello, mantenendo la pausa durante il passaggio. Prima di un eventuale ritorno alla versione precedente verificare i file in coda.
