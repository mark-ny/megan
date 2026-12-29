/** Catalog descriptors only. This module contains no private inventory or instructions. */
export const CATALOG_LIMIT = 100_000;
export const CATALOG_REPO = 'mark-ny/macro-skills';
export const GROUPS = ['engineering','design','business','audio','character','motion','video'] as const;
export type SkillGroup = typeof GROUPS[number];
export type CatalogEntry = {name:string;blob:string;group:SkillGroup;keywords:string[]};
export type Catalog = {version:1;repository:typeof CATALOG_REPO;commit:string;tree:string;entries:CatalogEntry[]};
const hex = /^[0-9a-f]{40}$/;
const slug = /^[a-z0-9][a-z0-9-]{0,79}$/;
const word = /^[a-z0-9][a-z0-9-]{0,39}$/;
export function parseCatalog(raw:string):Catalog {
  if (new TextEncoder().encode(raw).length > CATALOG_LIMIT) throw Error('Catalog exceeds size limit.');
  const obj=JSON.parse(raw);
  if (!obj || obj.version!==1 || obj.repository!==CATALOG_REPO || typeof obj.commit!=='string' || !hex.test(obj.commit) || typeof obj.tree!=='string' || !hex.test(obj.tree) || !Array.isArray(obj.entries) || !obj.entries.length || obj.entries.length>500) throw Error('Invalid Macro catalog.');
  const seen=new Set<string>();
  const entries:CatalogEntry[]=obj.entries.map((e:CatalogEntry)=>{
    if (!e || typeof e.name!=='string' || !slug.test(e.name) || seen.has(e.name) || typeof e.blob!=='string' || !hex.test(e.blob) || !GROUPS.includes(e.group) || !Array.isArray(e.keywords) || e.keywords.length>32 || e.keywords.some(k=>typeof k!=='string'||!word.test(k))) throw Error('Invalid or duplicate catalog entry.');
    seen.add(e.name);
    return {name:e.name,blob:e.blob,group:e.group,keywords:[...new Set(e.keywords)]};
  });
  return {version:1,repository:CATALOG_REPO,commit:obj.commit,tree:obj.tree,entries};
}
/** Accept raw JSON (including a UTF-8 BOM) or a complete copied Markdown JSON block. */
export function parseImportedCatalog(raw:string):Catalog {
  if(new TextEncoder().encode(raw).length>CATALOG_LIMIT)throw Error('Catalog exceeds size limit.');
  const text=raw.trim();
  if(!text)throw Error('Catalog is empty.');
  const fenced=text.match(/^```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n```$/i);
  return parseCatalog(fenced?fenced[1].trim():text);
}
const normalize=(value:string)=>value.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
export function matchCatalog(catalog:Catalog,task:string,limit=5) {
  const prompt=normalize(task.slice(0,3000));
  const tokens=new Set(prompt.split(' '));
  const scores=catalog.entries.map(entry=>{
    const phrase=normalize(entry.name), nameTerms=phrase.split(' ').filter(t=>t.length>2);
    const exact=phrase.length>3 && (' '+prompt+' ').includes(' '+phrase+' ');
    const hits=entry.keywords.filter(k=>tokens.has(k));
    const nameHits=nameTerms.filter(k=>tokens.has(k));
    const score=(exact?30:0)+nameHits.length*6+hits.length;
    return {entry,score,reason:exact?'Exact skill name':nameHits.length?'Matches '+nameHits.join(', '):'Matches '+hits.slice(0,4).join(', ')};
  });
  return scores.filter(x=>x.score>0).sort((a,b)=>b.score-a.score||a.entry.name.localeCompare(b.entry.name)).slice(0,Math.min(10,Math.max(0,limit)));
}
/** Only explicit fixed operations; not instructions or executable source. */
export const LOCAL_OPS = {
  'text-audit': {label:'Count words and characters',description:'Measure copy length and lines locally.'},
  'json-format':{label:'Validate and format JSON',description:'Parse JSON and produce formatted text (no JavaScript execution).'},
  'shot-list':{label:'Create a shot-list table',description:'Turn each nonempty line into one numbered shot.'}
} as const;
export type LocalOp=keyof typeof LOCAL_OPS;
export function runLocalOperation(op:LocalOp,source:string):string {
  if (new TextEncoder().encode(source).length > 24_000) throw Error('Input exceeds 24 KB.');
  if(op==='text-audit')return JSON.stringify({words:source.trim()?source.trim().split(/\s+/u).length:0,characters:Array.from(source).length,lines:source?source.split(/\r?\n/).length:0,utf8Bytes:new TextEncoder().encode(source).length},null,2);
  if(op==='json-format'){ const output=JSON.stringify(JSON.parse(source),null,2); if(output.length>48_000)throw Error('Formatted output exceeds limit.');return output; }
  if(op==='shot-list'){
    const lines=source.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
    if(lines.length>100)throw Error('Use up to 100 shots.');
    return lines.map((l,i)=>String(i+1).padStart(2,'0')+' | '+l).join('\n');
  }
  throw Error('Unsupported operation.');
}
export function localOpsForSkill(name:string):LocalOp[]{
  if(['macro-video-brief','video-shotcraft','make-the-film'].includes(name))return ['shot-list'];
  if(['content-principles','ig-caption','macro-project-proposal','macro-client-outreach','remotion-captions'].includes(name))return ['text-audit'];
  if(['macro-webapp-testing','macro-web-build','pstack','gstack'].includes(name))return ['json-format'];
  return [];
}
