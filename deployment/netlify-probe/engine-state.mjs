import { getStore, listStores } from '@netlify/blobs';
import { sessionEnvelope } from './session-envelope.mjs';
export const store = name => getStore({name,consistency:'strong',region:'eu-central-1'});
export const controls = () => store('ritmo-control');
export async function settings() {
  const cfg = await controls().get('settings',{type:'json'});
  // Never infer live mode from a missing or partially written configuration.
  if (typeof cfg?.paused !== 'boolean' || typeof cfg.dryRun !== 'boolean') return {paused:true,dryRun:true};
  return cfg;
}
export async function notice(value) { await controls().setJSON('health',{...value,at:Date.now()}); }
export async function sessionKey() {
  if(/^[a-f0-9]{64}$/.test(process.env.RITMO_SESSION_KEY||'')) return Buffer.from(process.env.RITMO_SESSION_KEY,'hex');
  const wrapped=await controls().get('session-key');
  if(!wrapped || !/^[a-f0-9]{64}$/.test(process.env.RITMO_MACHINE_KEY||''))throw new Error('Trasferimento sessione non completato');
  const key=sessionEnvelope(Buffer.from(process.env.RITMO_MACHINE_KEY,'hex'),'engine-key').open(wrapped);
  if(key.length!==32)throw new Error('Chiave sessione non valida');
  return key;
}

// A public checkout must never silently open a new, empty WhatsApp archive.
export async function sessionStore() {
  const name = process.env.RITMO_SESSION_STORE?.trim();
  if (name) return store(name);
  const { stores } = await listStores({ region: 'eu-central-1' });
  const matches = stores.filter(id => id.endsWith('-session'));
  if (matches.length !== 1) throw Error('Configurare RITMO_SESSION_STORE per identificare la sessione');
  return store(matches[0]);
}
