/**
 * Bounded future-runner contract. No SDK, live credentials, actual execution,
 * provider configuration, network provisioning or host command implementation.
 * The browser can create a plan only. A future SERVER integration must supply
 * verified owner identity, trusted durable atomic approvals and an isolated
 * adapter which enforces all limits at its infrastructure boundary.
 */
export const SANDBOX_LIMITS = Object.freeze({
  sourceBytes: 24_000, outputBytes: 16_000, commandMs: 12_000,
  lifetimeMs: 25_000, vcpus: 1, memoryMiB: 2048, network: 'deny-all' as const,
  persistence: false as const,
});
export type SandboxRuntime = 'javascript' | 'python';
export type SandboxPlan = {
  runtime: SandboxRuntime;
  source: string;
  filename: 'main.mjs' | 'main.py';
  executable: 'node' | 'python3';
  args: readonly ['main.mjs'] | readonly ['main.py'];
  policy: typeof SANDBOX_LIMITS;
  digest: string;
};

export async function prepareSandboxPlan(runtime: SandboxRuntime, source: string): Promise<SandboxPlan> {
  if (runtime !== 'javascript' && runtime !== 'python') throw new Error('Unsupported runtime.');
  if (typeof source !== 'string' || !source.trim() || new TextEncoder().encode(source).byteLength > SANDBOX_LIMITS.sourceBytes) {
    throw new Error('Code must be 1–24000 UTF-8 bytes.');
  }
  const config = runtime === 'javascript'
    ? ({ filename: 'main.mjs', executable: 'node', args: ['main.mjs'] } as const)
    : ({ filename: 'main.py', executable: 'python3', args: ['main.py'] } as const);
  const canonical = JSON.stringify({ runtime, source, ...config, policy: SANDBOX_LIMITS });
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical));
  const digest = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
  return { runtime, source, ...config, policy: SANDBOX_LIMITS, digest };
}

export type SandboxApproval = {
  id: string; ownerId: string; digest: string; expiresAtMs: number;
};
/** A real implementation must validate and atomically consume once per owner/plan. */
export interface ApprovalStore {
  consume(id: string, ownerId: string, digest: string, nowMs: number): Promise<boolean>;
}
export type SandboxResult = { stdout: string; stderr: string; exitCode: number };
export interface IsolatedSession {
  /**
   * Runner must enforce independent provider-side lifetime, command and
   * output ceilings, no shell interpolation, no credential transfer and
   * deny-all egress even if AbortSignal is ignored. Source is the sole file.
   */
  run(plan: SandboxPlan, signal: AbortSignal): Promise<SandboxResult>;
  dispose(): Promise<void>;
}
export interface IsolatedRunnerAdapter {
  /** Only a trusted, reviewed server implementation may return true. */
  enforcesPolicy(policy: typeof SANDBOX_LIMITS): boolean;
  open(policy: typeof SANDBOX_LIMITS, signal: AbortSignal): Promise<IsolatedSession>;
}

export type TrustedRunnerContext = {
  /** Server configuration only; never take these from a request payload. */
  enabled: boolean;
  verifiedOwnerId: string | null;
  approvals: ApprovalStore;
  adapter: IsolatedRunnerAdapter;
};

function truncateUTF8(value: string, bytes: number) {
  const encoded = new TextEncoder().encode(value);
  if (encoded.length <= bytes) return value;
  const decoder = new TextDecoder('utf-8', { fatal: true });
  // Cut at a whole code point, never return replacement bytes over the cap.
  for (let end = bytes; end >= Math.max(0, bytes - 3); end--) {
    try { return decoder.decode(encoded.subarray(0, end)); } catch { /* trim */ }
  }
  return '';
}

/**
 * Future adapter entry point only. No route invokes this in the MVP.
 * Fail closed without exact fresh approval, server owner and policy enforcement.
 */
export async function runApprovedSandbox(
  suppliedPlan: SandboxPlan, approval: SandboxApproval, trusted: TrustedRunnerContext,
): Promise<SandboxResult> {
  if (!trusted.enabled || !trusted.verifiedOwnerId) throw new Error('Isolated runner is disabled.');
  const plan = await prepareSandboxPlan(suppliedPlan.runtime, suppliedPlan.source);
  if (plan.digest !== suppliedPlan.digest || suppliedPlan.executable !== plan.executable
    || suppliedPlan.filename !== plan.filename || JSON.stringify(suppliedPlan.args) !== JSON.stringify(plan.args)
    || JSON.stringify(suppliedPlan.policy) !== JSON.stringify(plan.policy)) throw new Error('Execution plan changed.');
  const now = Date.now();
  if (!approval.id || approval.ownerId !== trusted.verifiedOwnerId || approval.digest !== plan.digest
    || !Number.isFinite(approval.expiresAtMs) || approval.expiresAtMs <= now || approval.expiresAtMs > now + 300_000) {
    throw new Error('A fresh owner approval for this exact plan is required.');
  }
  if (!trusted.adapter.enforcesPolicy(SANDBOX_LIMITS)) throw new Error('Adapter does not enforce the required isolation policy.');
  if (!await trusted.approvals.consume(approval.id, approval.ownerId, plan.digest, now)) throw new Error('Approval absent, expired or already consumed.');

  const controller = new AbortController();
  let session: IsolatedSession | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let expired = false;
  const opening = Promise.resolve().then(() => trusted.adapter.open(SANDBOX_LIMITS, controller.signal));
  const work = opening.then(async opened => {
    if (expired) { await opened.dispose(); throw new Error('Runner deadline exceeded.'); }
    session = opened;
    const result = await opened.run(plan, controller.signal);
    if (expired) throw new Error('Runner deadline exceeded.');
    if (typeof result.stdout !== 'string' || typeof result.stderr !== 'string' || !Number.isInteger(result.exitCode)) {
      throw new Error('Invalid runner result.');
    }
    const stdout = truncateUTF8(result.stdout, SANDBOX_LIMITS.outputBytes);
    const remainder = Math.max(0, SANDBOX_LIMITS.outputBytes - new TextEncoder().encode(stdout).byteLength);
    return { stdout, stderr: truncateUTF8(result.stderr, remainder), exitCode: result.exitCode };
  });
  try {
    return await Promise.race([work, new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        expired = true;
        controller.abort();
        reject(new Error('Runner deadline exceeded.'));
      }, SANDBOX_LIMITS.lifetimeMs);
    })]);
  } finally {
    if (timer) clearTimeout(timer);
    controller.abort();
    // A reviewed adapter must bound this cleanup independently of this timer.
    // Provider TTL remains the last-resort cleanup if the host disappears.
    if (session) await session.dispose();
  }
}
