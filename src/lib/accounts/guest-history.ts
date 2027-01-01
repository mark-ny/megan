import type {ChatContext} from '../intelligence/task-context';
import type {ClarificationRound} from '../intelligence/clarification';

export const GUEST_HISTORY_KEY='megan_tasks_v2_byok';
export const GUEST_CONTEXT_UNAVAILABLE='Private attachments or clarification answers were not retained after refresh. Reattach the original material and send a new message. Your existing answer is preserved.';
type GuestMessage={role:'user'|'assistant';context?:ChatContext[];clarification?:ClarificationRound[];guestRecoveryUnavailable?:boolean;toolActivity?:unknown};
type GuestTask={messages:GuestMessage[]};

/** Only the browser-session history snapshot is sanitized. The active task
 * remains untouched in React memory and verified account history uses its own
 * encrypted storage path. Old guest snapshots are also sanitized on restore. */
export function sanitizeGuestHistory<T extends Record<string,GuestTask>>(tasks:T):T{
 if(!tasks||typeof tasks!=='object'||Array.isArray(tasks))return {} as T;
 const safe:Record<string,GuestTask>=Object.create(null);
 for(const [id,task] of Object.entries(tasks)){
  if(!task||typeof task!=='object'||!Array.isArray(task.messages))continue;
  let priorAttachmentLost=false;
  const messages:GuestMessage[]=[];
  for(const message of task.messages){
   if(!message||typeof message!=='object'||!['user','assistant'].includes(message.role))continue;
   const {context,clarification,toolActivity:_,...rest}=message;
   if(message.role==='user')priorAttachmentLost=Boolean(message.guestRecoveryUnavailable||Array.isArray(context)&&context.length);
   const answered=Array.isArray(clarification)&&clarification.some(round=>Boolean(round?.answers?.length));
   // Pending, unanswered cards without missing references may still resume on
   // guest reload. Submitted answers and dependent questions never persist.
   const unavailable=Boolean(message.guestRecoveryUnavailable||priorAttachmentLost||answered);
   const keepClarification=message.role==='assistant'&&!unavailable&&Array.isArray(clarification);
   messages.push({...rest,...(keepClarification?{clarification}:{}),...(unavailable?{guestRecoveryUnavailable:true}:{})});
  }
  safe[id]={...task,messages};
 }
 return safe as T;
}
