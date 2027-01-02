import {currentAccount} from '@/lib/accounts/auth';
import {readDriveSaveVersion,replaceDriveSaveVersion} from '@/lib/connectors/store';
import {resolveDriveFolder} from '@/lib/connectors/drive-folder';
import {createDriveFile,driveSaveAccess,driveSaveHandler} from '@/lib/connectors/drive-save';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const POST=driveSaveHandler({currentAccount,readCredential:readDriveSaveVersion,getAccess:driveSaveAccess,resolveFolder:(id,token,snapshot)=>resolveDriveFolder(id,token,snapshot,{read:()=>readDriveSaveVersion(id),replace:(expected,value)=>replaceDriveSaveVersion(id,expected,value)}),createFile:createDriveFile});
