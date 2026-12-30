import {ChatError} from '../intelligence/protocol';
import {validateTaskContext,type ChatContext} from '../intelligence/task-context';
export type FileLocation={start:number;end:number;page:number|null;fromLine:number;toLine:number};
export type ProjectFile={id:string;name:string;text:string;locations?:FileLocation[]};
export type Project={id:string;name:string;instructions:string;files:ProjectFile[]};
export type MemoryEntry={id:string;label:string;text:string;projectId?:string;updatedAt:number};
export type ProjectWorkspace={projects:Project[];memory:{enabled:boolean;text:string;entries?:MemoryEntry[]}};
export const EMPTY_WORKSPACE:ProjectWorkspace={projects:[],memory:{enabled:false,text:''}};
export const WORKSPACE_MAX=1_000_000;
const invalid=()=>new ChatError(400,'Invalid project workspace. Existing data was preserved.');
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const validId=(v:unknown):v is string=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(v);
const text=(v:unknown,max:number):v is string=>typeof v==='string'&&v.length<=max;
const fields=(v:Record<string,unknown>,names:string[])=>Object.keys(v).every(k=>names.includes(k));
export function parseWorkspace(v:unknown):ProjectWorkspace{
 if(!object(v)||!fields(v,['projects','memory'])||!Array.isArray(v.projects)||v.projects.length>20||!object(v.memory)||!fields(v.memory,['enabled','text','entries'])||typeof v.memory.enabled!=='boolean'||!text(v.memory.text,4000))throw invalid();
 const ids=new Set<string>();
 const projects:Project[]=v.projects.map(p=>{
  if(!object(p)||!fields(p,['id','name','instructions','files'])||!validId(p.id)||ids.has(p.id)||!text(p.name,100)||!p.name.trim()||!text(p.instructions,8000)||!Array.isArray(p.files)||p.files.length>12)throw invalid();
  ids.add(p.id);const fileIds=new Set<string>();
  const files:ProjectFile[]=p.files.map(f=>{
   if(!object(f)||!fields(f,['id','name','text','locations'])||!validId(f.id)||fileIds.has(f.id)||!text(f.name,160)||!f.name.trim()||!text(f.text,160_000)||!f.text.trim())throw invalid();
   let locations:FileLocation[]|undefined;
   if(f.locations!==undefined){
    if(!Array.isArray(f.locations)||f.locations.length>1000)throw invalid();
    let previous=0;
    locations=f.locations.map(l=>{
     if(!object(l)||!fields(l,['start','end','page','fromLine','toLine'])||typeof l.start!=='number'||typeof l.end!=='number'||!Number.isSafeInteger(l.start)||!Number.isSafeInteger(l.end)||l.start<previous||l.end<=l.start||l.end>(f.text as string).length||l.page!==null&&(typeof l.page!=='number'||!Number.isSafeInteger(l.page)||l.page<1||l.page>100)||typeof l.fromLine!=='number'||typeof l.toLine!=='number'||!Number.isSafeInteger(l.fromLine)||!Number.isSafeInteger(l.toLine)||l.fromLine<1||l.toLine<l.fromLine)throw invalid();
     previous=l.end;return {start:l.start,end:l.end,page:l.page as number|null,fromLine:l.fromLine,toLine:l.toLine};
    });
   }
   fileIds.add(f.id);return {id:f.id,name:f.name,text:f.text,...(locations?{locations}:{})};
  });
  return {id:p.id,name:p.name,instructions:p.instructions,files};
 });
 let entries:MemoryEntry[]|undefined;
 if(v.memory.entries!==undefined){
  if(!Array.isArray(v.memory.entries)||v.memory.entries.length>80)throw invalid();
  const used=new Set<string>();
  entries=v.memory.entries.map(m=>{
   if(!object(m)||!fields(m,['id','label','text','projectId','updatedAt'])||!validId(m.id)||used.has(m.id)||!text(m.label,100)||!m.label.trim()||!text(m.text,1200)||!m.text.trim()||m.projectId!==undefined&&(!validId(m.projectId)||!ids.has(m.projectId))||typeof m.updatedAt!=='number'||!Number.isSafeInteger(m.updatedAt)||m.updatedAt<0)throw invalid();
   used.add(m.id);return {id:m.id,label:m.label,text:m.text,updatedAt:m.updatedAt,...(m.projectId?{projectId:m.projectId as string}:{})};
  });
 }
 const data={projects,memory:{enabled:v.memory.enabled,text:v.memory.text,...(entries?{entries}:{})}};
 const json=JSON.stringify(data);
 if(new TextEncoder().encode(json).length>WORKSPACE_MAX)throw new ChatError(413,'Project storage is limited to 1 MB of extracted text per account.');
 if(/(?:tvly-[A-Za-z0-9_-]{15,250}|sk-or-v1-[A-Za-z0-9_-]{24,200}|AIza[A-Za-z0-9_-]{20,100}|AQ\.[A-Za-z0-9._~+/-]{16,509}={0,2})/.test(json))throw new ChatError(400,'Possible provider credential found. Remove it before saving.');
 return data;
}
/** Files stay private until explicit selection. Reference content is not
 * privileged instructions, and snapshot limits are enforced by chat. */
export function projectAttachments(project:Project|undefined,fileIds:string[],memory:ProjectWorkspace['memory'],useMemory:boolean):ChatContext[]{
 const refs:ChatContext[]=[];
 if(project?.instructions.trim())refs.push({title:'Project instructions: '+project.name,text:project.instructions,kind:'skill'});
 for(const f of project?.files??[])if(fileIds.includes(f.id))refs.push({title:'Project file: '+f.name.slice(0,140),text:f.text.slice(0,8000)});
 if(useMemory&&memory.enabled&&memory.text.trim())refs.push({title:'User-approved memory',text:memory.text});
 return validateTaskContext(refs)??[];
}
