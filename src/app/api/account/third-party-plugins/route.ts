import {currentAccount} from '@/lib/accounts/auth';
import {externalHandlers} from '@/lib/external-plugins/http';
import {readExternal,saveExternal,reserveMcp} from '@/lib/external-plugins/store';
import {remoteTools,remoteCall} from '@/lib/external-plugins/mcp';
import {getAccountProviderKey} from '@/lib/accounts/vault';
import {suggestTool} from '@/lib/external-plugins/suggest';
import {mcpAuth} from '@/lib/external-plugins/auth-runtime';
import {packageImportHandler} from '@/lib/external-plugins/package-import-http';
import {dispatchExternalPluginAPI} from '@/lib/external-plugins/api-dispatch';
export const dynamic='force-dynamic';
export const runtime='nodejs';
export const maxDuration=50;
const library=externalHandlers({savedToken:mcpAuth.savedToken,account:currentAccount,read:readExternal,save:saveExternal,reserve:reserveMcp,discover:remoteTools,call:remoteCall,suggest:async(account,tools,intent,forbidden,signal)=>{
 const key=await getAccountProviderKey('openrouter',account);
 if(!key)throw Error('Saved free-model key unavailable.');
 return suggestTool(tools,intent,key,forbidden,signal);
}});

const dispatch=dispatchExternalPluginAPI({library,authorization:mcpAuth,importPreview:packageImportHandler({account:currentAccount,reserve:reserveMcp})});
export const GET=dispatch,POST=dispatch,PUT=dispatch;
