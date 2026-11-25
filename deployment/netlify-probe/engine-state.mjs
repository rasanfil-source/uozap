import { getStore } from '@netlify/blobs';
import { sessionEnvelope } from './session-envelope.mjs';
export const store = name => getStore({name,consistency:'strong',region:'eu-central-1'});
export const controls = () => store('ritmo-control');
export async function settings() { return await controls().get('settings',{type:'json'}) || {paused:true,dryRun:true}; }
export async function notice(value) { await controls().setJSON('health',{...value,at:Date.now()}); }
export async function sessionKey() {
  if(/^[a-f0-9]{64}$/.test(process.env.RITMO_SESSION_KEY||'')) return Buffer.from(process.env.RITMO_SESSION_KEY,'hex');
  const wrapped=await controls().get('session-key');
  if(!wrapped || !/^[a-f0-9]{64}$/.test(process.env.RITMO_MACHINE_KEY||''))throw new Error('Trasferimento sessione non completato');
  const key=sessionEnvelope(Buffer.from(process.env.RITMO_MACHINE_KEY,'hex'),'engine-key').open(wrapped);
  if(key.length!==32)throw new Error('Chiave sessione non valida');
  return key;
}
