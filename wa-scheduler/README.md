# Ritmo · Worker e dashboard sul server locale

Per Netlify e la PWA segui la [guida cloud](../deployment/netlify-probe/README.md). Firestore e il ciclo locale ogni 30 secondi riguardano il worker autonomo. Non avviarlo sul foglio già affidato al cloud.

Programma messaggi WhatsApp dal tuo numero attraverso un foglio Google. Un worker Node.js mantiene l'abbinamento Baileys e lavora in sequenza. Puoi usare solo il foglio, oppure la dashboard privata **Ritmo** inclusa nel progetto.

**Primo avvio sempre in prova.** `.env.example` contiene `DRY_RUN=true`. Soltanto il valore esatto `DRY_RUN=false` abilita gli invii reali: `0`, `no`, `FALSE`, valori vuoti o con spazi restano in prova. Non sono inclusi credenziali, sessioni WhatsApp o destinatari reali.

**Stato della verifica:** test locali con servizi simulati e verifica della dashboard nel browser. L'accesso reale a WhatsApp, Sheets e Firestore deve essere collaudato con il tuo account. Leggi `TEST_REPORT.md` e `QUICKSTART.md`.

## 1. Esplora l'interfaccia

Con Node **22.16.0 o successivo**, dalla cartella del progetto:

```text
npm run demo
```

Apri http://127.0.0.1:3000. La demo non richiede installazione delle dipendenze, account o `.env`: i dati sono fittizi, vivono in memoria e spariscono chiudendo il server. `ritmo-demo.html` è anche un'anteprima autonoma che puoi aprire con un doppio clic. Non invia e non salva su Google.

L'interfaccia comprende agenda filtrabile per giorno e stato, ricerca, composizione con anteprima, rubrica in lettura, attività e verifica del singolo destinatario incerto. È responsive e non carica font, analytics o librerie da server esterni.

## 2. Il foglio

Il programma crea le schede `Messaggi`, `Rubrica`, `Gruppi` se mancano. Le colonne di `Messaggi` sono:

| Colonna | Contenuto |
|---|---|
| A | Data e ora, `gg/mm/aaaa hh:mm` nel fuso `TIMEZONE` |
| B | Destinatario o destinatari separati da `;` |
| C | Testo |
| D | Stato, compilato dal worker |
| E | Esito, compilato dal worker |
| F | ID, compilato dal worker; lascialo vuoto nelle nuove righe |
| G | Azione per decidere su un esito incerto |
| H | Sondaggio JSON, riservata al programma. L’intestazione può essere aggiunta al primo sondaggio. Lasciala vuota per i testi |

**Fogli preesistenti.** Per le annotazioni in H sono riconosciute le intestazioni `Note` e `Appunti`, anche in minuscolo. Restano esclusi gli ID `poll-` e i contenuti che potrebbero rappresentare un sondaggio, inclusi frammenti con parentesi graffe, quadre o virgolette doppie. I dati originali restano nel foglio. Per usare i sondaggi sposta gli appunti in una colonna libera da I in poi e libera H, intestazione compresa. Non rinominare la colonna di un sondaggio attivo. Con H1 vuota e dati presenti, i contenuti devono essere sondaggi validi.

Un errore temporaneo in fase di ricerca o un invio sicuramente non partito può lasciare la riga in `DA INVIARE`. L'esito indica le posizioni dei destinatari in B, contando da 1 e ignorando le voci vuote. Un esito incerto richiede sempre una verifica della chat.

Per 5–6 messaggi allo stesso gruppo inserisci altrettante righe con la stessa data/ora: partono nell'ordine delle righe, con una pausa configurata di 3–8 secondi fra gli invii. Le richieste di rete possono aggiungere tempo. Il controllo ogni 30 secondi significa che la precisione non è al secondo.

In B «Me stesso» indica l’account collegato e prevale sulla Rubrica. Puoi anche scrivere un nome della Rubrica, un numero con `+` o `00`, il nome esatto di un gruppo o un JID esplicito. Con più destinatari ognuno riceve un invio separato. Gli alias che risolvono allo stesso JID vengono deduplicati. Un messaggio a un gruppo è un invio al gruppo, non un invio per membro.

**Formatta B, C, F, G e i numeri della Rubrica come testo normale** in Google Sheets: preserva `+`, zeri iniziali e testi. Un numero locale senza `+`/`00` riceve `DEFAULT_COUNTRY_CODE` (39). Per numeri internazionali usa sempre `+39…`, `+44…` ecc.

`Rubrica`: A nome, B numero internazionale, JID o nome esatto di gruppo. `Gruppi`: elenco di nome e ID dei gruppi, compilato dal worker reale. Gruppi omonimi richiedono il JID della scheda Gruppi, copiato in Rubrica: il programma non indovina.

Non modificare una riga `IN INVIO`. Per consultare in altro ordine usa le **visualizzazioni filtrate** del foglio. Prima di ordinare fisicamente, inserire o eliminare righe ferma il worker: l'API Sheets non fornisce una transazione fra ricerca dell'ID e scrittura della posizione. La rilettura di ID, firma e contenuto prima di ogni invio riduce i rischi, ma non rende transazionali le modifiche manuali del foglio.

Le date inesistenti e le ore locali inesistenti/ambigue nel cambio dell'ora sono rifiutate. Per esempio `29/03/2026 02:30` e `25/10/2026 02:30` non vengono interpretate silenziosamente: scegli un orario non ambiguo.

## 3. Google: Sheets e coordinamento fra server

Per impedire invii da due installazioni serve un punto di coordinamento condiviso. Questa versione usa **un documento Firestore** per assegnare il foglio a un'installazione. Non usa una scadenza automatica: un secondo server non può assumere il controllo mentre il primo è isolato dalla rete.

1. Crea un progetto Google Cloud dedicato. Abilita **Google Sheets API** e **Cloud Firestore API**.
2. Crea un service account e scarica la chiave JSON. Copiala in `secrets/service-account.json` e non condividerla.
3. Condividi il foglio con il `client_email` del service account, ruolo **Editor**.
4. Crea Firestore **Standard, Native mode**, database `(default)`. Per iniziare senza fatturazione puoi aggiungere lo stesso progetto nella console Firebase e usare il piano gratuito Spark. Usa un progetto dedicato; non attivare servizi a pagamento per questo worker.
5. Assegna al service account il ruolo IAM **Cloud Datastore User** (`roles/datastore.user`) nel progetto. L'accesso server avviene tramite IAM. I client web devono restare esclusi: `firestore.rules` mostra regole che negano ogni accesso pubblico. Non sovrascrivere le regole di altri progetti/app.
6. `GOOGLE_PROJECT_ID` può restare vuoto: viene letto dal JSON. **Tutte le copie che usano lo stesso foglio devono usare lo stesso progetto/database Firestore.** Configurare coordinatori differenti separa deliberatamente la protezione.

L'assegnazione si trova in `wa_scheduler_owners/<sha256 dell'ID foglio>`. Contiene solo identità dell'installazione e hostname, non testi, numeri o credenziali. La prima installazione la crea atomicamente. Un'altra installazione viene bloccata prima di collegare WhatsApp, anche se possiede lo stesso foglio.

Il blocco locale usa una transazione SQLite mantenuta aperta: viene rilasciata dal sistema operativo anche dopo un arresto improvviso. Il file `data/worker-lock.sqlite` **non va cancellato**. Conserva `data/` su un disco locale, non su OneDrive, cartelle condivise, NFS o sincronizzazioni concorrenti. L'implementazione usa `node:sqlite`, disponibile senza flag da Node 22.16; Node può mostrare un avviso di funzionalità sperimentale.

Firestore offre quote gratuite; non sono una garanzia contrattuale immutabile. Il polling standard comporta circa 2.880 letture al giorno più le verifiche prima degli invii, da confrontare con le quote effettive del progetto. Sheets ha quote al minuto; il volume previsto è ridotto, ma righe errate a migliaia e molte scritture possono consumarle. Il programma applica attese crescenti agli errori transitori di Sheets. Consulta [Firestore](https://firebase.google.com/docs/firestore/quotas) e [Sheets](https://developers.google.com/workspace/sheets/api/limits).

## 4. Installazione e primo DRY_RUN

Dopo aver creato e configurato `.env`, esegui `npm run preflight`. Il comando elenca i requisiti locali mancanti senza effettuare accessi ai servizi. Se i sorgenti sono sincronizzati, imposta `DATA_DIR` e `GOOGLE_KEY_FILE` a percorsi assoluti su disco locale, fuori da OneDrive. Con `DATA_DIR` configurato, tutti i riferimenti a `data/` in questa guida indicano quella cartella effettiva.

Su una VM Ubuntu/Linux con Node 22.x dalla 22.16 in poi:

```bash
cd ~/wa-scheduler
npm ci --omit=dev
mkdir -p secrets
# Copia secrets/service-account.json senza pubblicarlo.
cp .env.example .env
chmod 700 secrets
chmod 600 .env secrets/service-account.json
# Modifica .env: SHEET_ID; lascia DRY_RUN=true.
npm run preflight
npm run check
npm test
npm start
```

Su Windows, per preparare `.env` usa PowerShell 7:

```text
pwsh.exe -NoLogo -NoProfile -Command "Copy-Item -LiteralPath '.env.example' -Destination '.env'"
```

Scrivi **solo righe di prova** con orario di pochi minuti successivo. Il worker usa `data/state.dryrun.json` e scrive `SIMULATO`. Non si collega a WhatsApp: accetta nomi/numero fittizi e non verifica che esistano realmente. Questa prova verifica Google, la pianificazione e gli aggiornamenti del foglio, non il protocollo WhatsApp.

Per l’invio reale controlla la coda, passa a `DRY_RUN=false` a worker fermo e crea una nuova programmazione con un nuovo ID. Conserva le righe `SIMULATO`. Gli ID assegnati in simulazione dalla dashboard o dal worker alle righe manuali restano di prova anche nel motore reale. Prima di cambiare configurazione controlla le righe ancora prive di ID. Il worker locale conosce solo la modalità in cui le legge. Per i messaggi con allegati serve il motore cloud. Il worker locale non dispone del suo archivio.

Per systemd usa una sola coppia di servizi. Gli esempi in `wa-scheduler/` usano l’utente `ubuntu` e il file `/home/ubuntu/wa-scheduler/.env`. Gli esempi in `deployment/` usano l’utente `ritmo`, il codice in `/opt/ritmo` e `/etc/ritmo/ritmo.env`. Per la prima installazione usa la chiave JSON del service account Google a cui hai condiviso il foglio. Indicane il percorso privato in `GOOGLE_KEY_FILE`. Non aggiungerla a Git.

## 5. Abbinamento e prova reale controllata

1. Arresta la modalità prova. Nel foglio lascia in coda soltanto messaggi a **un tuo secondo numero** e a **un gruppo di prova**. Metti gli altri su `SOSPESO` o rimuovili dalla coda.
2. Imposta `DRY_RUN=false` esattamente, poi `npm start`.
3. Scansiona il QR con WhatsApp → Dispositivi collegati → Collega un dispositivo. In alternativa compila `WA_PAIRING_NUMBER` con il tuo numero internazionale in sole cifre e usa il codice di abbinamento mostrato.
4. Verifica destinatario, testo, orario, ordine di 5–6 righe, pause e stato `INVIATO`. Dalla 3.3.2 il motore richiede una conferma positiva del server per lo stesso ID prima di registrare il successo automatico. La consegna sul dispositivo e la lettura restano da verificare separatamente. Le conferme manuali e lo storico precedente restano validi.
5. Prova `Mario; +39…` con due alias del tuo secondo numero: deve arrivare una sola copia.
6. Prova il riavvio normale: un invio già registrato non deve ripartire. Un arresto normale attende fino a 80 secondi il lavoro in corso; può correttamente lasciare `INVIATO`.
7. Il test automatico `checkpoint dopo invio non salvabile` e quello con processo terminato improvvisamente verificano il recupero prudente senza inviare messaggi veri. Per un collaudo reale di crash usa solo il gruppo di prova e un'interruzione forzata mentre esiste un checkpoint in volo; se il processo era già oltre l'invio, `INVIATO` è corretto. Non usare gli altri destinatari per questa prova.

In caso di 401 / dispositivo scollegato, il worker termina con codice 78. Ferma il servizio, conserva una copia privata di `data/` e rifai l'abbinamento della sola cartella `data/auth`. Non cancellare il registro invii o l'identità dell'installazione. Il backup `data/auth-backup` è una copia diagnostica dopo una connessione stabile, non la garanzia di poter ripristinare una sessione revocata.

## 6. Esiti incerti e conferma per destinatario

Se la richiesta potrebbe essere partita ma manca la conferma, il worker salva `DA VERIFICARE`, conserva il destinatario in volo e **non tenta gli altri della riga**. Non rinvia automaticamente, anche se qualcuno cambia D in `DA INVIARE` o `INVIATO`.

Esempio: Mario ricevuto, Anna incerta, Luca non tentato. Controlla la chat di Anna. Dalla dashboard:

- **Sì, è arrivato ad Anna:** registra Anna come ricevuta e prosegue soltanto con Luca.
- **Non è arrivato: autorizzo un nuovo tentativo:** ritenta Anna e poi Luca; Mario viene saltato.

Dal foglio scrivi in G il comando con il codice visualizzato in Esito, per esempio `RICEVUTO a1b2c3d4` oppure `NON RICEVUTO a1b2c3d4`. Ogni comando vale soltanto per l'attuale destinatario incerto. Codici vecchi e cambi del solo Stato non autorizzano invii. La decisione resta nel registro, l'azione viene cancellata dal foglio e apre una nuova finestra di ritardo per i destinatari rimasti (due ore di default in locale, tre in cloud).

**Limite inevitabile:** un timeout non può distinguere un messaggio fallito da uno accettato con conferma persa. Anche l'assenza momentanea nella chat non esclude un arrivo ritardato. Aspetta e verifica prima di autorizzare `NON RICEVUTO`; nessun programma può offrire esattamente un invio con certezza assoluta su questo protocollo.

Gli invii interrotti da versioni precedenti senza un destinatario/JID recuperabile richiedono una verifica manuale completa; non vengono indovinati. Per quelli senza alcun registro, crea nuove righe solo per i mancanti dopo la verifica.

## 7. Stati, modifiche e recupero

| Stato | Comportamento |
|---|---|
| Vuoto / DA INVIARE | Parte quando è l'ora, entro il limite di ritardo |
| IN INVIO | Riga prenotata, prima del contatto con WhatsApp |
| INVIATO | Invii registrati, non viene rinviato rimettendo DA INVIARE |
| SIMULATO | Prova completata nel registro separato |
| PARZIALE / ERRORE | Alcuni destinatari mancanti per errori certi precedenti all'invio; riprova solo quelli |
| DA VERIFICARE | Serve una decisione esplicita per il destinatario incerto |
| SCADUTO | Ritardo oltre 120 minuti: nessun nuovo invio |
| BLOCCATO | Contenuto/destinatari/data cambiati dopo la prenotazione o firma non più valida |
| SOSPESO | Stato non elaborato: utile per mettere da parte una riga prima che sia in invio |

Il limite locale è configurabile con `MAX_LATE_MINUTES` (120 per impostazione predefinita). Nel cloud la finestra standard è invece di 180 minuti. La ripresa dopo una pausa tecnica non sposta la scadenza.

Una riga incompleta riceve un avviso in Esito e conserva il suo stato. Un ID duplicato blocca entrambe le copie: cancella Stato, Esito, ID e Azione **solo nella copia che intendi inviare**. Non vengono rigenerati ID di righe già gestite, perché un riordino potrebbe identificare erroneamente l'originale come copia.

Per un nuovo invio voluto, crea una nuova riga con data futura e F/G vuote. Cambiare testo, destinatari o data di un ID già prenotato viene bloccato: lo storico del vecchio invio conserva il suo significato. Per ritentare un `PARZIALE`/`ERRORE` certo metti `DA INVIARE`, mantenendo gli stessi dati, entro la finestra di ritardo. Se è scaduta, crea nuove righe solo per i mancanti.

Il registro è scritto su file temporaneo, sincronizzato e sostituito atomicamente; non viene eliminato dopo 120 giorni. Un registro corrotto o un errore di scrittura blocca gli invii. Ripristina un backup e verifica le righe incerte prima di riprendere. La prima installazione crea due registri e un'identità persistente: se uno viene perso successivamente, il worker non lo ricrea silenziosamente.

## 8. Dashboard privata reale

Con `.env` e le credenziali già pronte, in un altro terminale:

```text
npm run dashboard
```

Apri http://127.0.0.1:3000 e inserisci il codice conservato nel file privato `dashboard-token` di `DATA_DIR` (di norma `data/dashboard-token`, con l'installatore Linux `/var/lib/ritmo/dashboard-token`). Aprilo come utente autorizzato in una sessione privata. La dashboard non stampa più il codice all'avvio. Se una versione precedente lo ha scritto nei log, ferma la sola dashboard, sposta il vecchio file in un percorso protetto e riavvia la dashboard aggiornata per generare il nuovo codice. Verifica l'accesso con il nuovo codice. Chiudi le vecchie schede. La pagina lo mantiene solo nella sessione del browser. L'interfaccia crea righe e registra decisioni, ma non invia direttamente: **serve il worker attivo**. La modalità reale si modifica esclusivamente in `.env` e richiede il riavvio del worker.

La dashboard ascolta **soltanto su 127.0.0.1**, verifica Host, Origin e token; non serve un dominio o una porta pubblica. Per usarla dal tuo computer verso una VM:

```text
ssh -N -L 3000:127.0.0.1:3000 ubuntu@IP_DEL_SERVER
```

Poi apri l'indirizzo locale nel browser del tuo computer. Non aprire la porta 3000 su Oracle/firewall. Se il worker risulta assente o i dati non sono accessibili, l'interfaccia lo segnala; non inventa uno stato di collegamento.

## 9. Systemd e hosting

Adatta utente e percorsi nei file `.service` prima di installarli. Esempio Ubuntu:

```bash
sudo cp wa-scheduler.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now wa-scheduler
journalctl -u wa-scheduler -f
```

Il worker usa `Restart=always`, `RestartSec=10` e non riparte dopo codice 78 (logout, registro non affidabile o configurazione da verificare). Se WhatsApp resta scollegato per più di 10 minuti dopo l'abbinamento, esce con errore. Il guardiano può richiedere fino a un ulteriore intervallo di 30 secondi. Riconnessioni fallite pianificano nuovi tentativi con attese crescenti fino a 60 secondi.

La dashboard è opzionale. Se la vuoi sempre attiva, installa allo stesso modo `wa-dashboard.service`, mantenendo l'accesso tramite tunnel SSH.

Il worker non ascolta porte. Una VM Linux piccola può bastare per testi e pochi gruppi, ma RAM e CPU reali dipendono dalla sessione: verifica consumo e log; non è stato eseguito un benchmark su Oracle E2 Micro. Oracle può recuperare risorse gratuite inattive. Tieni backup, monitora il servizio e considera un altro hosting se serve continuità prevedibile. Non simulare carico CPU per aggirare le regole.

## 10. Aggiornamento, backup e migrazione

Arresta worker e dashboard prima dell'aggiornamento. Conserva **data/**, **secrets/** e **.env**. Copia solo sorgenti, lockfile e risorse UI, poi `npm ci`, `npm test`, riavvia prima in prova con righe dedicate. Non sovrascrivere cartelle di sessione o registro con un nuovo ZIP. Non fare `npm update` alla cieca: Baileys è fissata a una versione; cambia esplicitamente versione e lockfile e ripeti il collaudo.

Fai backup privati di `data/`, `.env`, `secrets/` a worker e dashboard fermi. Il solo backup di `auth/` non contiene lo storico degli invii. Non inserire la copia in repository, ZIP condivisi o cartelle pubbliche.

Per trasferire a un'altra VM o cambiare cartella:

1. Ferma e disabilita i due servizi sul vecchio host, poi `npm run release-owner` dalla vecchia cartella. Il comando acquisisce il blocco locale, crea `data/retired.json` e libera l'assegnazione remota con controllo di versione.
2. Copia in privato progetto, `.env`, `secrets/` e **tutto data/** al nuovo host. Il vecchio host resta disattivato dal file `retired.json` anche se parte per errore.
3. Sul nuovo host elimina **soltanto la copia** `data/retired.json`, verifica tutti i registri, mantieni lo stesso progetto/database Firestore e avvia. L'identità include host e percorso: il nuovo host acquisisce una nuova assegnazione soltanto dopo il rilascio esplicito.
4. Non eseguire entrambe le copie e non rimuovere il file di disattivazione dal vecchio host.

Se la vecchia VM è perduta, assicurati che non possa più avviarsi, recupera il backup di tutto `data/`, verifica gli esiti in volo e rimuovi manualmente il solo documento di assegnazione Firestore prima del nuovo avvio. Senza un backup affidabile non c'è recupero automatico sicuro della memoria dei destinatari già raggiunti.

## 11. Limiti del canale WhatsApp

Baileys è una libreria non ufficiale, non affiliata a WhatsApp. L'automazione può violare le condizioni del servizio e portare a limitazioni o blocco del numero: il rischio non è stimabile. Le pause e il volume basso non offrono garanzie. Se il numero è importante valuta se accettare questo rischio o usare un canale ufficiale compatibile con il tuo caso d'uso. Non usare questo progetto per spam o destinatari non consenzienti.

Il telefono principale e la sessione collegata restano soggetti alle regole di WhatsApp. Il protocollo cambia: aggiornamenti, nuovo abbinamento e interventi manuali possono essere necessari. Il progetto non promette disponibilità continua o consegna garantita.

Fonti: [Baileys](https://github.com/WhiskeySockets/Baileys), [Oracle Always Free](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm).

## File principali

```text
src/scheduler.js       sequenza, checkpoint, conferme per destinatario, scadenze
src/whatsapp.js        adattatore Baileys, cache, riconnessione, simulazione
src/sheet.js           lettura/scrittura Sheets e colonna Azione
src/coordinator.js     assegnazione Firestore persistente fra installazioni
src/lock.js            blocco locale del sistema operativo tramite SQLite
src/state.js           registro durabile, nessuna scadenza automatica
src/dashboard.js       server privato e demo senza account
web/                  interfaccia Ritmo, senza librerie esterne
test/                 test del worker, adattatori e API dashboard
ritmo-demo.html       anteprima autonoma con dati fittizi
TEST_REPORT.md        cosa è stato verificato e cosa richiede il tuo account
```

## Gruppi e registri nella 3.3.5

Nella stessa connessione il worker locale riusa i nomi già trovati per un massimo di 24 ore. Se un nome manca, il controllo anticipato può avvenire dopo 10 minuti. Riconnessioni e notifiche di modifica richiedono una nuova verifica. In presenza di omonimi usa l'ID del gruppo. La data in Gruppi indica l'ultima riscrittura dell'elenco.

Dalla cartella del worker, esegui `node --env-file=.env scripts/archive-stats.mjs` con la configurazione dell'installazione da esaminare. Su server usa il percorso del file ambiente effettivo. Il comando legge soltanto i registri locali reale e di prova e mostra dimensione in byte, numero di righe, esiti incerti e riprese pendenti. Confronta le misure nel tempo. Il registro conserva l'intero storico e continua a essere scritto integralmente a ogni aggiornamento per mantenere la procedura di ripristino esistente. Non eliminare le righe concluse per liberare spazio.

## Ripresa e migrazione nella 3.3.6

- Riportare una riga completata a DA INVIARE con lo stesso ID e contenuto ripristina l'esito originale. Per un nuovo invio intenzionale crea una riga con ID vuoto.
- Dopo un errore temporaneo di ricerca il worker locale attende 1, 2, 4, 8 e poi 16 minuti fra i tentativi, rispettando intervallo di controllo e ritardo massimo. Il registro conserva l'attesa anche al riavvio. È possibile correggere un errore prima dell'invio quando il registro lo consente. Un nome già risolto resta associato allo stesso indirizzo.
- Dopo un esito incerto controlla la chat. Solo dopo la verifica scrivi in G `RICEVUTO` o `NON RICEVUTO` seguito da uno spazio e dal codice attuale di otto cifre esadecimali. Sono ammesse anche lettere minuscole e maiuscole miste.
- Lascia vuoto `GOOGLE_PROJECT_ID` per usare il progetto della chiave. Quando rilasci la proprietà del foglio, il programma verifica prima l'assegnazione su Firestore. Una dashboard ancora aperta in un'installazione disattivata rifiuta le modifiche. Se la risposta di rilascio si perde, verifica la proprietà prima di riattivare un'installazione.

## Orari manuali dalla 3.3.9

Un numero seriale intero in colonna A è ambiguo e richiede un orario esplicito. Per mezzanotte digitare in Fogli **'15/02/2027 00:00** come testo. Il ritardo massimo locale predefinito resta 120 minuti, quello cloud 180 minuti. La dashboard conserva l’ultimo ciclo concluso della stessa modalità anche se il worker risulta offline.
