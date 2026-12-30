import {tick,refreshAlarm} from '../alarm.mjs';
export const config={schedule:'*/30 * * * *'};
export default async function(_request,context){
  // Reserve time for a direct check within the 30 s scheduled function.
  const deadline=AbortSignal.timeout(26000);
  if(process.env.RITMO_ALARM_URL && await refreshAlarm(6000)){
    console.info('Ritmo clock: conferma GAS');
    return;
  }
  console.info('Ritmo clock: verifica diretta');
  await tick(context,undefined,deadline);
}
