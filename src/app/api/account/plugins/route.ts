import {currentAccount} from '@/lib/accounts/auth';
import {pluginHandlers} from '@/lib/plugins/http';
import {listPlugins,setPlugin} from '@/lib/plugins/store';
export const dynamic='force-dynamic';
export const {GET,PUT}=pluginHandlers({account:currentAccount,list:listPlugins,set:setPlugin});
