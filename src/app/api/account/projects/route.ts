import {currentAccount} from '@/lib/accounts/auth';
import {getProjects,putProjects} from '@/lib/projects/store';
import {projectHandlers} from '@/lib/projects/http';
export const dynamic='force-dynamic';
const handlers=projectHandlers({account:currentAccount,read:getProjects,save:putProjects});
export const GET=handlers.GET;
export const PUT=handlers.PUT;
