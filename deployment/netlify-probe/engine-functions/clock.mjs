import {tick,refreshAlarm} from '../alarm.mjs';
export const config={schedule:'* * * * *'};
export default async function(_request,context){
  if(!process.env.RITMO_ALARM_URL || !await refreshAlarm())await tick(context);
}
