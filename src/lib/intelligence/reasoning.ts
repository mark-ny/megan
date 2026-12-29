/**
 * Reasoning depth is a provider capability, not a model-quality ranking.
 * OpenRouter: https://openrouter.ai/docs/guides/best-practices/reasoning-tokens
 * Google GenerateContent: https://ai.google.dev/gemini-api/docs/generate-content/thinking
 */
export const REASONING_MODES = ['fast','balanced','deep'] as const;
export type ReasoningMode = typeof REASONING_MODES[number];
export type RouterEffort = 'minimal'|'low'|'medium'|'high'|'xhigh'|'max';
const ALL_EFFORTS: readonly RouterEffort[] = ['minimal','low','medium','high','xhigh','max'];

export type ReasoningCapability = {
  /** null means the provider declares that all effort values are accepted. */
  efforts?: RouterEffort[] | null;
  tokenBudget: boolean;
  defaultEnabled: boolean;
  mandatory: boolean;
};
export type ReasoningControl =
  | { kind:'effort'; value:RouterEffort; maxOutput:number; label:string }
  | { kind:'budget'; value:number; maxOutput:number; label:string }
  | { kind:'default'; maxOutput:number; label:string }
  | { kind:'google-level'; value:'low'|'medium'|'high'|'xhigh'; maxOutput:number; label:string }
  | { kind:'google-budget'; value:number; maxOutput:number; label:string };

const OUTPUT_LIMIT:Record<ReasoningMode,number> = {fast:4096,balanced:8192,deep:16384};
const THINK_BUDGET:Record<ReasoningMode,number> = {fast:512,balanced:2048,deep:6144};

export function parseReasoningCapability(value: unknown, parameters: unknown[]): ReasoningCapability | undefined {
  const raw=value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:undefined;
  if (!raw && !parameters.includes('reasoning') && !parameters.includes('reasoning_effort')) return undefined;
  const capability:ReasoningCapability={tokenBudget:raw?.supports_max_tokens===true,defaultEnabled:raw?.default_enabled===true,mandatory:raw?.mandatory===true};
  if(raw?.supported_efforts===null)capability.efforts=null;
  else if(Array.isArray(raw?.supported_efforts))capability.efforts=ALL_EFFORTS.filter(e=>(raw.supported_efforts as unknown[]).includes(e));
  return capability;
}

/** Return only a supported, meaningful mode. Do not silently substitute a deeper/cheaper mode. */
export function routerReasoningControl(capability: ReasoningCapability|undefined, mode:ReasoningMode, completionLimit?:number):ReasoningControl|undefined {
  if(!capability)return undefined;
  const maxOutput=Math.min(OUTPUT_LIMIT[mode],completionLimit??OUTPUT_LIMIT[mode]);
  if(!Number.isSafeInteger(maxOutput)||maxOutput<2048)return undefined;
  const efforts=capability.efforts===null?ALL_EFFORTS:capability.efforts??[];
  // High can be the middle rung on providers declaring both high and max.
  const picks:RouterEffort[]=mode==='fast'?['low','minimal']:mode==='balanced'?['medium',...(efforts.includes('max')||efforts.includes('xhigh')?['high' as const]:[])]:['max','xhigh','high'];
  const effort=picks.find(value=>efforts.includes(value));
  if(effort)return{kind:'effort',value:effort,maxOutput,label:effort+' effort'};
  if(capability.tokenBudget){
    const value=Math.min(THINK_BUDGET[mode],maxOutput-1536);
    if(value>=512)return{kind:'budget',value,maxOutput,label:value.toLocaleString('en-US')+' thinking-token budget'};
  }
  // With no declared depth control, only offer the provider's exact default.
  if(mode==='balanced'&&capability.efforts===undefined&&(capability.defaultEnabled||capability.mandatory))return{kind:'default',maxOutput,label:'provider default · depth not adjustable'};
  return undefined;
}

export function googleReasoningControl(modelId:string,mode:ReasoningMode):ReasoningControl|undefined{
  const levels:Record<ReasoningMode,'low'|'medium'|'high'|'xhigh'>={fast:'low',balanced:'medium',deep:'high'};
  // Gemini Helium supports the distinct extra-high level; preserve actual mapping.
  if(modelId==='gemini-helium'){const value=mode==='balanced'?'high':mode==='deep'?'xhigh':'low';return{kind:'google-level',value,maxOutput:OUTPUT_LIMIT[mode],label:value+' thinking level'};}
  if(['gemini-3.8-flash','gemini-3.6-flash','gemini-3.5-flash-lite'].includes(modelId)){
    const value=levels[mode];return{kind:'google-level',value,maxOutput:OUTPUT_LIMIT[mode],label:value+' thinking level'};
  }
  // 2.5 uses numeric thinkingBudget, never thinkingLevel.
  if(modelId==='gemini-2.5-flash-lite'){const value=THINK_BUDGET[mode];return{kind:'google-budget',value,maxOutput:OUTPUT_LIMIT[mode],label:value.toLocaleString('en-US')+' thinking-token budget'};}
  return undefined;
}

export function routerReasoningParameters(control:ReasoningControl):Record<string,unknown> {
  if(control.kind==='effort')return{effort:control.value,exclude:true};
  if(control.kind==='budget')return{max_tokens:control.value,exclude:true};
  return{enabled:true,exclude:true};
}
export function googleReasoningParameters(control:ReasoningControl):Record<string,unknown> {
  if(control.kind==='google-level')return{thinkingLevel:control.value,includeThoughts:false};
  if(control.kind==='google-budget')return{thinkingBudget:control.value,includeThoughts:false};
  throw new Error('Unsupported Google thinking control.');
}

/** Defensive filter for models that embed explicit <think> wrappers in ordinary content.
 * Structured reasoning/thought fields are separately excluded at the provider boundary.
 * A small carry handles wrappers split across streaming deltas.
 */
export class AnswerOnlyFilter {
  private pending='';
  private thought=false;
  private markers=['<think>','</think>','<thinking>','</thinking>'];
  push(text:string,finish=false):string {
    this.pending+=text;
    let output='';
    while(this.pending){
      const lower=this.pending.toLowerCase();
      let at=-1,marker='';
      for(const t of this.markers){const i=lower.indexOf(t);if(i>=0&&(at<0||i<at)){at=i;marker=t}}
      if(at>=0){
        if(!this.thought)output+=this.pending.slice(0,at);
        this.thought=!marker.startsWith('</');
        this.pending=this.pending.slice(at+marker.length);continue;
      }
      let carry=0;
      if(!finish)for(const t of this.markers)for(let n=1;n<t.length;n++)if(lower.endsWith(t.slice(0,n)))carry=Math.max(carry,n);
      if(!this.thought)output+=this.pending.slice(0,this.pending.length-carry);
      this.pending=this.pending.slice(this.pending.length-carry);
      break;
    }
    if(finish)this.pending='';
    return output;
  }
}
