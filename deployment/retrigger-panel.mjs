import {api,panelId} from './netlify-admin.mjs';
const site=await api.getSite({site_id:panelId});
const result=await api.restoreSiteDeploy({site_id:panelId,deploy_id:site.published_deploy.id});
console.log(JSON.stringify({id:result.id,state:result.state,context:result.context}));
