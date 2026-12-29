import {NextResponse} from 'next/server';
import {readPublicFreeCatalog} from '@/lib/intelligence/catalog';
import {DEFAULT_MODELS} from '@/lib/models';
import {REASONING_MODES,googleReasoningControl,routerReasoningControl} from '@/lib/intelligence/reasoning';

export const dynamic='force-dynamic';

export async function GET(req:Request){
  const google=DEFAULT_MODELS.filter(m=>m.provider==='google').map(m=>({id:m.id,name:m.name,provider:'google' as const,contextLength:m.contextNum,source:'documented' as const,controls:Object.fromEntries(REASONING_MODES.flatMap(mode=>{const control=googleReasoningControl(m.id,mode);return control?[[mode,control]]:[]}))})).filter(m=>Object.keys(m.controls).length);
  try{
    const {value:catalog,checkedAt}=await readPublicFreeCatalog(AbortSignal.any([req.signal,AbortSignal.timeout(5000)]));
    const openrouter=catalog.map(m=>({id:m.id,name:m.name,provider:'openrouter' as const,contextLength:m.contextLength,source:'live-zero-price' as const,controls:Object.fromEntries(REASONING_MODES.flatMap(mode=>{const control=routerReasoningControl(m.reasoningCapability,mode,m.maxCompletionTokens);return control?[[mode,control]]:[]}))})).filter(m=>Object.keys(m.controls).length);
    return NextResponse.json({openrouter,google,openrouterVerified:true,checkedAt:new Date(checkedAt).toISOString()},{headers:{'Cache-Control':'no-store'}});
  }catch{
    return NextResponse.json({openrouter:[],google,openrouterVerified:false},{headers:{'Cache-Control':'no-store'}});
  }
}
