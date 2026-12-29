import {currentAccount} from '@/lib/accounts/auth';
import {saveAccountKeys} from '@/lib/accounts/vault';
import {createConnectionsHandler} from '@/lib/accounts/connections-http';
export const dynamic='force-dynamic';
export const POST=createConnectionsHandler({currentAccount,saveAccountKeys});
