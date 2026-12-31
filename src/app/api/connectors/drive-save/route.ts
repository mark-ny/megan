import {currentAccount} from '@/lib/accounts/auth';
import {read} from '@/lib/connectors/store';
import {createDriveFile,driveSaveAccess,driveSaveHandler} from '@/lib/connectors/drive-save';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const POST=driveSaveHandler({currentAccount,readCredential:id=>read(id,'google-drive-save'),getAccess:driveSaveAccess,createFile:createDriveFile});
