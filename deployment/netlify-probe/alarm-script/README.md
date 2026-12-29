# Sveglia di Ritmo

Il motore usa il fuso Europe/Rome. La sveglia è unica e viene ricalcolata quando cambia la coda, dopo una lavorazione e dopo una modifica manuale sul foglio Messaggi. Google può eseguire un trigger in ritardo. Il controllo Netlify di sicurezza scatta ogni sei ore nella modalità con sveglia. Il pannello aperto aggiorna ancora la visualizzazione.

## Attivazione senza interrompere il timer esistente

1. Conserva il foglio e i registri. Verifica prima in simulazione o con il motore in pausa. Usa il progetto Netlify del motore per le funzioni e quello del pannello per l'interfaccia. Mantieni i nomi degli archivi della tua installazione e verifica le configurazioni locali rispetto alla copia pubblica sanitizzata.
2. Crea un progetto Apps Script autonomo e privato con Code.gs e appsscript.json di questa cartella. Inserisci nelle proprietà dello script SHEET_ID, RITMO_ENGINE_URL (URL HTTPS del motore Netlify senza slash finale) e RITMO_ALARM_KEY (32 byte casuali in 64 caratteri esadecimali minuscoli, diversi dalla chiave del motore). Non inserire chiavi nel foglio, nel repository o nel pannello.
3. Configura la stessa RITMO_ALARM_KEY solo sul motore. Distribuisci Engine senza -AlarmReady e Panel con lo script deployment/deploy-ritmo.ps1. Il timer resta al minuto. Esegui installaRitmo con l'account proprietario e autorizza i trigger. Per una sospensione già registrata serve un riarmo esplicito, dopo avere verificato le righe pendenti.
4. Pubblica lo script come app web eseguita dal proprietario, accessibile senza login per la chiamata firmata. Il solo comando accettato è il ricalcolo firmato. Imposta RITMO_ALARM_URL sul motore con l'URL Google che termina in /exec. Ridistribuisci Engine senza -AlarmReady. Verifica la risposta del pannello e l'esecuzione di doPost e svegliaRitmo. Controlla in simulazione una riga futura, un cambio di orario, la cancellazione e un invio SIMULATO. Non attivare la modalità ridotta se la firma o il collegamento falliscono.
5. Con test superati usa deployment/deploy-ritmo.ps1 -Target Engine -AlarmReady -Production a ogni pubblicazione del motore. Lo script prepara il cron ogni sei ore solo per quella distribuzione. Verifica l'orario successivo e i trigger. Per tornare al timer al minuto rimuovi RITMO_ALARM_URL e ridistribuisci senza -AlarmReady. Per disattivare del tutto lo script rimuovi anche i relativi trigger e la distribuzione web.

## Cosa fare se un messaggio resta fermo

Il primo tentativo è seguito da tre attese di 5, 15 e 30 minuti. Una riga ancora invariata viene isolata e resta visibile nel pannello. Verifica Stato, Esito e Azione prima del riarmo. Un esito incerto resta DA VERIFICARE e non viene ritentato automaticamente. Oltre due ore il messaggio viene segnalato come SCADUTO, senza spedizione tardiva automatica. Un guasto generale persistente, ad esempio un account scollegato, può ancora fermare il motore. Non cancellare ID né registri per sbloccare gli invii.
