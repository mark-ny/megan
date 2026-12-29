import { createPublicMetadataCache } from '../public-metadata-cache';
import { FREE_ROUTER, isFreeModel, readBounded } from './protocol';
import { parseReasoningCapability, routerReasoningControl, type ReasoningCapability, type ReasoningMode, type ReasoningControl } from './reasoning';

export type FreeCatalogModel = { id: string; name: string; contextLength: number; vision: boolean; reasoning: boolean; reasoningCapability?:ReasoningCapability; maxCompletionTokens?:number; description: string };

export function parseFreeCatalog(payload: unknown): FreeCatalogModel[] {
  if (!payload || typeof payload !== 'object' || !Array.isArray((payload as { data?: unknown }).data)) return [];
  const out: FreeCatalogModel[] = [];
  const seen = new Set<string>();
  for (const m of (payload as { data: any[] }).data) {
    if (!m || typeof m.id !== 'string' || m.id === FREE_ROUTER || !isFreeModel(m.id) || seen.has(m.id)) continue;
    const p = m.pricing;
    // Only explicit zero inference prices, with no non-zero listed request fee.
    if (!p || !zeroPrice(p.prompt) || !zeroPrice(p.completion) ||
        (p.request != null && !zeroPrice(p.request)) ||
        (p.internal_reasoning != null && !zeroPrice(p.internal_reasoning))) continue;
    const input = m.architecture?.input_modalities;
    const output = m.architecture?.output_modalities;
    if (!Array.isArray(input) || !input.includes('text') || !Array.isArray(output) || !output.includes('text')) continue;
    const contextLength = Number(m.context_length);
    if (!Number.isSafeInteger(contextLength) || contextLength < 4096) continue;
    const parameters = Array.isArray(m.supported_parameters) ? m.supported_parameters : [];
    const capability=parseReasoningCapability(m.reasoning,parameters);
    const rawLimit=Number(m.top_provider?.max_completion_tokens);
    const maxCompletionTokens=Number.isSafeInteger(rawLimit)&&rawLimit>0?rawLimit:undefined;
    out.push({
      id: m.id, name: typeof m.name === 'string' ? m.name.slice(0,120) : m.id,
      contextLength, vision: input.includes('image'),
      reasoning: Boolean(capability), reasoningCapability:capability,maxCompletionTokens,
      description: typeof m.description === 'string' ? m.description.slice(0,180) : 'Verified free text model in the current OpenRouter catalog.',
    });
    seen.add(m.id);
  }
  return out;
}

function zeroPrice(value: unknown) {
  return (typeof value === 'number' || (typeof value === 'string' && value.trim() !== '')) && Number(value) === 0;
}

export async function fetchFreeCatalog(signal: AbortSignal, transport: typeof fetch = fetch): Promise<FreeCatalogModel[]> {
  const response = await transport('https://openrouter.ai/api/v1/models', {
    signal, headers: { Accept: 'application/json' }, cache: 'no-store',
  });
  if (!response.ok) throw new Error('Model catalog unavailable.');
  return parseFreeCatalog(JSON.parse(await readBounded(response.body, 5_000_000)));
}

// Anonymous OpenRouter public metadata only. Display reads may reuse a
// 20-second snapshot. Reasoning inference always joins a live refresh instead
// of accepting a settled snapshot: internal reasoning prices must be current.
const publicCatalog = createPublicMetadataCache(signal => fetchFreeCatalog(signal));
export function readPublicFreeCatalog(signal: AbortSignal) {
  return publicCatalog.read(signal);
}
export async function readLiveFreeCatalog(signal: AbortSignal, transport: typeof fetch = fetch) {
  if (transport !== fetch) return fetchFreeCatalog(signal, transport);
  return (await publicCatalog.read(signal, true)).value;
}

/** Capacity ranking only, not a claim of benchmark quality or lower latency. */
export function pickReasoningModel(models: FreeCatalogModel[], contextChars: number): FreeCatalogModel | undefined {
  // Estimate conservatively: one code unit per token plus room for output/formatting.
  const needed = contextChars + 10_000;
  return models.filter(m => m.reasoning && m.contextLength >= needed)
    .sort((a,b) => b.contextLength - a.contextLength || a.id.localeCompare(b.id))[0];
}

/** A chosen depth must actually be supported by the current free catalog.
 * Automatic routing ranks only by capacity, not by quality or speed claims.
 */
export function selectReasoningControl(models:FreeCatalogModel[],mode:ReasoningMode,contextChars:number,selected?:string):{model:FreeCatalogModel;control:ReasoningControl}|undefined {
  if (!Number.isSafeInteger(contextChars)||contextChars<0)return undefined;
  const eligible=models.filter(m=>!selected||m.id===selected).flatMap(model=>{
    const room=model.contextLength-contextChars-1024;
    if(room<2048)return [];
    const control=routerReasoningControl(model.reasoningCapability,mode,Math.min(room,model.maxCompletionTokens??room));
    return control?[{model,control}]:[];
  });
  return eligible.sort((a,b)=>b.model.contextLength-a.model.contextLength||a.model.id.localeCompare(b.model.id))[0];
}
