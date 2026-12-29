export const MAX_SKILL_CHARS=48000;
export const MAX_SKILL_BYTES=100000;
export const MAX_SKILLS=200;
export const MAX_SKILL_PACK_BYTES=2_000_000;
export const MAX_SKILL_BATCH=12;
export type SkillSummary={slug:string;name:string;description:string;format:'md'|'json';updatedAt?:string};
export type Skill=SkillSummary&{instructions:string};
export function skillSlug(name:string){return name.normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,64).replace(/-+$/g,'')}
export function validSlug(v:unknown):v is string{return typeof v==='string'&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v)&&v.length<=64}
const tidy=(v:unknown)=>typeof v==='string'?v.trim().replace(/^["']|["']$/g,'').trim():'';
export function normalizeSkill(input:unknown):Skill{
 if(!input||typeof input!=='object'||Array.isArray(input))throw Error('Import a skill object containing a name and instructions.');
 const o=input as Record<string,unknown>,name=tidy(o.name),description=tidy(o.description),instructions=typeof o.instructions==='string'?o.instructions.trim():'';
 if(!name||name.length>100||/[\r\n\u0000-\u001f]/.test(name)||!validSlug(skillSlug(name)))throw Error('Use a skill name with letters or numbers, up to 100 characters.');
 if(description.length>500||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(description))throw Error('Description must be 500 characters or fewer.');
 if(!instructions)throw Error('This file has no full skill instructions. Import SKILL.md or a JSON skill with an instructions field.');
 if(instructions.length>MAX_SKILL_CHARS||new TextEncoder().encode(instructions).length>MAX_SKILL_BYTES)throw Error('Skill instructions exceed 48,000 characters or 100 KB.');
 if(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(instructions))throw Error('Skill instructions contain unsupported control characters.');
 if(o.format!=='md'&&o.format!=='json')throw Error('Choose Markdown or JSON.');
 return {slug:skillSlug(name),name,description,instructions,format:o.format};
}
export function parseSkill(raw:string,fileName:string):Skill{
 if(new TextEncoder().encode(raw).length>MAX_SKILL_BYTES)throw Error('Skill files must be 100 KB or smaller.');
 const text=raw.replace(/^\uFEFF/,'').replace(/\r\n/g,'\n').trim();
 if(!text)throw Error('This skill file is empty.');
 const fallback=fileName.replace(/\.(?:md|markdown|json)$/i,'').replace(/[_-]/g,' ').trim();
 if(/\.json$/i.test(fileName)){
  let parsed:unknown;try{parsed=JSON.parse(text)}catch{throw Error('Invalid JSON. Check the file and try again.')}
  if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw Error('JSON must contain one skill object: name, description and instructions.');
  const root=parsed as Record<string,unknown>;if(Array.isArray(root.entries))throw Error('This catalog contains skill names only, not actual instructions. Import the full Macro Skills pack instead.');const o=root.skill&&typeof root.skill==='object'&&!Array.isArray(root.skill)?root.skill as Record<string,unknown>:root;
  return normalizeSkill({name:o.name??o.title??fallback,description:o.description??'',instructions:o.instructions??o.content??o.prompt??o.body,format:'json'});
 }
 if(!/\.(?:md|markdown)$/i.test(fileName))throw Error('Choose a .md or .json skill file.');
 let name='',description='',instructions=text;
 const front=text.match(/^---\s*\n([\s\S]*?)\n---(?:\n|$)/);
 if(front){
  name=tidy(front[1].match(/^name:\s*([^\n]+)/m)?.[1]);
  const desc=front[1].match(/^description:\s*(.*)(?:\n((?:[ \t]+[^\n]*\n?)*))?/m);
  const value=tidy(desc?.[1]);description=/^[>|][-+]?$/.test(value)?tidy(desc?.[2]).replace(/\s+/g,' '):value;
  instructions=text.slice(front[0].length).trim();
 }
 if(!name)name=tidy(instructions.match(/^#\s+(.+)$/m)?.[1])||fallback;
 return normalizeSkill({name,description:description.slice(0,500),instructions,format:'md'});
}
export function slashQuery(input:string){const m=input.match(/(?:^|\s)\/([a-zA-Z0-9-]*)$/);return m?{query:m[1].toLowerCase(),start:input.length-m[1].length-1}:null}

export function parseSkillPack(raw:string,fileName:string):Skill[]{
 if(!/\.json$/i.test(fileName))return [parseSkill(raw,fileName)];
 if(new TextEncoder().encode(raw).length>MAX_SKILL_PACK_BYTES)throw Error('Skill packs must be 2 MB or smaller.');
 let parsed:unknown;try{parsed=JSON.parse(raw.replace(/^\uFEFF/,''))}catch{throw Error('Invalid JSON. Check the file and try again.')}
 const root=parsed&&typeof parsed==='object'&&!Array.isArray(parsed)?parsed as Record<string,unknown>:null;
 if(root&&Array.isArray(root.entries))throw Error('This catalog contains skill names only. Download and import the full Macro Skills pack instead.');
 const values=Array.isArray(parsed)?parsed:Array.isArray(root?.skills)?root.skills:null;
 if(!values)return [parseSkill(raw,fileName)];
 if(!values.length||values.length>MAX_SKILLS)throw Error('A skill pack must contain 1–200 full skills.');
 const skills=values.map((value,i)=>{
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid skill at entry '+(i+1)+'.');
  const o=value as Record<string,unknown>;
  try{return normalizeSkill({name:o.name??o.title,description:o.description??'',instructions:o.instructions??o.content??o.prompt??o.body,format:o.format==='md'?'md':'json'})}catch(e){throw Error('Skill '+(i+1)+' ('+String(o.name??'unnamed').slice(0,100)+'): '+(e instanceof Error?e.message:'Invalid instructions.'))}
 });
 if(new Set(skills.map(s=>s.slug)).size!==skills.length)throw Error('The pack contains duplicate skill names. Remove duplicates and retry.');
 return skills;
}
