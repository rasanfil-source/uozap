# Avvio rapido del worker locale

Se usi la PWA Netlify, passa alla [guida cloud](../deployment/netlify-probe/README.md). Non avviare un secondo motore sullo stesso foglio.

## Guarda l'interfaccia, senza configurare nulla

Apri `ritmo-demo.html` con un doppio clic. Oppure, con Node >=22.16, dalla cartella del progetto:

```text
npm run demo
```

Apri http://127.0.0.1:3000. Agenda, ricerca, nuovo messaggio e verifica dei destinatari funzionano su **dati fittizi**. Nessun account collegato, nessun invio.

## Collega il progetto

1. Segui README §3 per Google Sheets, service account e Firestore. Il coordinatore Firestore serve a bloccare anche una seconda installazione su un altro server.
2. Esegui `npm ci`, copia `.env.example` in `.env`, inserisci `SHEET_ID` e copia la chiave in `secrets/service-account.json`.
3. Lascia `DRY_RUN=true`, esegui `npm run check`, `npm test`, poi `npm start`.
4. Aggiungi una riga di prova nel foglio: deve diventare `SIMULATO`.
5. Avvia `npm run dashboard` in un secondo terminale. Apri l'indirizzo locale e leggi il codice nel file privato `dashboard-token` della cartella dati (di norma `data/dashboard-token`).
6. Per l'abbinamento e il primo messaggio reale verso un **tuo secondo numero** e un **gruppo di prova**, leggi README §5. Non abilitare altri destinatari prima del collaudo.

## Una conferma manca?

Apri il messaggio `DA VERIFICARE`. Controlla **la persona indicata** su WhatsApp e scegli se ha ricevuto. Una conferma riguarda solo quella persona; il worker riprende poi i destinatari rimasti. Cambiare soltanto lo Stato non sblocca un esito incerto.

Conserva `data/`, `.env` e `secrets/`. Il README spiega aggiornamento, backup, migrazione e limiti del protocollo.

## Controllo della configurazione

Dopo aver creato `.env`, `npm run preflight` verifica localmente quali dati mancano, senza collegare Google o WhatsApp. Non stampa la chiave privata. La verifica dei permessi dei servizi richiede poi una prova collegata.

Se il codice è in OneDrive, imposta `DATA_DIR` e `GOOGLE_KEY_FILE` verso cartelle locali fuori dalla sincronizzazione, per esempio `AppData/Local/Ritmo/data` e `AppData/Local/Ritmo/secrets/service-account.json` su Windows. La cartella dei sorgenti può restare sincronizzata; sessione, blocco e chiave devono essere locali.
