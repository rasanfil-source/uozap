import { norm } from './util.js';

/** Modalità di prova (DRY_RUN=true): non si collega a WhatsApp, scrive solo nel log. */
export class DryRunWhatsApp {
  async selfJid() {
    return 'prova-me@s.whatsapp.net';
  }
  constructor(cfg, log) {
    this.log = log;
    this.onFatal = null;
    this.onGroups = null;
  }
  async connect() {
    this.log.warn('MODALITÀ PROVA (DRY_RUN): nessun messaggio verrà davvero inviato.');
  }
  isReady() {
    return true;
  }
  async waitReady() {
    return true;
  }
  async lookupNumber(d) {
    return `${d}@s.whatsapp.net`;
  }
  async findGroups(name) {
    return [{ id: `prova-${norm(name)}@g.us`, subject: name }];
  }
  async listGroups() {
    return [];
  }
  async sendText(jid, text) {
    this.log.info(`[PROVA] invierei a ${jid}:`, JSON.stringify(text.length > 80 ? text.slice(0, 80) + '…' : text));
  }
  async sendPoll(jid, poll) {
    this.log.info(`[PROVA] simulazione sondaggio per ${jid}`, poll.name);
  }
  downForMs() {
    return 0;
  }
  async close() {}
}
