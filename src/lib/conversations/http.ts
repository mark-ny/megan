import {sameOrigin} from '../accounts/origin';
import {ChatError,readBounded} from '../intelligence/protocol';
import {MAX_CONVERSATION_REQUEST_BYTES,parseSave,parseDelete,validConversationId,type ConversationSummary,type ConversationSnapshot,type SavedConversation} from './format';
type Account={id:string};
type Dependencies={
 currentAccount:()=>Promise<Account|null>;
 listConversations:(account:string)=>Promise<ConversationSummary[]>;
 readConversation:(account:string,id:string)=>Promise<SavedConversation|null>;
 saveConversation:(account:string,id:string,expectedRevision:number,snapshot:ConversationSnapshot)=>Promise<ConversationSummary>;
 deleteConversation:(account:string,id:string,expectedRevision:number)=>Promise<number>;
};
const headers={'Cache-Control':'private, no-store, max-age=0','Vary':'Cookie, Authorization','X-Content-Type-Options':'nosniff'};
const response=(body:unknown,status=200)=>Response.json(body,{status,headers});
const failure=(error:unknown)=>error instanceof ChatError?response({error:error.message},error.status):response({error:'Cloud history temporarily unavailable. Keep this conversation open and retry.'},503);
async function json(req:Request,limit:number){
 if(!req.headers.get('content-type')?.toLowerCase().startsWith('application/json'))throw new ChatError(415,'Expected JSON.');
 if(Number(req.headers.get('content-length')||0)>limit)throw new ChatError(413,'Conversation request exceeds the 1.5 MB cloud history limit.');
 try{return JSON.parse(await readBounded(req.body,limit));}catch(e){if(e instanceof ChatError)throw e;throw new ChatError(400,'Invalid conversation request.');}
}
export function createConversationHandlers(deps:Dependencies){
 async function identity(req:Request,write=false){
  if(!sameOrigin(req,write)||req.headers.get('sec-fetch-site')==='cross-site')throw new ChatError(403,'Cross-origin conversation request rejected.');
  const account=await deps.currentAccount();
  if(!account)throw new ChatError(401,'Sign in with a verified account to access cloud history.');
  if(new URL(req.url).searchParams.get('accountId')!==account.id)throw new ChatError(409,'Your sign-in changed. Refresh Megan.');
  return account.id;
 }
 async function item(req:Request,id:unknown,write=false){
  const account=await identity(req,write);
  if(!validConversationId(id))throw new ChatError(400,'Invalid conversation ID.');
  return {account,id};
 }
 return {
  async list(req:Request){try{return response({conversations:await deps.listConversations(await identity(req))})}catch(e){return failure(e)}},
  async read(req:Request,id:unknown){try{const x=await item(req,id);const data=await deps.readConversation(x.account,x.id);return data?response(data):response({error:'Conversation not found.'},404)}catch(e){return failure(e)}},
  async save(req:Request,id:unknown){try{const x=await item(req,id,true),{expectedRevision,snapshot}=parseSave(await json(req,MAX_CONVERSATION_REQUEST_BYTES));const conversation=await deps.saveConversation(x.account,x.id,expectedRevision,snapshot);return response({conversation},expectedRevision===0?201:200)}catch(e){return failure(e)}},
  async remove(req:Request,id:unknown){try{const x=await item(req,id,true),expectedRevision=parseDelete(await json(req,1024));return response({deleted:true,revision:await deps.deleteConversation(x.account,x.id,expectedRevision)})}catch(e){return failure(e)}},
 };
}
