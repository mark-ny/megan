import type {FreeCatalogModel} from './catalog';
import type {TaskKind,RotationState,ModelExit} from './protocol';

export const TASK_KINDS=['coding','reasoning','writing','general'] as const;
/** Lightweight classification of the actual user's task, not an external model call. */
export function classifyTask(prompt:string):TaskKind{
 const p=prompt.toLowerCase().slice(0,30_000);
 if(/\b(code|coding|debug|bug|typescript|javascript|python|css|html|sql|api|schema|repository|repo|deploy|implement|frontend|backend|software|programming)\b|\b(build|create|fix)\b.{0,50}\b(website|app|dashboard|function|script)\b/.test(p))return 'coding';
 if(/\b(reason|reasoning|logic|proof|prove|calculate|math|equation|solve|derive|compare|analyse|analyze|strategy|evaluate|statistics)\b/.test(p))return 'reasoning';
 if(/\b(write|writing|rewrite|caption|email|article|blog|story|script|copywriting|essay|summarize|summarise|marketing|poem|proposal|translate)\b/.test(p))return 'writing';
 return 'general';
}

export type SmartChoice={model:FreeCatalogModel;maxOutput:number;reasoning:boolean;contextEstimate:number};
export function chooseSmartModel(models:FreeCatalogModel[],task:TaskKind,inputChars:number,rotation?:RotationState):SmartChoice|undefined{
 if(!Number.isSafeInteger(inputChars)||inputChars<0)return;
 const blocked=new Set(rotation?.blocked??[]);
 const used=new Set(rotation?.used??[]);
 const candidates=models.flatMap(model=>{
  if(blocked.has(model.id))return [];
  const room=model.contextLength-inputChars-1024;
  if(room<1024)return [];
  const reasoning=(task==='reasoning'||task==='coding')&&model.reasoning;
  const maxOutput=Math.min(room,model.maxCompletionTokens??(reasoning?8192:4096),reasoning?8192:4096);
  if(maxOutput<1024)return [];
  const score=task==='coding'?(model.coding?4:0)+(model.reasoning?2:0):task==='reasoning'?(model.reasoning?4:0):task==='writing'?(model.writing?4:0)+(model.reasoning?0:1):0;
  return [{model,maxOutput,reasoning,contextEstimate:inputChars,score:score-(maxOutput<4096?3:0)}];
 }).sort((a,b)=>b.score-a.score||b.maxOutput-a.maxOutput||b.model.contextLength-a.model.contextLength||a.model.id.localeCompare(b.model.id));
 // Cycle over available distinct models when a length-limited part has made
 // progress; never reinstate models which actually reported a model-side limit.
 return candidates.find(c=>!used.has(c.model.id)&&c.model.id!==rotation?.previous)
  ??candidates.find(c=>c.model.id!==rotation?.previous)
  ??candidates[0];
}

/** Respect explicit upstream backoff without sleeping beyond a small bounded handoff delay. */
export function modelRetryDelay(headers?:Headers,now=Date.now()):number|undefined{
 if(headers?.get('x-should-retry')?.trim().toLowerCase()==='false')return undefined;
 const raw=headers?.get('retry-after');
 if(raw==null)return 0;
 const value=raw.trim();
 const ms=/^\d+(?:\.\d+)?$/.test(value)?Number(value)*1000:Date.parse(value)-now;
 if(!Number.isFinite(ms)||ms>5000)return undefined;
 return Math.max(0,Math.ceil(ms));
}

/**
 * Only allowlisted, documented upstream typed errors can rotate. Ambiguous
 * account-wide 429, credit/payment, policy and unknown errors stop.
 * Provider metadata is consumed locally and never returned to the browser.
 */
export function modelExitReason(status:number,payload:unknown,headers?:Headers):ModelExit['reason']|undefined{
 if(modelRetryDelay(headers)===undefined||!payload||typeof payload!=='object')return;
 const e=(payload as {error?:unknown}).error;
 if(!e||typeof e!=='object')return;
 const m=(e as {metadata?:unknown}).metadata;
 if(!m||typeof m!=='object')return;
 const meta=m as Record<string,unknown>;
 if((payload as {openrouter_metadata?:{is_byok?:boolean}}).openrouter_metadata?.is_byok===true)return;
 if(meta.limit_source!=null||meta.is_byok===true||meta.scope!=null||headers?.has('x-ratelimit-limit')||headers?.has('x-ratelimit-limit-tokens')||headers?.has('x-ratelimit-limit-requests'))return;
 if(status===429&&meta.error_type==='rate_limit_exceeded'&&typeof meta.provider_code==='string'&&meta.provider_code.trim())return 'provider-capacity';
 if(status===503&&meta.error_type==='provider_overloaded')return 'provider-capacity';
 if(status===502&&meta.error_type==='provider_unavailable')return 'provider-unavailable';
 if(status===400&&meta.error_type==='context_length_exceeded')return 'context-window';
 if(status===400&&meta.error_type==='max_tokens_exceeded')return 'output-limit';
 return;
}
