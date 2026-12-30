import {normalizeSkill,parseSkill,skillSlug,validSlug,type Skill} from '../skills/format';
export const MAX_ARCHIVE=2_000_000,MAX_PACKAGE=150_000,MAX_PACKAGES=10;
export type Protocol='auto'|'modern'|'legacy';
export type RemoteServer={id:string;url:string;protocol:Protocol;auth:'none'|'bearer'|'oauth'};
export type ExternalPlugin={id:string;name:string;description:string;version:string;skills:Skill[];servers:RemoteServer[];warnings:string[]};
export const object=(v:unknown):Record<string,unknown>=>{if(!v||typeof v!=='object'||Array.isArray(v))throw Error('Expected a JSON object.');return v as Record<string,unknown>};
export const text=(v:unknown,max:number,fallback='')=>{if(v===undefined||v===null)return fallback;if(typeof v!=='string'||v.length>max||/[\x00-\x1f\x7f]/.test(v))throw Error('Invalid plugin metadata.');return v.trim()};
const keyPattern=/(?:github_pat_|sk-or-v1-|sk-proj-|tvly-|AIza|AQ\.|Bearer\s)[A-Za-z0-9_.~+/=-]{12,}/i;
export function remoteUrl(value:unknown):string{
 if(typeof value!=='string'||!/^https:\/\//i.test(value)||value.length>1200||/[\\\x00-\x20\x7f]/.test(value))throw Error('Enter a public HTTPS MCP endpoint.');
 let u:URL;try{u=new URL(value)}catch{throw Error('Enter a public HTTPS MCP endpoint.')}
 const host=u.hostname.toLowerCase();
 if(u.protocol!=='https:'||u.username||u.password||u.port||u.search||u.hash||!host.includes('.')||host.endsWith('.')||host.includes(':')||/^\d+(?:\.\d+){3}$/.test(host)||/(^|\.)(localhost|local|internal|test|invalid|example|home|lan|onion|arpa)$/.test(host)||/%(?:00|0a|0d|2f|5c|25)/i.test(u.pathname)||keyPattern.test(u.pathname))throw Error('Use a public HTTPS hostname, without credentials, IPs, query, fragment or custom port.');
 if(!/^[a-z0-9.-]+$/.test(host)||host.split('.').some(x=>!x||x.length>63||x.startsWith('-')||x.endsWith('-')))throw Error('Invalid MCP hostname.');
 return u.href;
}
function normalizeServer(raw:unknown):RemoteServer{const s=object(raw),id=text(s.id,64);if(!validSlug(id))throw Error('Invalid server name.');if(!['auto','modern','legacy'].includes(String(s.protocol))||!['none','bearer','oauth'].includes(String(s.auth)))throw Error('Invalid server transport or authentication.');return {id,url:remoteUrl(s.url),protocol:s.protocol as Protocol,auth:s.auth as RemoteServer['auth']}}
export function validatePackage(raw:unknown):ExternalPlugin{
 const o=object(raw);if(Object.keys(o).some(k=>!['id','name','description','version','skills','servers','warnings'].includes(k)))throw Error('Unsupported package fields.');
 const name=text(o.name,100),id=text(o.id,64),description=text(o.description,4000),version=text(o.version,64,'local')||'local';
 if(!name||!validSlug(id)||id!==skillSlug(name))throw Error('Invalid plugin name.');
 if(!Array.isArray(o.skills)||!Array.isArray(o.servers)||o.skills.length>12||o.servers.length>5||!o.skills.length&&!o.servers.length)throw Error('Include 1–12 skills or 1–5 remote MCP servers.');
 const skills=o.skills.map(normalizeSkill),servers=o.servers.map(normalizeServer);
 if(new Set(skills.map(s=>s.slug)).size!==skills.length||new Set(servers.map(s=>s.id)).size!==servers.length)throw Error('Duplicate plugin skill or server names.');
 const warnings=Array.isArray(o.warnings)?o.warnings.slice(0,12).map(w=>text(w,500)):[];
 const result={id,name,description,version,skills,servers,warnings};
 const encoded=JSON.stringify(result);if(new TextEncoder().encode(encoded).length>MAX_PACKAGE)throw Error('Plugin instructions exceed 150 KB. Split the package.');
 if(keyPattern.test(encoded))throw Error('Remove credential-like text from the plugin before installing.');
 return result;
}
function remoteEntries(v:unknown,warnings:string[]):RemoteServer[]{
 const config=object(v),root=config.mcpServers===undefined?config:object(config.mcpServers);
 return Object.entries(root).flatMap(([name,value])=>{
 const x=object(value),id=skillSlug(name);if(!validSlug(id))throw Error('Invalid MCP server name.');
 if(x.command||x.args||x.env||x.type==='stdio'||x.type==='sse'||typeof x.url!=='string'){warnings.push('Skipped '+id+': local commands, environment variables and legacy SSE transports are not supported.');return []}
 if(x.headers||x.bearerToken||x.token||x.apiKey){warnings.push('Skipped '+id+': remove credentials or custom headers from the package; enter a token separately at use time.');return []}
 const ext=x.extensions&&typeof x.extensions==='object'&&!Array.isArray(x.extensions)?(x.extensions as Record<string,unknown>)['com.openai']:undefined;const auth=ext&&typeof ext==='object'&&!Array.isArray(ext)?(ext as Record<string,unknown>).auth:undefined;
 const kind=auth&&typeof auth==='object'&&!Array.isArray(auth)?(auth as Record<string,unknown>).type:x.auth&&typeof x.auth==='object'&&!Array.isArray(x.auth)?(x.auth as Record<string,unknown>).type:x.bearer_token_env_var?'bearer':x.auth;
 return [normalizeServer({id,url:x.url,protocol:x.protocol??'auto',auth:kind==='oauth'?'oauth':kind==='bearer'?'bearer':'none'})]
 })
}
export function parsePackageJson(raw:string,fileName='plugin.json'):ExternalPlugin{
 if(new TextEncoder().encode(raw).length>MAX_PACKAGE)throw Error('JSON plugin files must be 150 KB or smaller.');
 const o=object(JSON.parse(raw.replace(/^\uFEFF/,''))),warnings:string[]=[];
 const fallback=fileName.replace(/\.json$/i,'').replace(/^\./,'').replace(/[_-]/g,' ')||'Remote MCP';
 const name=text(o.name,100,o.mcpServers?'Remote MCP':fallback)||fallback;
 if(typeof o.skills==='string'||typeof o.mcpServers==='string')throw Error('This manifest references package files. Upload the complete plugin ZIP instead.');
 const skills=Array.isArray(o.skills)?o.skills.map(s=>{const a=object(s);return normalizeSkill({...a,format:a.format==='md'?'md':'json'})}):[];
 const servers=o.mcpServers?remoteEntries(o.mcpServers,warnings):o.url?remoteEntries({[skillSlug(name)]:o},warnings):[];
 if(o.hooks||o.commands||o.agents||o.app||o.apps)warnings.push('Executable hooks, agents, commands and app UI are not installed.');
 return validatePackage({id:skillSlug(name),name,version:text(o.version,64,'local'),description:text(o.description,4000),skills,servers,warnings});
}
export function parsePackageFiles(files:Map<string,string>):ExternalPlugin{
 const manifests=['plugin.json','.codex-plugin/plugin.json','.claude-plugin/plugin.json'];const direct=manifests.find(p=>files.has(p));
 let prefix='';if(!direct){const roots=[...files.keys()].filter(path=>manifests.some(m=>path.endsWith('/'+m)&&path.slice(0,-m.length-1).split('/').length===1));if(!roots.length)throw Error('ZIP must contain plugin.json or a Codex/Claude compatibility manifest at the root.');const found=roots[0];prefix=found.slice(0,found.indexOf('/')+1);if([...files.keys()].some(p=>!p.startsWith(prefix)))throw Error('ZIP contains multiple package roots.');}
 const manifest=manifests.find(p=>files.has(prefix+p));if(!manifest)throw Error('Plugin manifest missing.');
 const o=object(JSON.parse(files.get(prefix+manifest)!));const name=text(o.name,100);const warnings:string[]=[];
 const skillPaths=typeof o.skills==='string'?[o.skills]:Array.isArray(o.skills)?o.skills.filter(x=>typeof x==='string'):['skills/'];
 function safePath(path:string){const p=path.replace(/^\.\//,'');if(!p||p.startsWith('/')||p.split('/').includes('..')||p.includes('\\'))throw Error('Plugin manifest contains an unsafe path.');return p}
 const wanted=skillPaths.map(p=>safePath(p as string).replace(/\/$/,'')+'/');
 const skills=[...files].filter(([p])=>p.startsWith(prefix)&&wanted.some(w=>p.startsWith(prefix+w))&&p.endsWith('/SKILL.md')).map(([p,s])=>parseSkill(s,p));
 let servers:RemoteServer[]=[];
 const mcpPath=typeof o.mcpServers==='string'?safePath(o.mcpServers):manifest==='plugin.json'?'mcp.json':'.mcp.json';
 if(o.mcpServers&&typeof o.mcpServers==='object'&&!Array.isArray(o.mcpServers))servers=remoteEntries(o.mcpServers,warnings);
 else if(files.has(prefix+mcpPath))servers=remoteEntries(JSON.parse(files.get(prefix+mcpPath)!),warnings);
 else if(typeof o.mcpServers==='string')throw Error('The declared MCP configuration is missing from the ZIP.');
 if(o.hooks||o.commands||o.agents||o.apps||[...files.keys()].some(k=>/\/(?:hooks|agents|commands|scripts)\//.test('/'+k)))warnings.push('Hooks, scripts, commands, custom agents, UI and supporting assets are not installed. Only SKILL.md text and HTTPS MCP endpoints are used.');
 return validatePackage({id:skillSlug(name),name,description:text(o.description,4000),version:text(o.version,64,'local'),skills,servers,warnings});
}
