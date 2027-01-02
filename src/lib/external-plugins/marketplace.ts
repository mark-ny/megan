import {validatePackage,type ExternalPlugin,type RemoteServer} from './format';

/** First-party documented endpoints, not a third-party executable marketplace.
 * Publishing this catalogue does not connect any service or grant permissions. */
export type MarketplaceEntry={plugin:ExternalPlugin;publisher:string;category:'Documentation'|'Repositories'|'Hosting';reference:string;access:string};
function entry(name:string,id:string,publisher:string,category:MarketplaceEntry['category'],description:string,serverId:string,url:string,auth:RemoteServer['auth'],reference:string,access:string):MarketplaceEntry{
 return {plugin:validatePackage({id,name,description,version:'catalog-2027-01-02',skills:[],servers:[{id:serverId,url,protocol:'auto',auth}],warnings:[]}),publisher,category,reference,access};
}
export const MARKETPLACE:readonly MarketplaceEntry[]=[
 entry('OpenAI documentation MCP','openai-documentation-mcp','OpenAI','Documentation','Search official OpenAI developer documentation and guides.','openai-docs','https://developers.openai.com/mcp','none','https://developers.openai.com/learn/docs-mcp','Public documentation; no token required.'),
 entry('Microsoft Learn MCP','microsoft-learn-mcp','Microsoft','Documentation','Find Microsoft Learn articles and code examples.','microsoft-learn','https://learn.microsoft.com/api/mcp','none','https://learn.microsoft.com/en-us/training/support/mcp-developer-reference','Public documentation; no token required.'),
 entry('DeepWiki MCP','deepwiki-mcp','Cognition','Repositories','Explore generated documentation for public GitHub repositories.','deepwiki','https://mcp.deepwiki.com/mcp','none','https://docs.devin.ai/work-with-devin/deepwiki-mcp','Public repositories only; no token required.'),
 entry('Cloudflare documentation MCP','cloudflare-documentation-mcp','Cloudflare','Documentation','Search Cloudflare developer documentation.','cloudflare-docs','https://docs.mcp.cloudflare.com/mcp','none','https://github.com/cloudflare/mcp-server-cloudflare/blob/main/server.json','Published documentation endpoint; no token listed.'),
 entry('GitHub MCP','github-mcp','GitHub','Repositories','Access GitHub repositories and collaboration tools within granted permissions.','github','https://api.githubcopilot.com/mcp/','bearer','https://github.com/github/github-mcp-server','Requires a scoped personal access token. Some tools write data. Prefer read-only permissions.'),
 entry('Render MCP','render-mcp','Render','Hosting','Inspect infrastructure, services and deployment health within granted permissions.','render','https://mcp.render.com/mcp','bearer','https://render.com/docs/mcp-server','Requires an account API key (bearer). Tools can modify resources or incur costs.'),
 entry('Vercel MCP','vercel-mcp','Vercel','Hosting','Inspect projects, deployments, logs and analytics within granted permissions.','vercel','https://mcp.vercel.com/','oauth','https://vercel.com/docs/agent-resources/vercel-mcp','Provider OAuth required; one-click sign-in depends on compatible Megan configuration.'),
 entry('Railway MCP','railway-mcp','Railway','Hosting','Inspect and manage Railway projects within granted permissions.','railway','https://mcp.railway.com/','oauth','https://docs.railway.com/ai/mcp-server','Provider OAuth required; one-click sign-in depends on compatible Megan configuration.')
];
export function filterMarketplace(query:string,category:string):MarketplaceEntry[]{
 const keyword=query.trim().slice(0,150).toLowerCase();
 return MARKETPLACE.filter(e=>(category==='All'||category===e.category)&&(!keyword||[e.plugin.name,e.plugin.description,e.publisher,e.access].some(x=>x.toLowerCase().includes(keyword))));
}

/** Accept an exact public GitHub blob/raw file pinned to one immutable Git commit.
 * Do not normalize userinfo, URL escapes, traversal, mutable branch names, or redirects.
 * Raw host is deliberately the only host fetched by the import-preview server. */
export type PackageSource={url:string;fileName:string;kind:'json'|'zip';commit:string};
export function packageSource(value:unknown):PackageSource{
 if(typeof value!=='string'||value.length>1200||/[\x00-\x20\x7f\\%?#@]/.test(value))throw Error('Use a public GitHub JSON or ZIP file URL pinned to a full 40-character commit SHA.');
 const match=value.match(/^https:\/\/(raw\.githubusercontent\.com|github\.com)\/([A-Za-z0-9-]{1,39})\/([A-Za-z0-9_.-]{1,100})\/(.+)$/);
 if(!match)throw Error('URL import supports public GitHub JSON and ZIP files. Use a full commit SHA, not a repository or branch URL.');
 const [,host,owner,repo,rest]=match;
 let tail=rest;
 if(host==='github.com'){if(!tail.startsWith('blob/'))throw Error('Select a file at a commit, not a repository page.');tail=tail.slice(5);}
 const [sha,...parts]=tail.split('/');
 if(!/^[a-fA-F0-9]{40}$/.test(sha)||repo==='.'||repo==='..'||parts.length<1||parts.length>16||parts.some(p=>!p||p==='.'||p==='..'||!/^[A-Za-z0-9_.-]{1,150}$/.test(p)))throw Error('Use a full commit SHA and a safe JSON or ZIP file path.');
 const fileName=parts.at(-1)!;const kind=/\.json$/i.test(fileName)?'json':/\.zip$/i.test(fileName)?'zip':null;
 if(!kind)throw Error('Select a JSON package or a ZIP containing its declarative manifest; scripts are not supported.');
 const commit=sha.toLowerCase();
 return {url:'https://raw.githubusercontent.com/'+owner+'/'+repo+'/'+commit+'/'+parts.join('/'),fileName,kind,commit};
}
