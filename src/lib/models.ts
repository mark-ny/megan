export type ProviderId = 'google' | 'openrouter';

export interface AIModel {
  id: string;
  provider: ProviderId;
  name: string;
  context: string;
  contextNum: number;
  tags: string[];
  desc: string;
  vision: boolean;
  coding: boolean;
  featured: boolean;
}

export const DEFAULT_MODELS: AIModel[] = [
  // Google AI Studio Free Tier
  {
    id: 'gemini-helium',
    provider: 'google',
    name: 'Gemini Helium',
    context: '1M',
    contextNum: 1000000,
    tags: ['Reasoning', 'Coding', 'Vision'],
    desc: 'Latest Google daily driver with 1M context, strong agentic execution, and configurable thinking depth.',
    vision: true,
    coding: true,
    featured: true,
  },
  {
    id: 'gemini-3.8-flash',
    provider: 'google',
    name: 'Gemini 3.8 Flash',
    context: '1M',
    contextNum: 1000000,
    tags: ['Coding', 'Agents', 'Vision'],
    desc: 'Stable workhorse model tailored for software engineering, autonomous workflows, and complex tasks.',
    vision: true,
    coding: true,
    featured: true,
  },
  {
    id: 'gemini-3.6-flash',
    provider: 'google',
    name: 'Gemini 3.6 Flash',
    context: '1M',
    contextNum: 1000000,
    tags: ['Multimodal', 'Coding', 'Vision'],
    desc: 'Balanced speed and multimodal reasoning with fewer turns and cleaner code generation.',
    vision: true,
    coding: true,
    featured: false,
  },
  {
    id: 'gemini-3.5-flash-lite',
    provider: 'google',
    name: 'Gemini 3.5 Flash-Lite',
    context: '1M',
    contextNum: 1000000,
    tags: ['Fast', 'Extraction', 'Vision'],
    desc: 'Ultra-low-latency model ideal for high-throughput drafting, classification, and quick tasks.',
    vision: true,
    coding: false,
    featured: true,
  },
  {
    id: 'gemini-2.5-flash-lite',
    provider: 'google',
    name: 'Gemini 2.5 Flash-Lite',
    context: '1M',
    contextNum: 1000000,
    tags: ['Fast', 'Legacy', 'Vision'],
    desc: 'Previous-generation free-tier model still actively served for lightweight workloads.',
    vision: true,
    coding: false,
    featured: false,
  },

  // OpenRouter Free Models
  {
    id: 'openrouter/free',
    provider: 'openrouter',
    name: 'Free Models Router',
    context: '200K',
    contextNum: 200000,
    tags: ['Auto', 'Vision', 'Tools'],
    desc: 'Automatically routes your prompt to an available free model that matches needed features.',
    vision: true,
    coding: true,
    featured: true,
  },
  {
    id: 'z-ai/glm-5.3:free',
    provider: 'openrouter',
    name: 'Z.ai: GLM 5.3',
    context: '1.05M',
    contextNum: 1048576,
    tags: ['Coding', 'Reasoning', 'Tools'],
    desc: 'Top-ranked free model for complex software engineering and long-horizon reasoning tasks.',
    vision: false,
    coding: true,
    featured: true,
  },
  {
    id: 'nvidia/nemotron-3-ultra-550b-a55b:free',
    provider: 'openrouter',
    name: 'NVIDIA: Nemotron 3 Ultra',
    context: '1M',
    contextNum: 1000000,
    tags: ['Reasoning', '550B MoE', 'Tools'],
    desc: 'Frontier open reasoning & orchestration model (55B active / 550B total MoE).',
    vision: false,
    coding: true,
    featured: true,
  },
  {
    id: 'nvidia/nemotron-3.5-super-vl:free',
    provider: 'openrouter',
    name: 'NVIDIA: Nemotron 3.5 Super VL',
    context: '1M',
    contextNum: 1000000,
    tags: ['Vision', 'Video', 'Tools'],
    desc: 'Multimodal MoE (12B active / 120B total) supporting text, images, and video understanding.',
    vision: true,
    coding: true,
    featured: true,
  },
  {
    id: 'nvidia/nemotron-3.5-lightning:free',
    provider: 'openrouter',
    name: 'NVIDIA: Nemotron 3.5 Lightning',
    context: '1M',
    contextNum: 1000000,
    tags: ['Fast', 'Agents', 'Tools'],
    desc: 'High-throughput 30B-A3B MoE model built for fast agentic execution.',
    vision: false,
    coding: false,
    featured: false,
  },
  {
    id: 'google/gemma-4-31b-it:free',
    provider: 'openrouter',
    name: 'Google: Gemma 4 31B IT',
    context: '262K',
    contextNum: 262144,
    tags: ['Vision', 'Open Weight', 'Tools'],
    desc: 'Instruction-tuned open multimodal model with strong general reasoning and function calling.',
    vision: true,
    coding: true,
    featured: false,
  },
  {
    id: 'google/gemma-4-26b-a4b-it:free',
    provider: 'openrouter',
    name: 'Google: Gemma 4 26B A4B IT',
    context: '262K',
    contextNum: 262144,
    tags: ['Vision', 'Fast', 'MoE'],
    desc: 'Efficient MoE (3.8B active / 25.2B total) delivering fast multimodal responses.',
    vision: true,
    coding: false,
    featured: false,
  },
  {
    id: 'recursive/flint-v1.1:free',
    provider: 'openrouter',
    name: 'Recursive: Flint 1.1',
    context: '262K',
    contextNum: 262144,
    tags: ['Coding', 'Agents', 'MoE'],
    desc: 'Open-weight mixture-of-experts model built specifically for coding agents.',
    vision: false,
    coding: true,
    featured: false,
  },
  {
    id: 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
    provider: 'openrouter',
    name: 'NVIDIA: Nemotron 3 Nano Omni',
    context: '256K',
    contextNum: 256000,
    tags: ['Vision', 'Audio', 'Video'],
    desc: 'Compact 30B-A3B omni-modal reasoning model across text, image, audio, and video.',
    vision: true,
    coding: false,
    featured: false,
  },
  {
    id: 'liquid/lfm-3-1.7b:free',
    provider: 'openrouter',
    name: 'LiquidAI: LFM3-1.7B',
    context: '262K',
    contextNum: 262144,
    tags: ['Fast', 'Compact', 'Tools'],
    desc: 'Tiny 1.7B reasoning model tuned for structured outputs, routing, and quick tasks.',
    vision: false,
    coding: false,
    featured: false,
  },
];

export const WORK_TEMPLATES = [
  {
    id: 'code',
    title: 'Code Builder',
    system: 'You are a senior software engineer. Deliver clean, working, well-structured code with brief explanations of key decisions and edge cases.',
    prompt: 'Build a complete solution for: ',
  },
  {
    id: 'debug',
    title: 'Bug Debugger',
    system: 'You are a methodical debugging specialist. Identify the root cause first, explain why it happens, then provide the exact fixed code.',
    prompt: 'Find and fix the bug in this code/error:

',
  },
  {
    id: 'copy',
    title: 'Content & Copywriter',
    system: 'You are a sharp, persuasive writer. Write crisp, natural, audience-focused copy without fluff or clichés.',
    prompt: 'Write engaging copy for: ',
  },
  {
    id: 'outreach',
    title: 'Email & Outreach',
    system: 'You write concise, high-converting emails that feel human and direct. Keep paragraphs short and include a clear call to action.',
    prompt: 'Draft a short, effective email to: ',
  },
  {
    id: 'summarize',
    title: 'Summarize & Extract',
    system: 'Extract only verified facts, action items, decisions, and key numbers from the provided text. Organize cleanly with bullet points.',
    prompt: 'Summarize the key points and action items from:

',
  },
  {
    id: 'plan',
    title: 'Plan & Strategy',
    system: 'You are a pragmatic technical and business strategist. Break down goals into sequenced, concrete steps with risks and realistic trade-offs.',
    prompt: 'Create a step-by-step action plan for: ',
  },
];
