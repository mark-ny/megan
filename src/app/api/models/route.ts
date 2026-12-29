import { NextResponse } from 'next/server';
import { DEFAULT_MODELS, type AIModel } from '@/lib/models';
import { readPublicFreeCatalog } from '@/lib/intelligence/catalog';
import { FREE_ROUTER } from '@/lib/intelligence/protocol';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const {value:catalog,checkedAt} = await readPublicFreeCatalog(AbortSignal.any([req.signal, AbortSignal.timeout(5000)]));
    if (!catalog.length) throw new Error('No free text models in catalog.');
    const curatedGoogle = DEFAULT_MODELS.filter(m => m.provider === 'google');
    const router = DEFAULT_MODELS.find(m => m.id === FREE_ROUTER)!;
    const verified = catalog.map<AIModel>(m => {
      const ctx = m.contextLength;
      return {
        id: m.id, provider: 'openrouter', name: m.name,
        context: ctx >= 1_000_000 ? (ctx / 1_000_000).toFixed(ctx % 1_000_000 ? 1 : 0) + 'M' : Math.round(ctx / 1000) + 'K',
        contextNum: ctx, tags: ['Verified free', ...(m.vision ? ['Vision-capable'] : []), ...(m.reasoning ? ['Reasoning-capable'] : [])],
        desc: m.description, vision: m.vision, coding: /code|coder/i.test(m.id), featured: false,
      };
    });
    return NextResponse.json({ models: [router, ...verified, ...curatedGoogle], source: 'live-openrouter', checkedAt:new Date(checkedAt).toISOString(), googleVerified: false },
      { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ models: DEFAULT_MODELS, source: 'curated-unverified', googleVerified: false },
      { headers: { 'Cache-Control': 'no-store' } });
  }
}
