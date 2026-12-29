import {verifyMachine} from '../machine-auth.mjs';
import {tick} from '../alarm.mjs';
export default async function(request,context){
  if(request.method!=='POST'||!verifyMachine(request,'',process.env.RITMO_ALARM_KEY))
    return new Response(null,{status:404});
  return Response.json({next:await tick(context)},{headers:{'cache-control':'no-store'}});
}
