# Smart Auto Router

The default Auto Router (Free Models) classifies a user's actual text task as coding, reasoning, writing or general. It uses the live public OpenRouter catalog to select explicitly zero-price text-input/text-output model variants, checking context, output limits and capability metadata. Coding and writing fit are heuristic signals from catalog descriptions, not performance or quality benchmarks. Explicit model selection remains available.

The server selects an eligible model on each request. It excludes model-specific saturated/unavailable models for the current task and prefers distinct models on length-limited handoffs. If all eligible models have been used while making real progress, it may cycle through available, nonblocked models. If every candidate is blocked or none fits the context, it stops with existing output preserved. Each call independently enforces OpenRouter max prompt/completion/request price zero. Catalog text pricing, including cache prices and conditional overrides, must be zero whenever specified. No automatic Google or paid inference is used.

Handoffs retain the exact original task, system instructions and attached skills. The bounded rolling context includes exact recent answer text, an open-code-fence instruction and an extractive handoff of actual earlier generated headings/excerpts. No second summarization inference is charged, and the extractive summary is not treated as verified work. The visible answer stays complete and the history remains one user/assistant turn. Provider output limits are known at selection time and capped to estimated context room; a new model receives the handoff when the provider reaches its output boundary or reports a verified model-specific limitation. Unadvertised per-model quota cannot be forecast.

OpenRouter's free-model account request caps are shared across models. A generic HTTP 429, credit/billing 402, account/guardrail quota, or unknown error must stop. Only an explicitly typed upstream/provider rate/capacity or availability error can block and rotate a free model; ambiguous provider BYOK/rate metadata and platform limit headers stop. No raw provider metadata is forwarded. Empty output, duplicate text, exhausted models and user Stop remain safe terminal conditions.

Official documentation:
- https://openrouter.ai/docs/guides/overview/models — catalog, context, cached and conditional pricing.
- https://openrouter.ai/docs/api_reference/limits — shared free request caps, provider versus platform rate limiting.
- https://www.openrouter.ai/docs/api_reference/errors-and-debugging — typed provider errors and streaming errors.
- https://openrouter.ai/docs/guides/routing/provider-selection — max-price routing.
