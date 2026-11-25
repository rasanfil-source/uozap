# 2.0.1

- Percorso DATA_DIR configurabile: sessione e registri possono stare fuori da OneDrive anche mantenendo i sorgenti nella cartella sincronizzata.
- Comando preflight per indicare i requisiti locali mancanti senza collegare account o stampare chiavi private.

# 2.0.0

- Dashboard privata Ritmo, responsive, senza dipendenze frontend o risorse esterne; demo senza account e anteprima HTML autonoma.
- Decisione per destinatario attraverso la colonna G Azione o l'interfaccia; conferme con codice specifico, storico locale e ripresa dei soli mancanti.
- Checkpoint durabile prima di ogni richiesta a WhatsApp; errori dopo la richiesta considerati incerti salvo prova esplicita di non invio.
- `DRY_RUN` prudente per impostazione predefinita: invio reale abilitato soltanto dalla stringa `false`; stato SIMULATO e registro separato.
- Blocco del sistema operativo tramite SQLite al posto di PID/file cancellabili; assegnazione Firestore persistente per bloccare copie su server diversi con lo stesso coordinatore.
- Migrazione esplicita con disattivazione del vecchio host, rilascio condizionale e conservazione di tutti i registri.
- ID duplicati bloccati; destinatari deduplicati dopo risoluzione in JID; contenuto delle righe riletto e confrontato prima di ogni invio.
- Registro corrotto o non salvabile: arresto prudente; nessuna eliminazione automatica dello storico dopo 120 giorni.
- Riconnessione con backoff, gestione errori di riapertura, guardiano, chiusura dei timer e distinzione logout.
- Requisito Node >=22.16 e lockfile allineato; esecuzione dei test su Node 22 e 24.
- Date locali inesistenti/ambigue e secondi invalidi rifiutati.
- Guida di setup, collaudo, aggiornamento, backup, limiti e monitoraggio riscritta.
