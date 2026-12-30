import {currentAccount} from '@/lib/accounts/auth';
import {externalHandlers} from '@/lib/external-plugins/http';
import {readExternal,saveExternal,reserveMcp} from '@/lib/external-plugins/store';
import {remoteTools,remoteCall} from '@/lib/external-plugins/mcp';
export const dynamic='force-dynamic';
export const runtime='nodejs';
export const maxDuration=40;
export const {GET,PUT,POST}=externalHandlers({account:currentAccount,read:readExternal,save:saveExternal,reserve:reserveMcp,discover:remoteTools,call:remoteCall});
