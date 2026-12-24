import {settings,controls} from '../engine-state.mjs';
import {sheetValues} from '../lite-sheet.mjs';
import {engineRequest} from '../machine-auth.mjs';
import {schedule} from '../economy.mjs';
export const config={schedule:'* * * * *'};
export default async function(_request,context){
  const cfg=await settings();
  if(cfg.paused)return;
  await schedule(controls(),cfg,()=>sheetValues(process.env),token=>
    engineRequest(context.site.url.replace(/\/$/,''),process.env.RITMO_MACHINE_KEY,
      '/.netlify/functions/dispatch-background',{action:'tick',token}));
}
