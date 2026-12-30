import {validateTaskContext,type ChatContext} from '../intelligence/task-context';
import {parseWorkspace,type ProjectWorkspace,type ProjectFile,type MemoryEntry,type FileLocation} from './format';
import type {KnowledgeDocument} from '../knowledge';
const stop=new Set('the and for about this that from with into are was were what when how your our you can will would please make need use using tell more'.split(' '));
const terms=(s:string,limit=2000)=>Array.from(new Set((s.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]{2,}/gu)??[]).filter(x=>!stop.has(x)))).slice(0,limit);
function lexical(query:string,text:string,title:string){
 const tokens=terms(query,60);if(!tokens.length)return 0;
 const wordset=new Set(terms(text)),titleSet=new Set(terms(title));
 // No embeddings or model calls. Exact word boundaries avoid incidental substring hits.
 let hits=0,score=0;
 for(const t of tokens){if(wordset.has(t)){hits++;score+=3}if(titleSet.has(t)){hits++;score+=5}}
 const phrase=query.trim().toLowerCase();if(phrase.length>=5&&text.toLowerCase().includes(phrase))score+=8;
 return hits?score:0;
}
export type RetrievalCandidate={id:string;title:string;location:string;text:string;kind:'document'|'memory';score:number};
export function projectFileFromDocument(doc:KnowledgeDocument):ProjectFile{
 let text='';const locations:FileLocation[]=[];
 for(const c of doc.chunks){if(text)text+='\n';const start=text.length;text+=c.text;locations.push({start,end:text.length,page:c.page,fromLine:c.fromLine,toLine:c.toLine})}
 if(!text.trim()||text.length>160000)throw Error('Extracted document is empty or exceeds 160,000 characters.');
 return {id:doc.id,name:doc.fileName,text,locations};
}
function fileCandidates(file:ProjectFile,query?:string):RetrievalCandidate[]{
 const ranges=file.locations?.length?file.locations:Array.from({length:Math.ceil(file.text.length/1100)},(_,i)=>({start:i*1100,end:Math.min((i+1)*1100,file.text.length),page:null,fromLine:null,toLine:null}));
 return ranges.map((r,i)=>{
  const text=file.text.slice(r.start,r.end),location=r.fromLine===null?'characters '+(r.start+1)+'–'+r.end:(r.page?'page '+r.page+', ':'')+'lines '+r.fromLine+'–'+r.toLine;
  return {id:'file:'+file.id+':'+i,title:file.name,location,text,kind:'document' as const,score:query===undefined?0:lexical(query,text,file.name)};
 }).filter(c=>query===undefined||c.score>0);
}
function memoryCandidate(m:MemoryEntry,query:string):RetrievalCandidate{return {id:'memory:'+m.id,title:m.label,location:m.projectId?'Project memory':'Personal memory',text:m.text,kind:'memory',score:lexical(query,m.text,m.label)}}
/** Only search explicit project + enabled approved memory. A project-private
 * note can never surface outside its owning project. Returned snippets are
 * only local previews; user selects the exact subset before provider access. */
export function searchProjectContext(data:ProjectWorkspace,projectId:string|undefined,query:string,{includeMemory=false,selectedFiles=[] as string[]}={}){
 if(!query.trim()||query.length>300)throw Error('Use a query of 1–300 characters.');
 const p=data.projects.find(p=>p.id===projectId);
 const docs=(p?.files??[]).filter(f=>!selectedFiles.length||selectedFiles.includes(f.id)).flatMap(f=>fileCandidates(f,query));
 const memories=includeMemory&&data.memory.enabled?(data.memory.entries??[]).filter(m=>!m.projectId||m.projectId===p?.id).map(m=>memoryCandidate(m,query)).filter(m=>m.score>0):[];
 return [...docs,...memories].sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id)).slice(0,16);
}
export function retrievalAttachments(data:ProjectWorkspace,projectId:string|undefined,candidates:RetrievalCandidate[],options:{instructions:boolean;legacyMemory:boolean}):ChatContext[]{
 const p=data.projects.find(p=>p.id===projectId);
 const refs:ChatContext[]=[];
 if(options.instructions&&p?.instructions.trim())refs.push({title:'Project instructions: '+p.name,text:p.instructions,kind:'skill'});
 // Packing locations into labelled excerpts keeps citations and stays within
 // existing per-task limits. No invisible truncation of a selected candidate.
 const pack=(items:RetrievalCandidate[])=>items.map((c,i)=>'['+(i+1)+'] '+c.title+' ('+c.location+')\n'+c.text).join('\n\n');
 const allowed=[...(p?.files??[]).flatMap(f=>fileCandidates(f)),...(data.memory.enabled?(data.memory.entries??[]).filter(m=>!m.projectId||m.projectId===p?.id).map(m=>memoryCandidate(m,'')):[])];
 const resolved=candidates.map(c=>{
  const source=allowed.find(a=>a.id===c.id);
  if(!source||source.kind!==c.kind||source.text!==c.text||source.title!==c.title||source.location!==c.location)throw Error('A selected excerpt is stale or outside the current project. Search again.');
  return source;
 });
 const docs=pack(resolved.filter(c=>c.kind==='document'));
 const memory=[options.legacyMemory&&data.memory.enabled?data.memory.text.trim():'',data.memory.enabled?pack(resolved.filter(c=>c.kind==='memory')):''].filter(Boolean).join('\n\n');
 if(docs)refs.push({title:'Selected project document excerpts',text:docs});
 if(memory)refs.push({title:'User-approved memory excerpts',text:memory});
 return validateTaskContext(refs)??[];
}
const eq=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
/** Three-way merge only disjoint edits. Never override a concurrent edit or
 * silently resurrect a deleted project or memory record. */
export function mergeProjectWorkspaces(base:ProjectWorkspace,local:ProjectWorkspace,remote:ProjectWorkspace):ProjectWorkspace{
 function scalar<T>(b:T,l:T,r:T,label:string):T{if(eq(l,b))return r;if(eq(r,b)||eq(l,r))return l;throw Error('Conflicting edits to '+label+'. Export your draft and review the newest version.')}
 function list<T extends {id:string}>(b:T[],l:T[],r:T[],label:string):T[]{
  const ids=new Set([...b,...l,...r].map(x=>x.id));const out:T[]=[];
  for(const id of ids){const value=scalar(b.find(x=>x.id===id),l.find(x=>x.id===id),r.find(x=>x.id===id),label+' '+id);if(value)out.push(value)}
  return out;
 }
 return parseWorkspace({projects:list(base.projects,local.projects,remote.projects,'project'),memory:{enabled:scalar(base.memory.enabled,local.memory.enabled,remote.memory.enabled,'memory setting'),text:scalar(base.memory.text,local.memory.text,remote.memory.text,'general memory'),entries:list(base.memory.entries??[],local.memory.entries??[],remote.memory.entries??[],'memory record')}});
}
