import {scheduledTick} from '@/lib/automation/http';
import {runStore} from '@/lib/automation/store';
import {workflowStore,dueWorkflowIds} from '@/lib/automation/workflow-store';
import {scheduledWorkflowTick} from '@/lib/automation/workflow-http';
import {getAccountProviderKey} from '@/lib/accounts/vault';
export const dynamic='force-dynamic';
export const maxDuration=60;
export async function POST(req:Request){
 const result=await scheduledWorkflowTick(req,{workflows:workflowStore,runs:runStore,dueIds:dueWorkflowIds,getKey:a=>getAccountProviderKey('openrouter',a)});
 // Legacy custom-secret one-time local schedules remain available when explicitly configured.
 if(result.status===403)return scheduledTick(req,runStore);
 return result;
}
export const GET=POST;
