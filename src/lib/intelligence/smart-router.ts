import type {FreeCatalogModel} from './catalog';
import type {TaskKind,RotationState,ModelExit} from './protocol';
import type {ModelHealthTracker} from './model-health';

export const TASK_KINDS=['coding','reasoning','writing','general','conversation','media'] as const;
/** Classify the requested deliverable first; attached skill names are secondary
 * context only for vague requests, never override a clear user goal. */
export function classifyTask(prompt:string,skillTitles:readonly string[]=[]):TaskKind{
 const p=prompt.toLowerCase().slice(0,30_000).replace(/[-_]/g,' ').replace(/\s+/g,' ').trim();
 const classify=(t:string):TaskKind=>{
  if(t.length<=80&&/^(?:hi|hello|hey|good morning|good afternoon|good evening|how are you|what'?s up|thanks|thank you|ok(?:ay)?|yes|no)[!.?, ]*$/i.test(t))return 'conversation';
  // A script for a reel is written copy, not a programming task. Likewise a
  // proposal about a website is writing, whereas writing HTML is coding.
  const proseArtifact=/\b(?:caption|email|article|blog(?: post)?|story|storyboard|copywriting|essay|poem|proposal|press release|bio|product description|video script|voiceover script|narration|short course|handbook|marketing copy|ad copy)\b/;
  if(proseArtifact.test(t)&&/\b(?:write|draft|create|make|give me|compose|rewrite|prepare|translate|summari[sz]e|edit|generate|develop)\b/.test(t))return 'writing';
  const programming=/\b(?:html|css|scss|tailwind|javascript|typescript|react|next\s?js|vue|svelte|python|sql|node\s?js|api|backend|frontend|repository|repo|codebase|debug|bug|deploy|programming|software engineering|coding|source code|unit test|database|function|webhook|git(?:hub)?|json import|web development)\b/;
  const digitalProduct=/\b(?:landing page|web page|webpage|website|web app|mobile app|application|dashboard|user interface|ui|ux|responsive design|navigation|signup|sign up|login|website template|wireframe)\b/;
  const action=/\b(?:build|create|make|design|redesign|fix|debug|implement|develop|add|improve|optimi[sz]e|refactor|change|update|style|write|code|deliver|edit|help|show)\b/;
  if(programming.test(t)||(digitalProduct.test(t)&&(action.test(t)||t.length<=80))||/\b(?:write|generate|provide)\b.{0,50}\bcode\b/.test(t))return 'coding';
  if(/^(?:image|picture|video|logo|poster|animation|reel)$/.test(t)||/\b(?:generate|create|make|draw|render|animate|edit|design|produce|analyse|analyze|enhance|reconstruct)\b.{0,100}\b(?:image|picture|photo|photograph|illustration|poster|logo|video|reel|clip|animation|motion graphics|anime|animei|thumbnail)\b/.test(t))return 'media';
  if(/\b(?:reason|reasoning|logic|logical|proof|prove|calculate|math|mathematics|equation|solve|derive|compare|analyse|analyze|strategy|evaluate|statistics|algebra|geometry|calculus|trigonometry|probability|think through|trade off)\b/.test(t))return 'reasoning';
  if(/\b(?:write|writing|rewrite|caption|email|article|blog|story|script|copywriting|essay|summari[sz]e|marketing|poem|proposal|translate|draft|compose|proofread)\b/.test(t))return 'writing';
  return 'general';
 };
 const direct=classify(p);
 if(direct!=='general'||!skillTitles.length)return direct;
 // No attached instruction body is inspected for routing. Titles help with
 // terse phrases such as "Use the skill to do it" or a slash invocation.
 if(p.length<=240&&/\b(?:skill|use|apply|do it|create it|proceed|continue|make it)\b/.test(p)){
  const names=skillTitles.slice(0,4).join(' ').toLowerCase().replace(/[-_]/g,' ').slice(0,600);
  const named=classify('use '+names);
  if(named!=='general'&&named!=='conversation')return named;
  if(/\b(?:remotion|animation|motion graphics|video|audio|voiceover|lip sync|image|illustration|anime|sculta|blender)\b/.test(names))return 'media';
  if(/\b(?:content|marketing|copywriting|writing)\b/.test(names))return 'writing';
  if(/\b(?:research|reasoning|math|analysis|statistics)\b/.test(names))return 'reasoning';
 }
 return direct;
}

export type SmartChoice={model:FreeCatalogModel;maxOutput:number;reasoning:boolean;contextEstimate:number};
export function chooseSmartModel(models:FreeCatalogModel[],task:TaskKind,inputChars:number,rotation?:RotationState,health?:ModelHealthTracker):SmartChoice|undefined{
 if(!Number.isSafeInteger(inputChars)||inputChars<0)return;
 const blocked=new Set(rotation?.blocked??[]);
 const used=new Set(rotation?.used??[]);
 const candidates=models.flatMap(model=>{
  if(blocked.has(model.id)||health&&!health.available(model.id))return [];
  const room=model.contextLength-inputChars-1024;
  if(room<1024)return [];
  const reasoning=(task==='reasoning'||task==='coding')&&model.reasoning;
  const outputTarget=task==='conversation'?2048:reasoning?8192:4096;
  const maxOutput=Math.min(room,model.maxCompletionTokens??outputTarget,outputTarget);
  if(maxOutput<1024)return [];
  const f=model.fit;
  const direct=f?.directDefault??(!model.reasoningCapability?.mandatory&&!model.reasoningCapability?.defaultEnabled);
  // Qualitative fit from advertised task/capability metadata, not a measured
  // quality or latency ranking. Capacity is a hard eligibility requirement,
  // then a tiebreak only for genuinely extensive technical tasks.
  let score=0;
  if(task==='coding')score=(model.coding?6:0)+(f?.codingAgent?5:0)+(f?.softwareEngineering?4:0)+(model.reasoning?1:0);
  else if(task==='reasoning')score=(model.reasoning?5:0)+(f?.deepReasoning?8:0)-(f?.codingAgent?2:0);
  else if(task==='media')score=(f?.multimodal||model.vision?6:0)+(f?.perception?5:0)+(f?.instructionTuned?2:0)-(f?.codingAgent?4:0);
  else if(task==='writing')score=(model.writing?10:0)+(f?.instructionTuned?6:0)+(direct?3:0)-(f?.codingAgent?4:0)-(f?.agentSpecialist?2:0);
  else score=(f?.instructionTuned?7:0)+(direct?5:0)+(task==='conversation'&&f?.highThroughput?1:0)-(f?.codingAgent?5:0)-(f?.agentSpecialist?3:0)-(f?.deepReasoning?2:0);
  return [{model,maxOutput,reasoning,contextEstimate:inputChars,score:score-(health?.penalty(model.id)??0)-(maxOutput<Math.min(4096,outputTarget)?(task==='coding'||task==='reasoning'?8:3):0)}];
 }).sort((a,b)=>b.score-a.score||b.maxOutput-a.maxOutput||
   ((task==='coding'||task==='reasoning')&&inputChars>64000?b.model.contextLength-a.model.contextLength:0)||
   a.model.id.localeCompare(b.model.id));
 // Cycle over available distinct models when a length-limited part has made
 // progress; never reinstate models which actually reported a model-side limit.
 return candidates.find(c=>!used.has(c.model.id)&&c.model.id!==rotation?.previous)
  ??candidates.find(c=>c.model.id!==rotation?.previous)
  ??candidates[0];
}


const object = (value:unknown):Record<string,unknown>|undefined =>
 value!==null&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:undefined;
const named = (value:unknown):value is string => typeof value==='string'&&value.trim().length>0;

/** Honor both Retry-After and OpenRouter's documented provider cooldown metadata. */
export function modelRetryDelay(headers?:Headers,now=Date.now(),payload?:unknown):number|undefined{
 if(headers?.get('x-should-retry')?.trim().toLowerCase()==='false')return undefined;
 const raw=headers?.get('retry-after');
 let ms=0;
 if(raw!=null){
  const value=raw.trim();
  ms=/^\d+(?:\.\d+)?$/.test(value)?Number(value)*1000:Date.parse(value)-now;
  if(!Number.isFinite(ms))return undefined;
 }
 const seconds=object(object(object(payload)?.error)?.metadata)?.retry_after_seconds;
 if(seconds!=null){
  if(typeof seconds!=='number'||!Number.isFinite(seconds)||seconds<0)return undefined;
  ms=Math.max(ms,seconds*1000);
 }
 if(ms>60_000)return undefined;
 return Math.max(0,Math.ceil(ms));
}

/** Treat account/BYOK/unknown scopes as terminal, even on apparently temporary errors. */
function blockedScope(payload:unknown,headers?:Headers):boolean{
 const packet=object(payload), meta=object(object(packet?.error)?.metadata);
 return object(packet?.openrouter_metadata)?.is_byok===true || meta?.is_byok===true || meta?.scope!=null ||
  (meta?.limit_source!=null&&meta.limit_source!=='upstream_provider_shared_pool') ||
  ['x-ratelimit-limit','x-ratelimit-limit-tokens','x-ratelimit-limit-requests','x-ratelimit-reset','x-ratelimit-reset-tokens','x-ratelimit-reset-requests','x-ratelimit-remaining','x-ratelimit-remaining-tokens','x-ratelimit-remaining-requests'].some(h=>headers?.has(h));
}

/** Recognize OpenRouter's documented typed and legacy provider error envelopes.
 * Do not infer account scope from arbitrary raw error text. */
export function modelExitReason(status:number,payload:unknown,headers?:Headers,acceptedModel?:string):ModelExit['reason']|undefined{
 if(modelRetryDelay(headers,Date.now(),payload)===undefined||blockedScope(payload,headers))return;
 const packet=object(payload),error=object(packet?.error),meta=object(error?.metadata);
 if(!error)return;
 if(error.code!=null&&Number(error.code)!==status)return;
 const choice=Array.isArray(packet?.choices)?object(packet.choices[0]):undefined;
 // An accepted, matching Chat Completions error chunk may omit provider_code.
 const accepted=!!acceptedModel&&packet?.model===acceptedModel&&named(packet.provider)&&
  packet.object==='chat.completion.chunk'&&choice?.finish_reason==='error';
 if(meta?.limit_source==='upstream_provider_shared_pool'){
  if(status===429&&named(meta.provider_name)&&(!meta.error_type||meta.error_type==='rate_limit_exceeded'))return 'provider-capacity';
  return;
 }
 if(status===429&&meta?.error_type==='rate_limit_exceeded'&&(named(meta.provider_code)||accepted))return 'provider-capacity';
 // Official legacy SSE rate-limit envelope omits metadata entirely. Only the
 // accepted matching provider generation (not a generic HTTP 429) qualifies.
 if(status===429&&accepted&&error.metadata==null&&error.message==='Rate limit exceeded')return 'provider-capacity';
 if(status===503&&meta?.error_type==='provider_overloaded')return 'provider-capacity';
 if(status===502&&meta?.error_type==='provider_unavailable')return 'provider-unavailable';
 if(status===502&&accepted&&!meta?.error_type&&!meta?.limit_source&&error.message==='Provider disconnected unexpectedly')return 'provider-unavailable';
 if(status===400&&meta?.error_type==='context_length_exceeded')return 'context-window';
 if(status===400&&meta?.error_type==='max_tokens_exceeded')return 'output-limit';
 return;
}

/** Generic 503 is distinct from an account quota. Allow at most one alternate
 * model, after bounded retries, only when the provider supplied no policy,
 * account, BYOK or other ambiguous failure information. */
export function generic503(status:number,payload:unknown,headers?:Headers):boolean{
 if(status!==503||blockedScope(payload,headers)||modelRetryDelay(headers,Date.now(),payload)===undefined)return false;
 if(payload===undefined)return true;
 const packet=object(payload),error=object(packet?.error),meta=object(error?.metadata);
 if(!error||error.code!=null&&Number(error.code)!==503||meta&&Object.keys(meta).length)return false;
 return error.message==null||typeof error.message==='string'&&/^(?:Service unavailable|Unavailable|Provider unavailable|Temporarily unavailable|Provider temporarily unavailable)[.!]?$/i.test(error.message.trim());
}
