import {currentAccount} from '@/lib/accounts/auth';
import {reserveMcp} from '@/lib/external-plugins/store';
import {packageImportHandler} from '@/lib/external-plugins/package-import-http';
export const dynamic='force-dynamic';
export const runtime='nodejs';
export const maxDuration=25;
export const POST=packageImportHandler({account:currentAccount,reserve:reserveMcp});
