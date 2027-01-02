# Windows — fasi 44–53, 2 gennaio 2027

Node 22.24.0, cache npm locale e dati sintetici. Il pianificatore è stato sollecitato ogni 5 secondi per 61 minuti simulati dopo quattro errori. Solo tre controlli di scadenza sono stati ammessi. La prova degli avvisi GAS verifica una sola email simulata fino al diciottesimo controllo. Nessuna misurazione di crediti reali.

Chrome e Playwright per Node con endpoint intercettati. Trasferiti 13.312, 200.000, 3.900.000 e 4.000.000 byte. Rifiutati 4.000.001 byte. Verificati pannello, filtro Agenda e due cambi di ora a Roma. Prova separata con pannello e motore simulati a 4 MB, ripetizione idempotente e lettura dei file precedenti. Il percorso Python è stato aggiornato, ma il modulo Playwright per Python non era installato.

Prima del rilascio verificare in ambiente reale il foglio vuoto, i titoli personalizzati, il trasporto attraverso Netlify, gli avvisi GAS, l’invio singolo e di gruppo, il sondaggio, il recupero degli allegati e la ricezione su WhatsApp. Non eseguire due motori sullo stesso foglio.

# Windows — fasi 38–43, 1 gennaio 2027

Node 22.24.0, installazioni npm ci offline in copia isolata. Verificata la corrispondenza delle versioni installate con entrambi i lockfile. Worker 171 test, cloud 148, senza salti. Controlli sintattici su 28 file worker e 58 cloud, inclusi PWA e GAS.

Chrome con demo locale e dati sintetici. Verificati cambio di vista, chiusura della ricerca, selezione delle righe incerte, spunte e proposta delle 03:00 al ritorno all’ora solare italiana del 31 ottobre 2027. Con destinatari su due righe la copia conserva due nomi separati da punto e virgola. Due clic sulla ripresa durante una risposta sospesa producono una sola richiesta simulata.

Le prove non misurano il comportamento dei servizi esterni. Restano da verificare il rilascio effettivo e la consegna sui dispositivi.

# Windows — fasi 32–37, 1 gennaio 2027

PowerShell 7 e Node 22.24.0, installazioni da cache npm. Superati 169 test worker e 147 cloud, senza salti. Controllo sintattico su 28 file del worker e 58 del cloud, incluse PWA e sveglia GAS. Chrome con risposte simulate ha verificato anteprima, rimozione, programmazione di un PNG senza didascalia e comandi di decisione. La prova non attesta la consegna su WhatsApp.

Il limite precedente di 20 secondi interrompeva occasionalmente flow.test.mjs e resilience.test.mjs. Il limite di 60 secondi riguarda il collaudo PowerShell, senza modifiche ai tempi di invio.

Prima del rilascio verificare Node 22, disponibilità della CLI e configurazione privata di Engine. Restano le prove su servizi reali e l’installazione Linux. Non avviare un secondo motore sul foglio attivo.

## Riesame dei rilievi

F1–F5 e allegati trattati nelle fasi 32–35. F6 resta Node 22, anche se la suite precedente passa con Node 24. F7 ha già la gestione esterna degli errori di avvio. F8 mantiene il cron letterale controllato durante la preparazione. F9–F11 restano ottimizzazioni da misurare. F12 protegge dall’invalidazione durante la scrittura asincrona. F13 resta cosmetico. F14–F15 e F19 trattati. F16 conserva il ripiego configurabile. F17 smentito dallo ZIP PowerShell. F18 riguarda materiale locale escluso dal repository. F20 riserva lo spazio per la scrittura prima dell’ultima lettura per evitare attese dopo la verifica.

# Verifica di Ritmo · 31 dicembre 2026

## Collaudo ripetibile senza pubblicare

Linux, Node 22.24.0 e Chromium. Su questa revisione sono passati 169 test del worker e 142 test cloud, senza salti. La verifica Playwright è separata dai 311 test Node.

### Fase 26 · Storico e proprietà

Base di confronto 3.3.5, commit `738d6b8226b783e09c1c997b6e4a18aa3ed89b53`. Sette prove iniziali fallivano sulla base. La 3.3.6 ripristina ora e nota originali dopo 29 e 181 minuti anche offline. La modifica del testo dopo una ricerca fallita è accettata in assenza di invii e di incertezze. Verificati anche il blocco dopo un invio parziale e il rifiuto di un indirizzo cambiato per lo stesso nome. Una macchina diversa dalla proprietaria non crea il marcatore di disattivazione. La dashboard già aperta rifiuta le scritture dopo il ritiro.

### Fase 27 · Segnalazioni e scadenza

Prove con orologio simulato per la finestra di compilazione di due minuti, la rimozione dell'avviso su una riga futura e l'uscita senza falso allarme dalla coda. Verificati il codice di decisione con maiuscole miste, il fallimento di una nota e il controllo della scadenza dopo i tentativi a 5, 15 e 30 minuti. Il controllo di sola scadenza non apre una sessione WhatsApp, anche se la data è stata modificata prima della rilettura.

### Fase 28 · Interfacce e installazione

Chromium ha verificato la navigazione fra 42 righe su due pagine, il comando di eliminazione di una lista, la scheda In programma e i cambi d'ora di marzo e ottobre a Roma. Il motore rifiuta eliminazioni su revisioni obsolete e dopo la migrazione. Il test di salvataggio con risposta persa riconcilia la data in formato italiano. Verificati progetto Google ereditato e rifiuto del segnaposto.

### Fase 29 · Letture e tentativi

Una richiesta PWA con versione invariata riusa le righe in memoria. Una modifica esterna forza l'invio dei dati aggiornati. La riduzione riguarda il trasferimento dello storico e la frequenza di aggiornamento a coda lontana. Non sono stati misurati crediti reali. Con quota 429 o budget locale esaurito il client sincrono non attende un minuto. Il worker locale conserva l'attesa progressiva. Un timeout simulato nel trasporto di un file non autorizza un nuovo invio. La cache multimediale di Baileys rc14 richiede un riferimento URL e il motore passa buffer. Nessun riuso di caricamenti fra destinatari introdotto.

### Fase 30 · Sessione e continuità

Dieci modifiche simultanee di chiavi hanno prodotto una scrittura. Due ulteriori modifiche arrivate durante la prima scrittura hanno prodotto una seconda scrittura. Le conferme attendono la persistenza e un errore arriva anche alla chiusura. Il registro per destinatario conserva i propri checkpoint. Il percorso di simulazione cloud non importa più il client locale. Rimosso il QR da terminale dalle dipendenze cloud. Le due installazioni bloccano la stessa versione Baileys. Il numero di copie nella build Netlify effettiva resta da misurare.

In rc14 il gestore di richieste di ritrasmissione consulta la cache e poi `getMessage`, che per impostazione predefinita restituisce `undefined`. Il test con socket finto non dimostra che un telefono possa decifrare il messaggio dopo la chiusura. Nessuna conservazione aggiuntiva dei messaggi o ritrasmissione automatica introdotta. Vedere la checklist della candidata.

### Fase 31 · Consolidamento

Verificate sintassi JavaScript, GAS e Bash, coerenza dell'anteprima e preparazione temporanea di Engine e Panel. L'installatore è stato provato su percorsi temporanei con comandi di sistema simulati. Dopo un errore di npm il secondo tentativo con dipendenze locali ha superato i 169 test del worker. Il terzo ha rifiutato la sovrascrittura. La ripetizione è esclusa dal totale. Restano da verificare PowerShell, installazione effettiva, Google, WhatsApp, GAS e Netlify reali. Nessun deploy.

### Fase 23 · Sicurezza e integrità

Tre prove iniziali fallivano sulla 3.3.4. Sulla 3.3.5 la dashboard avviata due volte con dati fittizi non scrive più il codice in uscita. Le note semplici con H1 uguale a Note o Appunti rimangono nel foglio e fuori dai dati esposti dalle interfacce. Un sondaggio incoerente viene fermato. Una colonna già occupata impedisce la creazione di un nuovo sondaggio senza sovrascritture. Due richieste con la stessa chiave ricevono entrambe la diagnosi corretta. L'intestazione e la riga sono lette insieme anche prima del trasporto.

Il timeout nella ricerca del secondo destinatario conserva posizione e causa nel registro e nel foglio. Al ciclo successivo parte solo il destinatario mancante. Il log aggregato non contiene testo, nome o eccezione originale. Gli esiti incerti restano da verificare.

### Fase 24 · Gruppi e archivi

Con una connessione locale simulata il nome già trovato non causa un nuovo download dopo dieci minuti. Verificati anche la ricerca senza risultati, la scadenza giornaliera, gli omonimi e la rinomina. La risoluzione per nome dipende dalla ricezione delle notifiche WhatsApp. Per gruppi sensibili preferire l'ID esplicito.

| Scheda Gruppi simulata | Prima | Con la 3.3.5 |
|---|---|---|
| Elenco invariato e non vuoto | 2 scritture | 1 lettura, 0 scritture |
| Elenco ridotto ma non vuoto | 2 scritture | 1 lettura, 1 scrittura |

L'aggiornamento rifiutato non è preceduto da uno svuotamento. La prova sugli allegati conta una creazione in due richieste identiche. Le ritrasmissioni delle bozze non vengono conteggiate come nuove creazioni.

Con record sintetici uniformi e il formato corrente, il registro locale occupava 176 byte per una riga, 17.402 per 100 e 174.002 per 1.000. I record reali variano con i destinatari e la cronologia. Conservata la riscrittura atomica integrale. Restano da misurare gli archivi reali e i consumi effettivi. Nessuna cancellazione automatica.

### Fase 25 · Consolidamento

Verificati il rifiuto dei blocchi di sessione privi di durata valida, la conservazione dei blocchi precedenti non riconosciuti, la configurazione delle destinazioni e la preparazione temporanea di Engine e Panel. GAS e il controllo ordinario ogni 30 minuti rimangono invariati. Verificate sintassi Bash, JavaScript e anteprima. I 155 test del worker sono passati anche ricostruendo i file copiati dall'installatore con le dipendenze già presenti. Questa ripetizione è esclusa dal totale. PowerShell, installazione completa e servizi reali rimangono da provare.

### Fase 20 · Esiti e destinatari

Con Fogli simulato, una modifica rilevata alla chiusura dell'invio impedisce di attribuire l'esito al nuovo testo. Il registro conserva l'invio originale anche al riavvio. La lettura di controllo e la scrittura su Fogli sono operazioni separate. Non modificare la riga durante IN INVIO.

Verificate la conferma manuale dell'ultimo destinatario con WhatsApp offline e la gestione di una Rubrica irraggiungibile. I destinatari espliciti possono procedere. I nomi e i numeri senza prefisso internazionale esplicito richiedono il controllo della Rubrica. Un esito incerto resta soggetto alla decisione dell'operatore.

### Fase 21 · Avvisi e interfacce

Due destinatari consecutivi da verificare generano due avvisi distinti. I controlli ripetuti dello stesso episodio non duplicano l'avviso. Verificati anche il codice di decisione obsoleto, la correzione di una riga futura, la distinzione tra prova e invio reale, le liste escluse e gli errori della sveglia simulata. Restano GAS e il controllo di sicurezza ogni 30 minuti.

### Fase 22 · Registro cloud e preparazione

Una riga per ciclo, destinatari distinti, archivio simulato, invii riusciti. La prova in `test/resilience.test.mjs` controlla anche lo stato persistito al termine.

| Destinatari | Letture remote senza cache | Letture remote con cache | Scritture in entrambi i casi |
|---:|---:|---:|---:|
| 1 | 7 | 1 | 4 |
| 20 | 45 | 1 | 42 |
| 256 | 517 | 1 | 514 |

La cache vale solo nel singolo ciclo con accesso esclusivo alla sessione e conserva fino a 64 righe. Dopo una risposta di scrittura persa si rilegge l'archivio. I conteggi riguardano il registro su Blobs. Le chiamate a Fogli, i tempi di rete e i crediti Netlify richiedono misure separate.

Verificate con Node la preparazione temporanea, la pulizia dopo un errore e le destinazioni Panel ed Engine. Prima dell'uso reale restano da verificare lo script GAS aggiornato, gli avvisi, Google Fogli, WhatsApp e Netlify. PowerShell e l'installazione su server non sono stati eseguiti.

### Fase 17 · Ripresa e salvataggi

Con servizi simulati sono state verificate le pause prima e dopo il salvataggio del destinatario in volo, l'annullamento senza invio, l'arresto tra due destinatari e l'esclusione della vecchia riga di collaudo. Il registro conserva l'esito incerto. Con motore offline e quota trigger esaurita, GAS tenta comunque l'avviso. Un arresto forzato della piattaforma può interrompere lo script.

Il test completo PWA, pannello e motore simula il rifiuto della scrittura, la risposta persa con riga presente e l'errore ambiguo senza riga visibile. Solo un rifiuto certo può riaprire la stessa richiesta tramite aggiornamento condizionale. La nuova richiesta dopo verifica è una scelta manuale che può produrre un doppione se la prima operazione si conclude in ritardo.

### Fase 18 · Integrità

Verificati il cambio di modalità, i numeri fissi senza segno internazionale, gli anni a tre cifre, i duplicati di tipo diverso, le opzioni dei sondaggi, le decisioni con spazi, gli omonimi e una lista con un contatto errato. Una modifica in H annulla la scrittura anche quando corregge un errore precedente. Chromium ha verificato il passaggio della versione delle impostazioni e il risultato dell'abbinamento simulato dopo il nuovo caricamento.

### Fase 19 · Efficienza e preparazione

40 righe manuali immutate usano un solo lotto. Con Fogli simulato il costo per gli ID scende da 120 scritture a 3, compreso il rilascio del riferimento. La prova separata su 20 messaggi con ID già presenti resta a 122 letture e 80 scritture. Sono conteggi delle prove locali, non misure dei crediti Netlify. I riferimenti di progetto con marcatura temporale più vecchi di 24 ore vengono rimossi in gruppi di massimo 50 alla prima associazione della scheda. I riferimenti senza data, i registri di consegna, le bozze e gli allegati restano conservati.

Verificati sintassi Bash, ricostruzione dell'anteprima, preparazione temporanea Node e controlli locali delle due destinazioni. PowerShell, installazione sul server e servizi esterni restano da collaudare. Nessuna pubblicazione effettuata. Resta valida la checklist di rilascio seguente, inclusi i controlli reali sulle conferme WhatsApp.

### Fase 14 · Accettazione WhatsApp

Il test offline con Baileys 7.0.0-rc14 genera un messaggio diretto e uno di gruppo con ID concordato e stato locale PENDING. La funzione comune attende sia il ritorno dello stesso ID sia la risposta positiva del server. I test simulano conferme anticipate o tardive, ID diversi, rifiuti 463 e 479, errore notificato da Baileys, chiamata bloccata, disconnessione e timeout. I gestori temporanei vengono rimossi anche quando la promessa di invio non termina. Il registro conserva l’esito incerto al riavvio e blocca i destinatari successivi della riga.

La conferma attesta l’accettazione dal server. Restano distinti la consegna, la lettura, le conferme manuali e lo storico precedente. I timeout restano 20 secondi nel cloud e 60 nel worker locale. Il comportamento reale dell’evento interno di Baileys richiede ancora un collaudo.

### Fase 15 · Ripresa sicura

- Lista di tre destinatari con caduta dopo il primo invio. Verificati sia il ripristino immediato sia la ripresa al giro successivo per i due mancanti.
- Un caricamento interrotto può riprendere per la stessa richiesta nella fase upload. Se il file è già presente, il motore confronta nome, tipo e byte. Solo una scrittura condizionata alla versione della bozza autorizza il passaggio ad append. In caso di risposta incerta da Fogli si verifica la riga senza aggiungerla nuovamente. Le vecchie prenotazioni prive di fase restano protette.
- Nella prova con due richieste concorrenti e risposta persa viene creata una sola riga. Anche dopo la rimozione simulata della riga il riuso della stessa richiesta non produce una nuova scrittura.

### Fase 16 · Letture e interfacce

La verifica ordinaria della prenotazione legge in una richiesta la colonna F e la sola riga A:H interessata. Se la riga è stata spostata si ripete la ricerca completa. Le prove controllano modifiche, annullamenti, duplicati e spostamenti. Nel lotto simulato di 20 messaggi le chiamate restano 122 letture e 80 scritture. Si riducono i dati trasferiti con fogli lunghi, senza attribuire risparmi di quota al cambiamento.

La PWA conserva nella scheda una chiave e l’impronta dell’ultima bozza in attesa di conferma. Una ripetizione manuale identica riusa la chiave. Il controllo della coda resta attivo. Il pannello e la dashboard locale distinguono la simulazione programmata e le righe con avviso.

### Verifiche ancora aperte prima dell’uso reale

- [ ] Se la dashboard locale ha già stampato il codice nei log, sostituirlo durante l'aggiornamento come indicato nella guida. Verificare che il precedente venga rifiutato. Nessun codice operativo è stato modificato in questo collaudo.
- [ ] Controllare H1 e gli appunti preesistenti, provare gruppi rinominati o omonimi, verificare gli avvisi GAS e il controllo ogni mezz'ora. Prima di attivare il motore verificare la destinazione effettiva del pannello e del motore.

- [ ] Dopo il ripristino dei crediti e solo con autorizzazione, usare destinatari di prova controllati per messaggio diretto, gruppo, allegato e sondaggio. Verificare che ogni ID abbia una conferma positiva, una sola copia nella chat e un esito coerente nel registro e sul foglio.
- [ ] Se manca una conferma attesa, fermare il collaudo e controllare la chat. Non autorizzare il reinvio sulla sola base del timeout. Verificare anche la ricezione dopo la chiusura del socket cloud.
- [ ] Verificare in ambiente autorizzato la concorrenza degli allegati e le letture mirate di Fogli. Nessun servizio reale è stato usato per il collaudo delle fasi 14–25.

### Fase 11 · Ripresa e integrità degli invii

| Prova | Prima | Con la 3.3.1 |
|---|---|---|
| Modifica dopo prenotazione fallita senza storico | BLOCCATO | Un invio del testo corretto. Con storico parziale la modifica resta bloccata. |
| Annullamento o sospensione durante il trasporto | Nota di prenotazione obsoleta | Stato conservato e destinatari già serviti in Esito. La nota richiede ID univoco e contenuto invariato. |
| Errore 428 in ricerca o dopo avvio trasporto | Ricerca in ERRORE | Ricerca ripetibile. Esito del trasporto incerto in DA VERIFICARE, senza reinvio. |
| Timeout durante il recupero del file | ERRORE | Nuovo tentativo entro i limiti esistenti. File assente in ERRORE. |
| Righe manuali senza ID con data illeggibile o scadute e incomplete | Ignorate | Avviso sul foglio e segnalazione deduplicata nel successivo controllo GAS. |
| Numero mobile italiano con 39 senza segno + | Prefisso duplicato | Riconosciuta la forma 39 seguita da dieci cifre che iniziano per 3. Per gli altri formati internazionali usare + o 00 e celle di testo. |

### Fase 12 · Fogli e interfacce

- Cambio modalità simulato su 17 e 40 righe. Le 51 e 120 scritture precedenti diventano tre per gruppo fino a 100 righe, senza attesa del limitatore nelle due prove. I riferimenti di riga restano validi dopo un riordino. Una discordanza rilevata prima della scrittura interrompe il gruppo. La lettura e la scrittura restano operazioni distinte. I tempi reali di Google non sono misurati.
- La pulizia fallita dei metadati viene registrata separatamente. Controllare eventuali segnalazioni RILASCIO. Le date non valide sono escluse dal conteggio degli arretrati.
- La PWA distingue un rifiuto 400 da una risposta persa. Per prevenire duplicati il pannello effettua una lettura di controllo prima del salvataggio e conserva nella scheda solo l’ID di una richiesta incerta. Rivedere il foglio prima di confermare una nuova programmazione.
- GAS rimane primario con verifica ogni 30 minuti. Il motore attende la conferma fino a 5 secondi, entro il tempo residuo. Risposta simulata dopo 3 secondi confermata.

### Fase 13 · Distribuzione e limiti del collaudo

- Copia isolata dei file previsti dall’installatore Linux, inclusa la demo. Controllo sintattico e 122 test con dipendenze locali. Nessuna installazione di sistema.
- Manifesto del pacchetto controllato sui file locali. PowerShell assente, quindi creazione dello ZIP ed esecuzione degli script PowerShell restano da verificare. Nome archivio derivato dalla versione del worker.
- Migrazione simulata su archivi in memoria con allegati, liste, richieste e registro. Una destinazione divergente resta protetta. La migrazione è uno strumento iniziale e non va eseguita per aggiornare un motore già operativo.
- Nessun deploy, messaggio reale o accesso ai servizi di produzione. Verificare crediti e scadenze prima di valutare la ripresa. Per le righe già scadute o incerte verificare lo storico per destinatario.

### Fase 8 · Continuità del servizio

Le prove in [resilience.test.mjs](../deployment/netlify-probe/test/resilience.test.mjs) usano servizi simulati e il registro cifrato in memoria. A partire dal 31 dicembre 2026 alle 12 italiane, le simulazioni di 24 e 72 ore programmano un messaggio ogni ora. L’interruzione combinata impedisce i richiami di GAS e del motore durante il cambio anno. Il primo controllo successivo trova Fogli indisponibile, quello seguente incontra WhatsApp scollegato. Dopo il recupero si osservano 24 e 72 invii simulati in ordine, una sola volta per ID, con coda finale vuota. Queste prove accelerano il tempo e non misurano la disponibilità reale.

Verificati passaggio gennaio/febbraio e cambi d’ora di marzo e ottobre 2027. Per i file e i sondaggi il riavvio riprende il secondo destinatario solo se il primo successo è registrato. In assenza di conferma resta DA VERIFICARE. Altre prove coprono modifica, annullamento, riordino e rimozione fra destinatari. Una sessione sintetica viene ripristinata dopo l’arresto senza riscrivere il record. Nessun accesso alla sessione WhatsApp reale.

### Fase 9 · Costi e manutenzione (misure del 30 dicembre)

- Il pannello e la PWA ricevono l’intervallo dal codice del timer incluso nel motore. Con GAS non configurato mostrano la configurazione incompleta senza dedurre che il timer sia al minuto. Verificati i due intervalli in Chromium e nelle prove Node.
- Il 30 dicembre, dalle 00:14 alle 23:00 circa (Roma), dopo il passaggio al controllo semiorario, Netlify ha registrato 404 richieste al motore e 690 al pannello, circa 3,75 MB complessivi, 45 controlli clock, 100 richieste wake e 25 avvii dispatch-background. È una finestra della produzione precedente a questa revisione. Le chiamate non equivalgono a consegne o crediti. Il tempo fatturato dei lavori in background non è stato determinato.
- I limiti locali di 48 letture e 48 scritture al minuto sono per istanza. Confrontare il totale dei client con le [quote Sheets](https://developers.google.com/workspace/sheets/api/limits) e verificare separatamente le [quote GAS](https://developers.google.com/apps-script/guides/services/quotas). Per il progetto GAS sono previsti due trigger di modifica e normalmente al massimo un trigger temporale. Le quote residue non sono desumibili dai test locali.
- Il registro, i riferimenti drafts e gli allegati non hanno una scadenza automatica nel codice esaminato. La prova di 72 ore conserva 72 record di consegna. L’inventario reale dei blob resta da misurare. Conservare i record finché servono per ripresa, riconciliazione e storico. Nessuna eliminazione automatica introdotta. Un arresto forzato può lasciare riferimenti temporanei sul foglio.
- Il confronto dei sorgenti locali non ha rilevato file JavaScript identici dopo la normalizzazione delle terminazioni di riga. Restano intenzionali la copia delle utilità di data nella PWA e gli ingressi GAS richiamati dall’esterno. Il controllo statico non dimostra l’assenza di codice inutilizzato.
- npm audit non ha restituito segnalazioni e npm ls non ha indicato problemi nei due alberi delle dipendenze. Non sono state aggiornate dipendenze.

### Fase 10 · Candidata per il 24 gennaio 2027

L’identificativo della candidata è lo SHA completo del commit di consolidamento delle fasi 26–31. Annotarlo insieme all’esito dei test. Non usare automaticamente un main successivo. In caso di differenze confrontare le revisioni e ripetere i test sul codice da pubblicare. Nessuna pubblicazione è automatica.

- [x] Worker, cloud, controllo sintattico, Chromium, configurazioni locali Engine e Panel e prova di sessione simulata.
- [ ] Ripetere audit delle dipendenze e build effettiva nella finestra autorizzata.
- [ ] Su telefoni di prova autorizzati controllare testo individuale, gruppo, allegato e sondaggio. Verificare anche la ricezione dopo chiusura del socket e riconnessione di un destinatario offline. Confrontare ID, conferma del server e contenuto leggibile. Se appare “In attesa del messaggio”, conservare la diagnosi ed evitare il reinvio automatico.
- [ ] Confrontare SHA, versioni attive e dati sui consumi della settimana di osservazione. Controllare crediti disponibili e quote effettive prima di intervenire.
- [ ] Salvare gli identificativi dei deploy pubblicati e la versione web GAS corrente. Conservare il codice GAS precedente e verificare configurazione, cartella di lavoro e sessione senza copiare segreti.
- [ ] Verificare coda e modalità. Mettere in pausa solo nella finestra autorizzata, attendere il completamento dei lotti e controllare gli esiti incerti.
- [ ] Solo dopo autorizzazione, seguire la [guida GAS](../deployment/netlify-probe/alarm-script/README.md) per progetto e versione web, conservando URL e proprietario. Verificare Engine e poi Panel come da [guida cloud](../deployment/netlify-probe/README.md). Lo script PowerShell ha ricevuto solo verifiche statiche.
- [ ] Verificare trigger, controllo ogni 30 minuti, accesso privato, sessione e prova in simulazione sulla coda verificata. Ripristinare la modalità concordata solo dopo i controlli. Se qualcosa non torna, mantenere la pausa, ripristinare separatamente codice e versione web GAS e seguire il piano di ripristino più sotto. Non ripristinare un registro di consegna obsoleto.

### Fase 7 · Sveglia GAS e verifica periodica

Il collaudo locale usa il codice GAS del repository con servizi simulati. Una sveglia prevista tra un minuto rimane invariata dopo 50 modifiche a parità di orario e tre guasti successivi. In un’ora di indisponibilità simulata si riarmano dodici tentativi a intervalli di cinque minuti, senza rinviare la prima scadenza di recupero. Verificati anche la cancellazione, la perdita del trigger, i duplicati, la migrazione da un trigger senza orario memorizzato e gli errori di creazione, scrittura delle proprietà e pulizia.

Nel flusso completo il controllo periodico passa alla lettura diretta dopo un timeout GAS simulato. Una chiamata GAS tardiva sullo stesso lavoro lascia un solo lotto e un solo invio simulato. La prova verifica i limiti impostati e il comportamento della coda, non le latenze reali di Google o Netlify.

La configurazione del motore prevede il controllo ogni 30 minuti. Lo script PowerShell è stato verificato staticamente, senza eseguirlo. I dettagli sul ripristino e sull’aggiornamento separato della distribuzione web sono nella [guida GAS](../deployment/netlify-probe/alarm-script/README.md). Nessuna pubblicazione effettuata.

### Fase 6 · Prestazioni e riavvii

Confronto con f80d8e4 su 20 messaggi singoli già identificati, destinatario «Me stesso», trasporto senza ritardi. Le richieste Google del worker scendono da 243 a 202 (letture da 123 a 122, scritture da 120 a 80). Le attese simulate restano di 120 secondi perché il limite sulle letture resta attivo. I contatori coincidono con le richieste osservate nel client simulato.

Per lo stesso tentativo si riutilizza il riferimento temporaneo di riga. Restano la ricerca degli ID duplicati e la verifica dei valori prima di scrivere. Il rilascio avviene anche su eccezione. Una terminazione forzata del processo prima del blocco finally può lasciare metadati inutilizzati. Nessun riferimento viene riusato al riavvio. La rubrica viene letta solo se occorre risolvere nomi.

| Numeri diretti | Esecuzioni | Letture | Scritture |
|---|---:|---:|---:|
| 100 | 1 | 107 | 4 |
| 250 | 2 | 263 | 10 |
| 500 | 4 | 525 | 22 |

I test usano un intervallo fisso simulato di 5,5 secondi, un limite di 720 secondi per esecuzione e il registro cifrato in memoria. A ogni ripresa si ricrea il motore e si lanciano due chiamate concorrenti sullo stesso oggetto. Controllati ordine, unicità, completezza e rilascio dei riferimenti. La mutua esclusione tra worker separati è verificata nella suite cloud. I 500 numeri sono una prova diretta del motore. Il catalogo conserva il limite di 256 numeri per lista.

Verificati inoltre spostamento della riga, duplicazione ID, annullamento, risposta incerta e interruzione durante la registrazione. Le prove sono locali e non misurano il tempo di risposta dei servizi reali.

### Consolidamento pre-deploy del 30 dicembre

- Un arresto dopo la registrazione di tutti i destinatari si chiude come INVIATO o SIMULATO anche oltre la scadenza, con WhatsApp offline. Verificati anche lista incompleta, modifica del testo e trasporto incerto.
- Ripetendo una richiesta con lo stesso ID si conferma solo una riga univoca e coerente con la richiesta originale. Il test copre anche conflitto di contenuto, conferma tardiva della sveglia e recupero tramite controllo di sicurezza. La protezione non copre una nuova richiesta con ID diverso.
- Verificati npm run check, entrambe le suite, browser-local.py e check-target per Panel ed Engine in copie locali. npm audit non ha segnalato vulnerabilità nei due progetti. Nessuna prova con account, invii, trigger o pubblicazioni reali.

### Pubblicazione e ripristino

1. Prima di pubblicare annotare per entrambi i siti gli ID dei deploy attivi, la configurazione della sveglia e la modalità corrente. Mettere in pausa e attendere la fine del lotto attivo. Conservare foglio e registri, senza esportare credenziali.
2. Seguire la guida cloud, prima Engine e poi Panel. Verificare che il controllo di sicurezza corrisponda alla configurazione effettiva di Apps Script. Evitare due motori sullo stesso foglio.
3. In caso di regressione mantenere la pausa, ripristinare dai deploy Netlify le versioni annotate dei soli siti aggiornati, prima Panel e poi Engine. Verificare la compatibilità con i riferimenti ALLEGATO in G e con il registro corrente prima di riattivare. Non sostituire i registri con copie precedenti e non azzerare gli ID.
4. Controllare stato sessione, timer, arretrati, IN INVIO e DA VERIFICARE. Se lo stato è ambiguo lasciare in pausa e confrontare con le chat. Riattivare solo dopo la verifica della coda e della modalità.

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
