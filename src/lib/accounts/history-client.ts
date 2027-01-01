import {normalizeSnapshot} from '../conversations/format';
import type {ArtifactVersion,RecoveryCheckpoint} from '../conversations/format';
import type {ChatContext} from '../intelligence/task-context';
import type {ToolActivity} from '../intelligence/tool-activity';
import type {ClarificationRound} from '../intelligence/clarification';
export type HistoryMessage={
 id:string;role:'user'|'assistant';content:string;provider?:string;modelId?:string;modelName?:string;latency?:number;error?:boolean;interruption?:string;truncated?:boolean;context?:ChatContext[];clarification?:ClarificationRound[];checkpoint?:RecoveryCheckpoint;taskSystem?:string;artifactVersions?:ArtifactVersion[];toolActivity?:ToolActivity[]
};
export type HistorySummary={id:string;title:string;modelId:string;messageCount:number;revision:number;updatedAt:string;projectId?:string;parentConversationId?:string};
export type HistorySnapshot={id:string;title:string;modelId:string;systemPrompt:string;messages:HistoryMessage[];projectId?:string;parentConversationId?:string};
export type HistoryDetail={conversation:HistorySummary;messages:HistoryMessage[];systemPrompt:string};
export type HistoryState={items:HistorySummary[];loading:boolean;pending:number;unsaved:string[];error:string;conflicts?:string[]};
const EMPTY:HistoryState={items:[],loading:false,pending:0,unsaved:[],error:''};
const sort=(items:HistorySummary[])=>[...items].sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));
export class HistoryRequestError extends Error{
 constructor(message:string,public readonly status:number){super(message)}
}
async function response<T>(r:Response):Promise<T>{
 const d=await r.json().catch(()=>null);
 if(!r.ok)throw new HistoryRequestError(typeof d?.error==='string'?d.error:'Conversation history request failed.',r.status);
 return d as T;
}
/** One instance per verified account. Revision is learned from full reads and
 * successful saves, never from a newer list summary while local edits are pending. */
export class AccountHistoryClient{
 private state:HistoryState=EMPTY;
 private revisions=new Map<string,number>();
 private queues=new Map<string,Promise<unknown>>();
 private dirty=new Set<string>();
 private conflicts=new Set<string>();
 private pendingSnapshots=new Map<string,HistorySnapshot>();
 private ambiguous=new Map<string,{revision:number;snapshot:HistorySnapshot}>();
 private retryable=new Set<string>();
 private disposed=false;
 private sequence=0;
 private refreshId=0;
 private refreshTask?:{sequence:number;promise:Promise<void>};
 private listeners=new Set<()=>void>();
 constructor(readonly accountId:string,private fetcher:typeof fetch=(...args)=>globalThis.fetch(...args)){}
 subscribe=(listen:()=>void)=>{this.listeners.add(listen);return()=>this.listeners.delete(listen)};
 snapshot=()=>this.state;
 open(){this.disposed=false}
 close(){this.disposed=true;this.refreshId++;this.refreshTask=undefined;this.listeners.clear();this.pendingSnapshots.clear();this.ambiguous.clear();this.retryable.clear();this.dirty.clear();this.conflicts.clear();this.revisions.clear()}
 private emit(p:Partial<HistoryState>){if(this.disposed)return;this.state={...this.state,...p,unsaved:[...this.dirty],conflicts:[...this.conflicts]};for(const fn of this.listeners)fn()}
 private url(id?:string){return '/api/account/conversations'+(id?'/'+encodeURIComponent(id):'')+'?accountId='+encodeURIComponent(this.accountId)}
 private setItem(s:HistorySummary){this.sequence++;this.emit({items:sort([...this.state.items.filter(x=>x.id!==s.id),s])})}
 private async request<T>(id?:string,method='GET',body?:unknown){if(this.disposed)throw new HistoryRequestError('Your account changed.',401);const r=await this.fetcher(this.url(id),{method,cache:'no-store',signal:AbortSignal.timeout(25000),...(body!==undefined?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});if(this.disposed)throw new HistoryRequestError('Your account changed.',401);return response<T>(r)}
 refresh():Promise<void>{
  if(this.disposed)return Promise.resolve();
  const seq=this.sequence;
  // Focus, reconnect and manual refresh may fire together. Share only an
  // in-flight read for the unchanged account state, never cached history
  // or a read that started before a successful mutation.
  if(this.refreshTask?.sequence===seq)return this.refreshTask.promise;
  const refreshId=++this.refreshId;
  const current=()=>seq===this.sequence&&refreshId===this.refreshId;
  const promise=(async()=>{
   try{const d=await this.request<{conversations:HistorySummary[]}>();if(!Array.isArray(d?.conversations))throw Error('Invalid history response.');if(current())this.emit({items:sort(d.conversations),error:''});}
   catch(e){if(current())this.emit({error:e instanceof Error?e.message:'Could not load saved chats.'})}
   finally{if(refreshId===this.refreshId){this.refreshTask=undefined;this.emit({loading:false})}}
  })();
  this.refreshTask={sequence:seq,promise};
  this.emit({loading:true});
  return promise;
 }
 isUnsaved(id:string){return this.dirty.has(id)}
 isPending(id:string){return this.queues.has(id)}
 async read(id:string){
  // Do not overwrite local, not-yet-synced changes with a stale remote snapshot.
  if(this.dirty.has(id)||this.queues.has(id))return null;
  const d=await this.request<HistoryDetail>(id);
  if(this.dirty.has(id)||this.queues.has(id))return null;
  if(d?.conversation?.id!==id||!Array.isArray(d.messages))throw Error('Invalid saved conversation.');
  this.revisions.set(id,d.conversation.revision);this.conflicts.delete(id);this.setItem(d.conversation);return d
 }
 private enqueue<T>(id:string,fn:()=>Promise<T>){
  const before=this.queues.get(id)||Promise.resolve();
  const task=before.catch(()=>{}).then(fn);
  this.queues.set(id,task);this.emit({pending:this.state.pending+1});
  const finish=()=>{if(this.queues.get(id)===task)this.queues.delete(id);this.emit({pending:Math.max(0,this.state.pending-1)})};
  void task.then(finish,finish);return task
 }
 /** Exact draft copies stay in this account-scoped instance, never localStorage. */
 pendingSnapshot(id:string){const s=this.pendingSnapshots.get(id);return s?JSON.parse(JSON.stringify(s)) as HistorySnapshot:null}
 private payload(s:HistorySnapshot){return {title:s.title,modelId:s.modelId,systemPrompt:s.systemPrompt,messages:s.messages,...(s.projectId?{projectId:s.projectId}:{}),...(s.parentConversationId?{parentConversationId:s.parentConversationId}:{})}}
 private canonical(s:HistorySnapshot){return JSON.stringify(normalizeSnapshot(this.payload(s)))}
 private same(s:HistorySnapshot,d:HistoryDetail){try{return this.canonical(s)===this.canonical({id:d.conversation.id,title:d.conversation.title,modelId:d.conversation.modelId,systemPrompt:d.systemPrompt,messages:d.messages,projectId:d.conversation.projectId,parentConversationId:d.conversation.parentConversationId})}catch{return false}}
 /** Use only after explicit confirmation: discard local draft and open server revision. */
 async loadRemote(id:string){
  if(this.isPending(id))throw new HistoryRequestError('Wait for pending saves first.',409);
  const d=await this.request<HistoryDetail>(id);
  if(d?.conversation?.id!==id||!Array.isArray(d.messages))throw Error('Invalid saved conversation.');
  this.dirty.delete(id);this.pendingSnapshots.delete(id);this.ambiguous.delete(id);this.retryable.delete(id);this.conflicts.delete(id);this.revisions.set(id,d.conversation.revision);this.setItem(d.conversation);this.emit({error:''});return d;
 }
 /** A fresh ID is a fork, never an overwrite or resurrection of a deleted chat. */
 async fork(snapshot:HistorySnapshot,title?:string){
  const id=crypto.randomUUID();return this.save({...snapshot,id,title:(title??snapshot.title+' (branch)').slice(0,200),parentConversationId:snapshot.id});
 }
 async forkPending(id:string){
  const draft=this.pendingSnapshot(id);if(!draft)throw Error('No unsaved local draft.');
  if(this.isPending(id))throw new HistoryRequestError('Wait for pending saves first.',409);
  const result=await this.fork(draft,draft.title+' (recovered copy)');
  this.dirty.delete(id);this.pendingSnapshots.delete(id);this.ambiguous.delete(id);this.retryable.delete(id);this.conflicts.delete(id);this.revisions.delete(id);
  this.emit({error:''});void this.refresh();return result;
 }
 async retry(id:string){
  if(this.conflicts.has(id))throw new HistoryRequestError('Resolve the conflict before retrying.',409);
  if(this.isPending(id))return;
  const draft=this.pendingSnapshot(id);if(draft)return this.save(draft);
 }
 retryUnsaved(){for(const id of this.dirty)if(this.retryable.has(id)&&!this.conflicts.has(id)&&!this.isPending(id))void this.retry(id).catch(()=>{})}
 async exportSnapshot(id:string):Promise<HistorySnapshot>{
  const local=this.pendingSnapshot(id);if(local)return local;
  const d=await this.request<HistoryDetail>(id);if(d?.conversation?.id!==id||!Array.isArray(d.messages))throw Error('Invalid saved conversation.');
  return {id,title:d.conversation.title,modelId:d.conversation.modelId,systemPrompt:d.systemPrompt,messages:d.messages,...(d.conversation.projectId?{projectId:d.conversation.projectId}:{}),...(d.conversation.parentConversationId?{parentConversationId:d.conversation.parentConversationId}:{})};
 }
 save(s:HistorySnapshot){
  // Make a faithful immutable copy at the logical state, before another turn.
  const copy=JSON.parse(JSON.stringify(s)) as HistorySnapshot;this.dirty.add(s.id);this.pendingSnapshots.set(s.id,copy);
  const task=this.enqueue(s.id,async()=>{
   if(this.conflicts.has(s.id))throw new HistoryRequestError('This chat changed on another device. Local changes were kept in this tab. Copy them before refreshing to load the saved version.',409);
   try{
    let expected=this.revisions.get(copy.id)??0;
    let d:{conversation:HistorySummary};
    const put=()=>this.request<{conversation:HistorySummary}>(copy.id,'PUT',{expectedRevision:expected,...this.payload(copy)});
    try{d=await put()}catch(e){
     // A network failure can mean the write committed but its response was lost.
     // Reconcile only with a matching, immediately subsequent server revision of
     // our known ambiguous snapshot. Never infer success from titles or list summaries.
     const uncertain=this.ambiguous.get(copy.id);
     if(e instanceof HistoryRequestError&&e.status===409&&uncertain){
      const remote=await this.request<HistoryDetail>(copy.id);
      if(remote?.conversation?.id!==copy.id||remote.conversation.revision!==uncertain.revision+1||!this.same(uncertain.snapshot,remote))throw e;
      expected=remote.conversation.revision;this.revisions.set(copy.id,expected);this.ambiguous.delete(copy.id);
      if(this.same(copy,remote))d={conversation:remote.conversation};else d=await put();
     }else{if(!(e instanceof HistoryRequestError)||e.status>=500)this.ambiguous.set(copy.id,{revision:expected,snapshot:copy});throw e}
    }
    if(d?.conversation?.id!==copy.id||!Number.isInteger(d.conversation.revision))throw Error('Could not confirm the chat was saved.');
    this.revisions.set(copy.id,d.conversation.revision);
    // A later snapshot may be queued: only clear dirty at the end of the latest request.
    this.ambiguous.delete(copy.id);this.retryable.delete(copy.id);
    if(this.queues.get(copy.id)===task){this.dirty.delete(copy.id);this.pendingSnapshots.delete(copy.id)}
    this.setItem(d.conversation);this.emit({error:''});return d.conversation
   }catch(e){
    if(e instanceof HistoryRequestError&&e.status===409)this.conflicts.add(copy.id);
    if(!(e instanceof HistoryRequestError)||e.status>=500||e.status===408||e.status===429)this.retryable.add(copy.id);else this.retryable.delete(copy.id);
    this.emit({error:e instanceof Error?e.message:'Could not save chat.'});throw e
   }
  });
  return task
 }
 async remove(id:string){
  return this.enqueue(id,async()=>{
   const revision=this.revisions.get(id)??(this.dirty.has(id)?0:this.state.items.find(s=>s.id===id)?.revision??0);
   await this.request<{deleted:true;revision:number}>(id,'DELETE',{expectedRevision:revision});
   this.dirty.delete(id);this.pendingSnapshots.delete(id);this.ambiguous.delete(id);this.retryable.delete(id);this.conflicts.add(id);this.revisions.delete(id);this.sequence++;
   this.emit({items:this.state.items.filter(s=>s.id!==id),error:''})
  })
 }
}
