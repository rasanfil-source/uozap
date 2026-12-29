# Ritmo · Sveglia e avvisi

Il motore usa Europe/Rome. Con la sveglia attiva, Google richiama Ritmo al prossimo orario utile. Netlify controlla la coda ogni **30 minuti** anche se la sveglia salta. Durante la configurazione resta attivo il timer al minuto. Il pannello aperto aggiorna la visualizzazione in modo indipendente.

Il limite cloud è **tre ore** dal momento previsto, oppure dalla ripresa autorizzata per un invio interrotto. Il file [timing.mjs](../timing.mjs) coordina i due parametri e garantisce una finestra di almeno tre intervalli di controllo. Una notifica può arrivare in ritardo e un guasto prolungato può comunque impedire la consegna.

## Collegare Google

1. Conserva il foglio e i registri. Verifica la coda prima delle prove e scegli la simulazione. Un vecchio blocco richiede il riarmo esplicito, dopo aver controllato gli invii pendenti.
2. In [Google Apps Script](https://script.google.com/) crea un progetto autonomo privato con l’account che deve ricevere gli avvisi. Copia [Code.gs](Code.gs) e [appsscript.json](appsscript.json). Il manifest si rende visibile dalle impostazioni. Se aggiorni un progetto esistente, aggiorna entrambi i file e la versione della distribuzione web.
3. Nelle proprietà dello script aggiungi SHEET_ID (la parte dell’URL del foglio fra /d/ e /edit), RITMO_ENGINE_URL (URL HTTPS del motore Netlify senza slash finale) e RITMO_ALARM_KEY (32 byte casuali in 64 caratteri esadecimali minuscoli, diversi dalla chiave del motore). Conserva la chiave solo nelle proprietà private e nelle variabili del motore. Non incollarla in chat, nel foglio o nel codice.
4. Su Netlify imposta la stessa RITMO_ALARM_KEY come segreto di produzione per le funzioni del motore. Ridistribuisci Engine senza -AlarmReady. Esegui installaRitmo come proprietario, autorizzando gestione dei trigger, foglio, chiamate al motore, lettura del tuo indirizzo e invio degli avvisi.
5. In Apps Script scegli una nuova distribuzione di tipo App web. Esegui come proprietario e consenti le richieste senza login per la chiamata firmata. Solo un ricalcolo firmato dal motore è accettato. Imposta RITMO_ALARM_URL sul motore con l’URL della distribuzione che termina in /exec. Ridistribuisci Engine senza -AlarmReady.
6. Verifica in simulazione che una riga futura, un cambio di orario e una cancellazione aggiornino la sveglia. Controlla in Esecuzioni le chiamate doPost e svegliaRitmo e verifica lo stato SIMULATO. Per provare l’email usa una riga di prova con orario passato da oltre tre ore, solo in simulazione. Controlla che l’avviso arrivi una sola volta e non contenga dati del messaggio.
7. Dopo queste verifiche usa deployment/deploy-ritmo.ps1 -Target Engine -AlarmReady -Production a ogni pubblicazione del motore. Verifica su Netlify che clock abbia la pianificazione */30 * * * *. Senza -AlarmReady resta il timer al minuto. Per il ripristino rimuovi RITMO_ALARM_URL e ridistribuisci senza -AlarmReady. Per disattivare del tutto lo script rimuovi anche i relativi trigger e la distribuzione web.

## Cosa viene segnalato

L’email arriva all’account del proprietario che esegue l’app web. Riporta soltanto lo stato e, se presente, il numero di riga. Al primo controllo completo può includere errori già presenti nel foglio. Gli avvisi vengono raggruppati. A parità di problema le verifiche successive non ripetono l’avviso. Se l’invio email fallisce, lo script riprova dopo cinque minuti o alla sveglia precedente, se più vicina.

Il primo tentativo di elaborazione è seguito, ove sicuro, da attese di 5, 15 e 30 minuti. Una riga ancora invariata viene isolata e segnalata. Lo stesso vale per un blocco generale, un motore irraggiungibile e gli stati ERRORE, BLOCCATO, SCADUTO, PARZIALE e DA VERIFICARE. Una pausa manuale non genera avvisi. Un esito incerto richiede una verifica su WhatsApp. Non cancellare ID né registri. Se anche Apps Script è inattivo, non può spedire notifiche.
