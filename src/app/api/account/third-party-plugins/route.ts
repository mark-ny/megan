import {currentAccount} from '@/lib/accounts/auth';
import {externalHandlers} from '@/lib/external-plugins/http';
import {readExternal,saveExternal,reserveMcp} from '@/lib/external-plugins/store';
import {remoteTools,remoteCall} from '@/lib/external-plugins/mcp';
import {getAccountProviderKey} from '@/lib/accounts/vault';
import {suggestTool} from '@/lib/external-plugins/suggest';
import {mcpAuth} from '@/lib/external-plugins/auth-runtime';
export const dynamic='force-dynamic';
export const runtime='nodejs';
export const maxDuration=50;
export const {GET,PUT,POST}=externalHandlers({savedToken:mcpAuth.savedToken,account:currentAccount,read:readExternal,save:saveExternal,reserve:reserveMcp,discover:remoteTools,call:remoteCall,suggest:async(account,tools,intent,forbidden,signal)=>{
 const key=await getAccountProviderKey('openrouter',account);
 if(!key)throw Error('Saved free-model key unavailable.');
 return suggestTool(tools,intent,key,forbidden,signal);
}});
