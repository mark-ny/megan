/**
 * Bounded per-process public model health. Never stores prompts, keys, account
 * identifiers or model outputs. Account/BYOK/unknown quota failures are not
 * observations of shared provider capacity and must not enter this cache.
 * Cold starts reset this advisory data; price and capability checks remain live.
 */
export type ModelHealth = { firstTokenMs?:number; samples:number; failures:number; cooldownUntil:number; updatedAt:number };
export class ModelHealthTracker {
 private records=new Map<string,ModelHealth>();
 constructor(private readonly now:()=>number=Date.now,private readonly limit=128){}
 private prune(){
  const cutoff=this.now()-15*60_000;
  for(const [id,s] of this.records)if(s.updatedAt<cutoff)this.records.delete(id);
  while(this.records.size>this.limit){const id=this.records.keys().next().value;if(id===undefined)break;this.records.delete(id);}
 }
 private set(id:string,state:ModelHealth){this.records.delete(id);this.records.set(id,state);this.prune();}
 snapshot(id:string):ModelHealth|undefined{this.prune();const v=this.records.get(id);return v?{...v}:undefined;}
 success(id:string,firstTokenMs:number){
  if(!Number.isFinite(firstTokenMs)||firstTokenMs<0)return;
  const old=this.snapshot(id),sample=Math.min(120_000,firstTokenMs);
  this.set(id,{samples:(old?.samples??0)+1,firstTokenMs:old?.firstTokenMs===undefined?sample:old.firstTokenMs*.7+sample*.3,failures:0,cooldownUntil:0,updatedAt:this.now()});
 }
 sharedFailure(id:string,retryAfterMs=0){
  const old=this.snapshot(id),failures=Math.min(6,(old?.failures??0)+1),now=this.now();
  const delay=Math.min(120_000,Math.max(retryAfterMs,4000*2**(failures-1)));
  this.set(id,{samples:old?.samples??0,firstTokenMs:old?.firstTokenMs,failures,cooldownUntil:Math.max(old?.cooldownUntil??0,now+delay),updatedAt:now});
 }
 available(id:string){return (this.snapshot(id)?.cooldownUntil??0)<=this.now();}
 /** Modest reliability and latency tiebreak, never a substitute for capability. */
 penalty(id:string){const s=this.snapshot(id);return s?Math.min(2,s.failures*.45)+(s.samples>=2?Math.min(2,(s.firstTokenMs??0)/8000):0):0;}
}
export const sharedModelHealth=new ModelHealthTracker();
