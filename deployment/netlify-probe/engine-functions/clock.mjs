import { settings, controls, notice } from '../engine-state.mjs';
import { sheetValues } from '../lite-sheet.mjs';
import { needsWork } from '../pending-work.mjs';
import { engineRequest } from '../machine-auth.mjs';
export const config={schedule:'* * * * *'};
export default async function(_request,context) {
  const [cfg]=await Promise.all([settings(),controls().setJSON('clock',{at:Date.now()})]);
  if(cfg.paused) return;
  try {
    if(!needsWork(await sheetValues(process.env),Date.now(),cfg.dryRun)) return;
    const r=await engineRequest(context.site.url.replace(/\/$/,''),process.env.RITMO_MACHINE_KEY,'/.netlify/functions/dispatch-background',{action:'tick'});
    if(r.status!==202) throw new Error('Worker non accettato');
  } catch {
    await notice({status:'error',message:'Il timer non ha completato il controllo. Nuovo tentativo al minuto successivo.'});
    throw new Error('Controllo automatico non completato');
  }
}
