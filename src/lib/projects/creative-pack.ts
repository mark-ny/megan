import {parseWorkspace,WORKSPACE_MAX,type ProjectWorkspace} from './format';
export type CreativeProjectPack={format:'megan-creative-project-v1';name:string;instructions:string;files:{name:string;text:string}[]};
const invalid=()=>new Error('Invalid creative project pack. Your existing workspace was not changed.');
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,fields:string[])=>Object.keys(v).length===fields.length&&fields.every(k=>Object.hasOwn(v,k));
const str=(v:unknown,max:number):v is string=>typeof v==='string'&&v.length<=max;
export const CREATIVE_PACK_MAX_BYTES=WORKSPACE_MAX;
/** The selected JSON contains one project only. It cannot set IDs, memory,
 * account state, existing projects, instructions outside the new project, or actions. */
export function parseCreativePack(text:string):CreativeProjectPack{
 if(typeof text!=='string'||new TextEncoder().encode(text).length>CREATIVE_PACK_MAX_BYTES)throw invalid();
 let raw:unknown;try{raw=JSON.parse(text)}catch{throw invalid();}
 if(!object(raw)||!exact(raw,['format','name','instructions','files'])||raw.format!=='megan-creative-project-v1'||!str(raw.name,100)||!raw.name.trim()||!str(raw.instructions,8000)||!Array.isArray(raw.files)||raw.files.length>12)throw invalid();
 const files=raw.files.map(f=>{
  if(!object(f)||!exact(f,['name','text'])||!str(f.name,160)||!f.name.trim()||!str(f.text,160000)||!f.text.trim())throw invalid();
  return {name:f.name,text:f.text};
 });
 if(!raw.instructions.trim()&&!files.length)throw invalid();
 const pack={format:'megan-creative-project-v1' as const,name:raw.name,instructions:raw.instructions,files};
 // Also run the same workspace validator (size, schema, known credentials)
 // before the preview is even displayed. IDs here are synthetic dry-run only.
 parseWorkspace({projects:[{id:'preview-project',name:pack.name,instructions:pack.instructions,files:pack.files.map((f,i)=>({...f,id:'preview-file-'+i}))}],memory:{enabled:false,text:''}});
 return pack;
}
export function addCreativePackDraft(workspace:ProjectWorkspace,pack:CreativeProjectPack,makeId:()=>string=()=>crypto.randomUUID()):{workspace:ProjectWorkspace;projectId:string}{
 const validated=parseCreativePack(JSON.stringify(pack)),projectId=makeId();
 const next=parseWorkspace({...workspace,projects:[...workspace.projects,{id:projectId,name:validated.name,instructions:validated.instructions,files:validated.files.map(f=>({...f,id:makeId()}))}]});
 return {workspace:next,projectId};
}
