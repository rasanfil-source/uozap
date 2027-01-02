# 3.3.9 — candidata del 2 gennaio 2027

- 44. Attesa di 30 minuti per le sole verifiche di scadenza rinviate.
- 45. Validazione separata del file e dei campi PWA.
- 46. Avviso deduplicato per IN INVIO bloccato e indicazione della verifica periodica.
- 47. Preparazione delle schede durante l’installazione GAS e tutela delle intestazioni in scrittura cloud.
- 48. Protezione contro la mezzanotte numerica involontaria e cambio modalità con bozze incomplete.
- 49. Errori di destinatario distinti dai timeout anche alla scadenza. Nessun aggiornamento di presenza quando il ritardo di digitazione è disabilitato.
- 50. Storico recente per primo, ultimo ciclo offline, controllo allegati coerente fra modalità e messaggi sulle liste.
- 51. Allegati binari cifrati con lettura del formato precedente e copia binaria in migrazione.
- 52–53. Test di regressione, aggiornamento del percorso browser e collaudo Windows.

# 3.3.8 — candidata del 1 gennaio 2027

- Fase 38. Corrette le versioni dichiarate per node-fetch e web-streams-polyfill nel worker. Verifica automatica dei tarball npm e della coerenza di Baileys. Per gli incrementi di versione aggiornare solo package.json, la versione radice del lock e packages[""].version.
- Fase 39. Copia dei destinatari separati da righe, protezione del pulsante di ripresa e conferme disponibili soltanto in DA VERIFICARE.
- Fase 40. Ripristino della ricerca, selezione del giorno e filtri coerenti passando da Agenda ad Attività. Tipi della rubrica usati per gli avatar.
- Fase 41. Orari dimostrativi coerenti, proposta di orario fuori dall’ora ripetuta a Roma, spunte e messaggi di accesso nella dashboard locale.
- Fase 42. Riuso dei formattatori, arresto degli aggiornamenti periodici della demo, pulizia dei dati temporanei e isolamento dei test.
- Fase 43. Rigenerazione della demo e prove su Windows. Nessun aggiornamento di Baileys o modifica della sveglia.

# 3.3.7 — candidata del 1 gennaio 2027

- Fase 32. Controllo delle prenotazioni isolate ogni 30 minuti dopo il quarto errore. Il controllo può riconciliare il registro senza autorizzare il trasporto.
- Fase 33. Decisioni per destinatario e ripresa controllata dal pannello e dalla PWA.
- Fase 34. Allegati fino a 4 MB nella PWA, anche senza testo.
- Fase 35. Il conteggio dei completati include le simulazioni. Un ritardo breve mostra l’attesa di aggiornamento.
- Fase 36. La dashboard locale richiede l’accesso a Fogli soltanto. Il comando gruppi segnala l’accesso a WhatsApp anche in prova.
- Fase 37. Controlli di sintassi estesi al cloud e a GAS. Limite PowerShell di 60 secondi per i test.

# 3.3.6 · candidata del 31 dicembre 2026

- Fase 26. Ripristino dello storico originale, correzioni prima del trasporto e controllo della proprietà prima del rilascio del foglio.
- Fase 27. Attesa di compilazione, note e decisioni manuali, scadenza delle righe isolate senza nuovi invii.
- Fase 28. Calendario e attività locali, paginazione del pannello, gestione delle liste precedenti alla migrazione e installazione ripetibile dopo errore di npm.
- Fase 29. Aggiornamenti PWA più leggeri, attese progressive locali, gestione della quota nelle richieste interattive e prova sugli allegati.
- Fase 30. Raggruppamento delle scritture concorrenti di sessione e separazione della simulazione dal client WhatsApp locale.
- Fase 31. Controlli di regressione, Chromium, installazione simulata e documentazione della candidata. GAS e verifica ogni mezz'ora invariati.

# 3.3.5 · candidata del 31 dicembre 2026

- Fase 23. Codice della dashboard escluso dai log. Compatibilità con le colonne H esplicitamente destinate ad appunti e rifiuto dei sondaggi su colonne occupate. Diagnosi dei tentativi per posizione del destinatario.
- Fase 24. Riutilizzo dei gruppi locali, aggiornamento condizionale della scheda e misure sulla crescita degli archivi. Storico, allegati e bozze conservati.
- Fase 25. Configurazioni condivise per Fogli e destinazioni, blocchi di sessione con durata obbligatoria e controlli locali di rilascio. GAS e verifica ogni mezz'ora invariati.

# 3.3.4 · candidata del 31 dicembre 2026

- Fase 20. Controllo della riga prima di registrare l'esito, gestione della Rubrica indisponibile e conferma manuale dell'ultimo destinatario anche con WhatsApp offline.
- Fase 21. Avvisi separati per destinatari consecutivi da verificare, segnalazione delle liste escluse, controlli sui duplicati tra prova e invio reale e diagnosi degli errori GAS. Aggiornare anche lo script GAS al rilascio.
- Fase 22. Ridotte le letture del registro cloud durante il singolo ciclo mantenendo tutte le scritture di sicurezza. Aggiunti contatori aggregati e pulizia dei file temporanei in caso di preparazione interrotta da un errore.

# 3.3.3 · candidata del 31 dicembre 2026

- Fase 17. Le prenotazioni interrotte prima dell'invio restano riconoscibili. L'arresto locale attende il lavoro in corso e lascia riprendibili i destinatari mancanti. Una risposta WhatsApp incerta richiede sempre verifica.
- Una scrittura rifiutata da Fogli consente di ripresentare la richiesta. Dopo una risposta persa, il motore controlla la riga già presente e la PWA conserva le chiavi delle richieste incerte nella scheda.
- Fase 18. Controlli su modalità, decisioni, numeri, sondaggi, Rubrica e liste. Un errore di creazione del trigger GAS non impedisce il tentativo di avviso. Il controllo ordinario resta ogni 30 minuti.
- Fase 19. ID manuali a blocchi, pulizia limitata dei riferimenti datati, letture del pannello in parallelo e preparazione della pubblicazione in una cartella temporanea. Usare Node 22.x dalla 22.16.

# 3.3.2 · candidata del 31 dicembre 2026

- Worker e cloud attendono la conferma WhatsApp per lo stesso identificativo. Un rifiuto, una disconnessione o un timeout durante l’invio richiedono verifica manuale.
- Ripresa della lista dopo una disconnessione prima della ricerca. Caricamento allegati ripetibile soltanto finché il registro prova che la scrittura su Fogli non è iniziata.
- Chiave di richiesta PWA conservata per la ripetizione della stessa bozza incerta. Interfacce allineate sulle simulazioni e sugli avvisi.
- Controlli mirati della riga e della colonna ID prima di inviare. Nessuna modifica alle dipendenze, a GAS o al timer di sicurezza.

# 3.3.1 · candidata del 31 dicembre 2026

- Ripresa dopo prenotazione fallita, note di consegna dopo annullamento, errori temporanei di ricerca e recupero file. Conservata la verifica manuale degli esiti incerti.
- Avvisi per righe manuali errate, normalizzazione dei cellulari italiani, identificativi a blocchi al cambio modalità e controllo dei duplicati nel pannello.
- Rifiuti di salvataggio espliciti in PWA, indicazione delle simulazioni future, limite di 4000 caratteri nella dashboard locale e protezione dalla copia incompleta di file e sondaggi.
- Installatore Linux completo di demo. Migrazione e manifesto del pacchetto aggiornati. Nessuna modifica alle dipendenze.

# 30 dicembre 2026 · aggiornamenti su main

- Cloud e worker conservano la scadenza durante la pausa, verificano il destinatario «Me stesso» e trattano una conferma WhatsApp priva di ID come incerta.
- Scrittura su Fogli con righe esplicite nelle richieste filtrate e verifica della prenotazione e dell’esito.
- Sveglia Apps Script, controllo di sicurezza e tentativi separati per riga. Pannello e PWA rispettano il tempo di attesa.
- Ripristinata la PWA autonoma in `/app/`. Nel riquadro di avviso il comando «Aggiorna» mantiene il margine e va a capo se necessario. Il QR resta nel pannello.
- Rimossi i prototipi dismessi e le loro dipendenze. Aggiunti test di flusso e prove del layout con testo ingrandito.

## Correzioni prima della pubblicazione

- La simulazione di «Me stesso» usa un contatto personale fittizio. Il rinvio conserva il riferimento iniziale della riga manuale. Il pannello verifica la versione delle impostazioni sul motore prima di salvare.
- Verifiche aggiuntive per sondaggi, registro locale, prefisso telefonico, cache dei gruppi e richieste alla sveglia.

- Inserimento diretto in A–C, cambio di modalità in pausa e conferma della coda prima della ripresa reale. Separazione delle righe di prova, gestione delle risposte tardive e protezione degli annullamenti.
- Recupero delle prenotazioni interrotte, limiti per le chiamate a Fogli e controlli su numeri, gruppi, sondaggi e liste. Le risposte incerte restano bloccate.
- Avvisi completi, segnale di attività locale indipendente dal ciclo di lavoro e controllo automatico della demo.

Le voci seguenti descrivono le versioni storiche del worker locale.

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
