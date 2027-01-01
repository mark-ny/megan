import type {WorkspaceView} from '../workspace-navigation';
export type Plugin = {id:string;name:string;category:'Research'|'Developer'|'Productivity'|'Creative';description:string;permission:string;target?:WorkspaceView;local?:'calculator'|'json';setup?:'tavily'|'connectors'|'media'};
export const PLUGINS = [
 {id:'calculator',name:'Calculator',category:'Productivity',description:'Evaluate bounded arithmetic locally or let a compatible chat model request it.',permission:'Local processing only; standard floating-point arithmetic. Signed-in chat can execute this installed tool automatically.',local:'calculator'},
 {id:'json-toolkit',name:'JSON Toolkit',category:'Developer',description:'Validate, format and compact JSON locally, or let a compatible chat model request it.',permission:'Local processing only. Signed-in chat can execute this installed tool automatically.',local:'json'},
 {id:'web-research',name:'Web Research',category:'Research',description:'Multi-step public search, source links and evidence synthesis.',permission:'Tavily free-plan connection; public queries only.',target:'deep-research',setup:'tavily'},
 {id:'developer-docs',name:'Developer Docs MCP',category:'Developer',description:'Search or fetch official OpenAI developer documentation.',permission:'Chat may propose a read; exact query approval required before contacting the fixed official MCP server.',target:'connectors'},
 {id:'github',name:'GitHub',category:'Developer',description:'Read authorized repository metadata and attach reviewed findings.',permission:'Requires your scoped fine-grained token; read-only.',target:'connectors',setup:'connectors'},
 {id:'google-workspace',name:'Google Workspace',category:'Productivity',description:'Read connected Drive metadata, Gmail and Calendar results.',permission:'Google OAuth setup and individual read consent required.',target:'connectors',setup:'connectors'},
 {id:'data-analysis',name:'Data Analysis',category:'Productivity',description:'Inspect local CSV/TSV data, summaries and export tools.',permission:'Local dataset handling; model transfers require approval.',target:'intelligence'},
 {id:'code-lab',name:'Code Lab',category:'Developer',description:'Version HTML artifacts and use the isolated JavaScript or Python runner.',permission:'Explicit source approval; server sandbox free quotas apply.',target:'execution'},
 {id:'image-studio',name:'Image Studio',category:'Creative',description:'Generate images with configured providers and review each generation.',permission:'Free Cloudflare allowance requires confirmation; paid calls separately approved.',target:'image',setup:'media'},
 {id:'video-studio',name:'Video Studio',category:'Creative',description:'Generate clips or plan and render reference-led edits via a configured worker.',permission:'Paid generation requires a separate exact-price approval. Editing uses a configured private worker and separately consented free model.',target:'video',setup:'media'},
 {id:'workflow-studio',name:'Workflow Studio',category:'Productivity',description:'Plan and review specialist workflows and scheduled draft tasks.',permission:'Account consent, free-model quotas and approval gates remain in force.',target:'agents'}
] as const satisfies readonly Plugin[];
export type PluginId=typeof PLUGINS[number]['id'];
export function isPluginId(value:unknown):value is PluginId{return typeof value==='string'&&PLUGINS.some(p=>p.id===value)}
export function installedIds(value:unknown):PluginId[]{if(!Array.isArray(value)||value.length>PLUGINS.length||value.some(v=>!isPluginId(v))||new Set(value).size!==value.length)throw Error('Invalid plugin selection.');return value as PluginId[]}
export function pluginFor(id:PluginId):Plugin{return PLUGINS.find(p=>p.id===id)!}
