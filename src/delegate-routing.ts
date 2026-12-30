import type { BackendConfig, MiwarangConfig } from "./config.ts";
import type { BackendAdapter } from "./backends/types.ts";
export type { BackendAdapter } from "./backends/types.ts";

export interface DelegateSelection {
  backendId: string;
  backend: BackendConfig;
  index: number;
  agent?: string;
}

export interface DelegateRequest {
  prompt: string;
  mode: "foreground" | "background";
  backend?: string;
  cwd?: string;
  hand?: string;
  resume?: boolean;
  sessionId?: string;
  signal?: AbortSignal;
  onUpdate?: (delta: string) => void;
}

export interface DelegateResult {
  runId?: string;
  sessionId?: string;
  text?: string;
  state?: string;
  [key: string]: any;
}

// Provider-outage wording shared by every harness we know of.
const GENERIC_PROVIDER_PATTERN =
  /(?:quota|rate ?limit|usage limit|5-hour|weekly limit|credits exhausted|insufficient (?:quota|credits)|too many requests|429)/i;

// Exit codes that conventionally mean "the provider, not the task, failed".
// 429 is rate limiting; 402/403 are quota/payment refusals.
const DEFAULT_PROVIDER_EXIT_CODES = [429, 402, 403];

export async function executeDelegate(
  config: MiwarangConfig,
  backends: Record<string, BackendAdapter>,
  request: DelegateRequest,
): Promise<{
  result: DelegateResult;
  selected: DelegateSelection;
  resolvedVia: string;
  mode: string;
}> {
  const { prompt, backend: backendOverride, mode, cwd, signal, hand, resume, sessionId } = request;
  if (typeof prompt !== "string" || !prompt) {
    throw new Error("Delegated task prompt must be a non-empty string");
  }
  if (resume) {
    if (typeof sessionId !== "string" || !sessionId) {
      throw new Error("resume: true requires a sessionId from a previous delegation");
    }
    if (backendOverride !== undefined && !config.backends?.[backendOverride]?.resumeArgs) {
      throw new Error(`Backend ${backendOverride} does not support resume (no resumeArgs configured)`);
    }
  }
  const chain = backendOverride !== undefined ? [backendOverride] : config.delegation;
  if (backendOverride !== undefined && !config.backends?.[backendOverride]) {
    throw new Error(`Backend ${backendOverride} is not configured`);
  }
  if (!chain.length) throw new Error("No backends configured for delegation");

  let selected: DelegateSelection | undefined;
  let lastError: unknown;
  for (let index = 0; index < chain.length; index += 1) {
    const backendId = chain[index] as string;
    const backend = config.backends[backendId];
    const adapter = backends[backendId];
    if (!backend || !adapter) {
      throw new Error(`Backend ${backendId} is not configured`);
    }
    if (hand !== undefined) {
      const capabilities = Array.isArray(backend.capabilities) ? backend.capabilities : [];
      if (!capabilities.includes("hand")) {
        throw new Error(`Backend ${backendId} does not support capability hand`);
      }
    }
    selected = {
      backendId,
      backend,
      index,
      ...(backend.agent !== undefined ? { agent: backend.agent } : {}),
    };
    if (resume && !Array.isArray(backend.resumeArgs)) {
      throw new Error(`Backend ${backendId} does not support resume (no resumeArgs configured)`);
    }
    const backendRequest = {
      cwd,
      prompt,
      signal,
      ...(hand !== undefined ? { hand } : {}),
      ...(resume ? { resumeSessionId: sessionId } : {}),
      onUpdate: request.onUpdate,
      ...(backend.agent !== undefined ? { agent: backend.agent } : {}),
    };
    try {
      const result =
        mode === "background" ? await adapter.start(backendRequest) : await adapter.runForeground(backendRequest);
      return {
        result,
        selected,
        resolvedVia: backendOverride !== undefined ? "override" : index === 0 ? "primary" : "fallback",
        mode,
      };
    } catch (error) {
      lastError = error;
      // No run was returned by this backend, so trying the next chain entry is
      // safe for foreground and background alike. Once a backend returns a run
      // ID, wait/cancel failures surface to the caller instead of retrying.
      if (!isProviderFailure(backend, error)) throw error;
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error(`All delegated backends failed${lastError ? `: ${String(lastError)}` : ""}`);
}

export function isProviderFailure(backend: BackendConfig, error: unknown): boolean {
  const message = String((error as Error)?.message ?? error);
  if (isProviderExitCode(backend, message)) return true;
  if (matchesProviderPattern(backend, message)) return true;
  // Every backend type can signal a provider outage; previously koma-sdk and
  // future types always returned false, so a quota hit in Koma stopped the chain.
  return GENERIC_PROVIDER_PATTERN.test(message);
}

/** Exit codes a backend declares as provider-failure signals (config: providerExitCodes). */
function isProviderExitCode(backend: BackendConfig, message: string): boolean {
  const configured = Array.isArray(backend.providerExitCodes) ? backend.providerExitCodes : DEFAULT_PROVIDER_EXIT_CODES;
  const codes = configured.filter((code: unknown): code is number => typeof code === "number");
  if (!codes.length) return false;
  // Backends report failures as "... failed with exit code N ...".
  const match = /exit code (-?\d+)/i.exec(message);
  if (!match) return false;
  return codes.includes(Number(match[1]));
}

/** Message patterns a backend declares as provider-failure signals (config: providerFailurePatterns). */
function matchesProviderPattern(backend: BackendConfig, message: string): boolean {
  const configured = backend.providerFailurePatterns;
  if (!Array.isArray(configured)) return false;
  for (const pattern of configured) {
    if (typeof pattern !== "string" || !pattern) continue;
    try {
      if (new RegExp(pattern, "i").test(message)) return true;
    } catch {
      // An invalid user pattern must not break delegation; treat it as non-matching.
    }
  }
  return false;
}
