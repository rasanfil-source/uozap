# Ritmo · Sveglia e avvisi

Il motore usa Europe/Rome. Con la sveglia attiva, Google richiama Ritmo al prossimo orario utile. Netlify controlla la coda ogni **30 minuti** anche se la sveglia salta. Il timer al minuto è riservato alla configurazione iniziale o al recupero esplicito. Il pannello aperto aggiorna la visualizzazione in modo indipendente.

Il limite cloud è **tre ore** dal momento previsto, oppure dalla decisione esplicita sul destinatario incerto. Una pausa o un riavvio non azzerano il ritardo. Il file [timing.mjs](../timing.mjs) coordina i due parametri e garantisce una finestra di almeno tre intervalli di controllo. Una notifica può arrivare in ritardo e un guasto prolungato può comunque impedire la consegna.

## Verificare un’installazione esistente

Controlla in Apps Script i due trigger di `modificaRitmo` (modifica e cambiamento strutturale). Il trigger temporale `svegliaRitmo` viene riutilizzato quando la scadenza coincide e può mancare quando non ci sono lavori o il motore è in pausa. Non creare un timer fisso aggiuntivo. I salvataggi della PWA chiedono il ricalcolo via `doPost`. A ogni controllo di sicurezza il motore chiede un ricalcolo e, in assenza di conferma, controlla direttamente la coda.

Per un normale aggiornamento Netlify con sveglia verificata conserva URL, chiave e pianificazione e vai al punto 7. Non ricreare l’app web. Se il piano richiede tutti gli ambiti, limita le variabili alla produzione del solo motore e considera che anche la build può leggerle. La chiave della sveglia non serve al pannello. Il punto di accesso pubblico può ricevere richieste che consumano quota anche se la firma è rifiutata.

## Collegare Google

1. Conserva il foglio e i registri. Verifica la coda prima delle prove e scegli la simulazione. Un vecchio blocco richiede il riarmo esplicito, dopo aver controllato gli invii pendenti.
2. In [Google Apps Script](https://script.google.com/) crea un progetto autonomo privato con l’account che deve ricevere gli avvisi. Copia [Code.gs](Code.gs) e [appsscript.json](appsscript.json). Il manifest si rende visibile dalle impostazioni. Se aggiorni un progetto esistente, aggiorna entrambi i file e la versione della distribuzione web.
3. Nelle proprietà dello script aggiungi SHEET_ID (la parte dell’URL del foglio fra /d/ e /edit), RITMO_ENGINE_URL (URL HTTPS del motore Netlify senza slash finale) e RITMO_ALARM_KEY (32 byte casuali in 64 caratteri esadecimali minuscoli, diversi dalla chiave del motore). Conserva la chiave solo nelle proprietà private e nelle variabili del motore. Non incollarla in chat, nel foglio o nel codice.
4. Su Netlify imposta la stessa RITMO_ALARM_KEY come segreto di produzione per le funzioni del motore. Per la prima installazione usa Engine con `-MinuteFallback` durante il collaudo. Esegui installaRitmo come proprietario, autorizzando gestione dei trigger, foglio, chiamate al motore, lettura del tuo indirizzo e invio degli avvisi.
5. In Apps Script scegli una nuova distribuzione di tipo App web. Esegui come proprietario e consenti le richieste senza login per la chiamata firmata. Solo un ricalcolo firmato dal motore è accettato. Imposta RITMO_ALARM_URL sul motore con l’URL della distribuzione che termina in /exec. Per la prima installazione usa Engine con `-MinuteFallback` durante il collaudo.
6. Verifica in simulazione che una riga futura, un cambio di orario e una cancellazione aggiornino la sveglia. Controlla in Esecuzioni le chiamate doPost e svegliaRitmo e verifica lo stato SIMULATO. Per provare l’email usa una riga di prova con orario passato da oltre tre ore, solo in simulazione. Controlla che l’avviso arrivi una sola volta e non contenga dati del messaggio.
7. Per il funzionamento normale usa `deployment/deploy-ritmo.ps1 -Target Engine -Production`. L’opzione `-AlarmReady` resta compatibile. Verifica su Netlify che `clock` abbia la pianificazione `*/30 * * * *`. Solo per il recupero temporaneo al minuto usa `-MinuteFallback`, senza `-AlarmReady`. Se GAS è disattivato rimuovi RITMO_ALARM_URL dal motore prima di questa operazione. Ripristina la configurazione normale dopo il controllo.

## Aggiornamento di GAS già in uso

Conserva una copia del codice e annota la versione della distribuzione web attiva. In una finestra di manutenzione, con Ritmo in pausa e nessun lotto in corso, aggiorna il progetto privato esistente e la versione della stessa distribuzione web. Non cambiare URL, chiavi o proprietario. Il salvataggio del codice può già interessare i trigger installati. In caso di ripristino riallinea sia il codice del progetto sia la versione servita dall’app web.

La proprietà interna `RITMO_NEXT_TRIGGER` contiene ID e istante del trigger temporale. Non compilarla a mano. In caso di guasto, un tentativo tra cinque minuti non deve rinviare una sveglia valida più vicina. Il primo errore dopo la migrazione può lasciare attivi il trigger precedente di orario ignoto e un tentativo di recupero. Alla prima sincronizzazione riuscita deve restare al massimo una sveglia temporale, oltre ai due trigger di modifica. Verifica che la pausa annulli la sveglia e che la ripresa la ricrei se ci sono lavori.

Nel registro di Apps Script distingui le origini tramite `svegliaRitmo`, `modificaRitmo` e `doPost`. Su Netlify filtra `clock` per conferma GAS o verifica diretta. Non sommare le richieste a `wake` e `clock` come invii. Il controllo periodico attende fino a 6 secondi per GAS. Le richieste HTTP di recupero a Google e al dispatch condividono una scadenza a 26 secondi dall’avvio del controllo. Le operazioni sullo stato Netlify non sono incluse nel meccanismo di interruzione. Le altre richieste a GAS conservano il limite di 18 secondi.

## Inserimento dal foglio

I trigger installati da `installaRitmo` osservano le modifiche della scheda `Messaggi`. Scrivi data e ora, destinatario e testo in A, B e C, anche in più passaggi. In modalità reale una riga futura non richiede un avvio immediato del worker. La pausa sospende le sveglie di invio. Alla ripresa il motore rilegge la coda. Il controllo di sicurezza rimane indipendente.

## Cosa viene segnalato

L’email arriva all’account del proprietario che esegue l’app web. Riporta soltanto lo stato e, se presente, il numero di riga. Al primo controllo completo può includere errori già presenti nel foglio. Gli avvisi vengono raggruppati con il dettaglio di tutte le righe, anche oltre la trentesima. La proprietà facoltativa `RITMO_PANEL_URL` consente di indicare la radice HTTPS del proprio pannello su `netlify.app`. In assenza di un valore valido il collegamento punta a `https://ritmo-wa-probe.netlify.app/`. A parità di problema le verifiche successive non ripetono l’avviso. Se l’invio email fallisce, lo script riprova dopo cinque minuti o alla sveglia precedente, se più vicina.

Il primo tentativo di elaborazione è seguito, ove sicuro, da attese di 5, 15 e 30 minuti. Una riga ancora invariata viene isolata e segnalata. Lo stesso vale per un blocco generale, un motore irraggiungibile e gli stati ERRORE, BLOCCATO, SCADUTO, PARZIALE e DA VERIFICARE. Una pausa manuale non genera avvisi. Un esito incerto richiede una verifica su WhatsApp. Non cancellare ID né registri. Se anche Apps Script è inattivo, non può spedire notifiche.

## Aggiornamento 3.3.9

Nella nuova installazione installaRitmo prepara Messaggi, Rubrica e Gruppi prima di creare i trigger. Crea le schede mancanti e aggiunge titoli solo sulle schede senza righe. Verificare SHEET_ID e i titoli prima di abilitare la programmazione. I controlli periodici non eseguono questa preparazione. Il nuovo testo IN INVIO BLOCCATO usa lo stesso identificativo per i controlli successivi dello stesso incidente. La cadenza ordinaria resta di 30 minuti.
