import { EXECUTE_SYNC_TIMEOUT_MS, EXECUTE_TIMEOUT_MS } from "@/modules/gateway/constants/gateway.constants";
import type { SandboxLimits } from "@/modules/gateway/types/sandbox.types";

export const EXECUTE_LIMITS: SandboxLimits = {
  memoryBytes: 32 * 1024 * 1024,
  maxStackBytes: 512 * 1024,
  maxLogChars: 1_000_000,
  cpuMs: EXECUTE_SYNC_TIMEOUT_MS,
  wallMs: EXECUTE_TIMEOUT_MS,
};

export const SANDBOX_KILL_GRACE_MS = 1_000;

export const SANDBOX_POOL_SIZE = 4;

export const SANDBOX_WORKER_SOURCE = "apps/api/src/modules/gateway/sandbox/sandbox.worker";

export const EXECUTE_CONCURRENCY = { perOrganization: 4, perProcess: 32 };

export const MCP_BATCH_LIMIT = 20;

export const MCP_RATE_WINDOW_MS = 60_000;

export const SANDBOX_FILENAME = "execute.js";

export const SANDBOX_PRELUDE = `(call, log, manifestText) => {
  const format = (parts) => parts.map((part) => (typeof part === "string" ? part : JSON.stringify(part))).join(" ");
  globalThis.console = Object.freeze({ log: (...parts) => log(format(parts)), error: (...parts) => log(format(parts)) });
  const manifest = JSON.parse(manifestText);
  const identifier = (name) => {
    const clean = name.replace(/[^A-Za-z0-9_$]/g, "_");
    return /^[0-9]/.test(clean) ? "_" + clean : clean || "_";
  };
  const parse = (text) => {
    try {
      return JSON.parse(text);
    } catch (error) {
      throw error ?? new Error("out of memory");
    }
  };
  const invoke = (source, name) => async (args) =>
    parse(await call(source, name, String(JSON.stringify(args === undefined ? {} : args))));
  const skipped = new Set(["then", "toJSON", "toString", "valueOf", "constructor"]);
  const lazy = (source) =>
    new Proxy(Object.freeze({}), {
      get: (target, name) => (typeof name === "string" && !skipped.has(name) ? invoke(source, name) : undefined),
    });
  const fixed = (source, names) => {
    const namespace = {};
    for (const name of names) namespace[name] = invoke(source, name);
    for (const name of names) if (!Object.hasOwn(namespace, identifier(name))) namespace[identifier(name)] = namespace[name];
    return Object.freeze(namespace);
  };
  const tools = {};
  for (const source of Object.keys(manifest)) tools[source] = manifest[source] === null ? lazy(source) : fixed(source, manifest[source]);
  for (const source of Object.keys(manifest)) if (!Object.hasOwn(tools, identifier(source))) tools[identifier(source)] = tools[source];
  globalThis.tools = Object.freeze(tools);
  for (const name of Object.keys(tools)) if (identifier(name) === name && !(name in globalThis)) globalThis[name] = tools[name];
}`;

export const SANDBOX_RUNNER = `(run, done, failed) => {
  const describe = (error) => {
    try {
      return error instanceof Error ? error.name + ": " + error.message : String(error);
    } catch {
      return "Error";
    }
  };
  (async () => run())().then(
    (value) => {
      try {
        done(value === undefined ? undefined : JSON.stringify(value));
      } catch (error) {
        failed(describe(error));
      }
    },
    (error) => failed(describe(error)),
  );
}`;

export const SANDBOX_MESSAGES = {
  cpu: (limits: SandboxLimits) => `o código passou de ${limits.cpuMs / 1000}s de processamento`,
  wall: (limits: SandboxLimits) => `execute passou de ${limits.wallMs / 1000}s`,
  memory: (limits: SandboxLimits) => `o código passou do limite de ${limits.memoryBytes / 1024 / 1024} MB de memória`,
  stalled: "o código ficou esperando uma promise que nunca resolve",
  invalidArgs: "os argumentos da tool precisam ser um objeto JSON",
  invalidToolResult: "a resposta da tool não é JSON",
  invalidResult: "o valor retornado não é JSON",
  missingTool: (source: string, name: string) => `a tool ${source}.${name} não existe`,
  workerMissing: "o sandbox do execute não foi incluído neste build (falta o entrypoint sandbox.worker.ts)",
  busyOrganization: "Muitos execute rodando ao mesmo tempo nesta organização. Espere um terminar e tente de novo.",
  busyServer: "O servidor está com execute demais rodando agora. Tente de novo em instantes.",
  batchTooLarge: (limit: number) => `Lote JSON-RPC grande demais: o máximo é ${limit} mensagens por requisição.`,
};
