import {currentAccount} from '../accounts/auth';
import {authHandlers} from './auth-http';
import {listCredentials,getCredential,writeCredential,putPending,consumePending} from './auth-store';
import {readExternal,reserveMcp} from './store';
export const mcpAuth=authHandlers({account:currentAccount,read:readExternal,list:listCredentials,get:getCredential,write:writeCredential,pending:putPending,consume:consumePending,reserve:reserveMcp});
