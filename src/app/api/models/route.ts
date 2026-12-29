import { NextResponse } from 'next/server';
import { DEFAULT_MODELS, type AIModel } from '@/lib/models';

export const revalidate = 3600;

export async function GET() {
  const map = new Map<string, AIModel>();
  for (const m of DEFAULT_MODELS) map.set(m.id, m);

  try {
    const res = await fetch('https://openrouter.ai/api/v1/models', { next: { revalidate: 3600 } });
    if (res.ok) {
      const data = await res.json();
      const list = Array.isArray(data?.data) ? data.data : [];
      for (const m of list) {
        const p = m?.pricing || {};
        const isFree =
          typeof m?.id === 'string' &&
          (m.id.endsWith(':free') || (String(p.prompt) === '0' && String(p.completion) === '0'));
        if (!isFree || map.has(m.id)) continue;
        const ctx = Number(m.context_length || 0);
        const ctxLabel =
          ctx >= 1000000
            ? `${(ctx / 1000000).toFixed(ctx % 1000000 ? 1 : 0)}M`
            : ctx >= 1000
            ? `${Math.round(ctx / 1000)}K`
            : '—';
        const modalIn: string[] = m?.architecture?.input_modalities || [];
        const hasVision = modalIn.includes('image');
        map.set(m.id, {
          id: m.id,
          provider: 'openrouter',
          name: m.name || m.id,
          context: ctxLabel,
          contextNum: ctx,
          tags: hasVision ? ['Live Sync', 'Vision'] : ['Live Sync', 'Free'],
          desc: String(m.description || 'Live free model synced from OpenRouter.').slice(0, 140),
          vision: hasVision,
          coding: /code|coder|glm|flint|nemotron/i.test(`${m.id} ${m.name || ''}`),
          featured: false,
        });
      }
    }
  } catch {
    // Return curated defaults if live OpenRouter sync fails
  }

  return NextResponse.json({ models: Array.from(map.values()) });
}
