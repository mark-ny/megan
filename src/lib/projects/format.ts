import {ChatError} from '../intelligence/protocol';
import {validateTaskContext,type ChatContext} from '../intelligence/task-context';
export type ProjectFile={id:string;name:string;text:string};
export type Project={id:string;name:string;instructions:string;files:ProjectFile[]};
export type ProjectWorkspace={projects:Project[];memory:{enabled:boolean;text:string}};
export const EMPTY_WORKSPACE:ProjectWorkspace={projects:[],memory:{enabled:false,text:''}};
export const WORKSPACE_MAX=1_000_000;
const invalid=()=>new ChatError(400,'Invalid project workspace. Existing data was preserved.');
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const validId=(v:unknown):v is string=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(v);
const text=(v:unknown,max:number):v is string=>typeof v==='string'&&v.length<=max;
const fields=(v:Record<string,unknown>,names:string[])=>Object.keys(v).every(k=>names.includes(k));
export function parseWorkspace(v:unknown):ProjectWorkspace{
 if(!object(v)||!fields(v,['projects','memory'])||!Array.isArray(v.projects)||v.projects.length>20||!object(v.memory)||!fields(v.memory,['enabled','text'])||typeof v.memory.enabled!=='boolean'||!text(v.memory.text,4000))throw invalid();
 const ids=new Set<string>();
 const projects:Project[]=v.projects.map(p=>{
  if(!object(p)||!fields(p,['id','name','instructions','files'])||!validId(p.id)||ids.has(p.id)||!text(p.name,100)||!p.name.trim()||!text(p.instructions,8000)||!Array.isArray(p.files)||p.files.length>12)throw invalid();
  ids.add(p.id);const fileIds=new Set<string>();
  const files:ProjectFile[]=p.files.map(f=>{
   if(!object(f)||!fields(f,['id','name','text'])||!validId(f.id)||fileIds.has(f.id)||!text(f.name,160)||!f.name.trim()||!text(f.text,160_000)||!f.text.trim())throw invalid();
   fileIds.add(f.id);return {id:f.id,name:f.name,text:f.text};
  });
  return {id:p.id,name:p.name,instructions:p.instructions,files};
 });
 const data={projects,memory:{enabled:v.memory.enabled,text:v.memory.text}};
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
