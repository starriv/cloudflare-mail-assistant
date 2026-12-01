export interface AiRunner {
  run(model: string, inputs: Record<string, unknown>, options?: AiRunOptions): Promise<unknown>;
}

export interface AiRunOptions {
  gateway?: {
    id: string;
    collectLog?: boolean;
    skipCache?: boolean;
    metadata?: Record<string, string>;
  };
}

export interface GatewaySettings {
  id: string;
  collectLog: boolean;
}

export interface ModelCallOptions {
  model: string;
  maxBodyChars: number;
  timeoutMs?: number;
  gateway?: GatewaySettings | null;
}

export class ClassificationError extends Error {
  override name = "ClassificationError";
}

export function runOptions(
  gateway: GatewaySettings | null | undefined,
  requestId: string | undefined,
): [] | [AiRunOptions] {
  if (!gateway) return [];
  return [
    {
      gateway: {
        id: gateway.id,
        collectLog: gateway.collectLog,
        skipCache: true,
        metadata: { app: "mail-assistant", ...(requestId ? { mailId: requestId } : {}) },
      },
    },
  ];
}

export async function callModel(
  ai: AiRunner,
  opts: ModelCallOptions,
  inputs: Record<string, unknown>,
  requestId: string | undefined,
): Promise<unknown> {
  return withTimeout(
    ai.run(opts.model, inputs, ...runOptions(opts.gateway, requestId)),
    opts.timeoutMs ?? 25_000,
  );
}

export async function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ClassificationError(`模型调用超时（${ms}ms）`)), ms);
  });
  try {
    return await Promise.race([p, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
