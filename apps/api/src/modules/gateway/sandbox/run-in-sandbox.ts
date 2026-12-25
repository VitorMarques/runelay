import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { attempt, attemptSync, errorMessage, fail, ok, type Result } from "@runelay/shared";
import type { ToolArgs } from "@/modules/connectors/types/connector.types";
import {
  SANDBOX_KILL_GRACE_MS,
  SANDBOX_MESSAGES,
  SANDBOX_POOL_SIZE,
  SANDBOX_WORKER_SOURCE,
} from "@/modules/gateway/constants/sandbox.constants";
import type { ExecuteOutput, ToolFn, ToolNamespace } from "@/modules/gateway/types/gateway.types";
import type {
  SandboxLimits,
  SandboxManifest,
  SandboxOutcome,
  SandboxToHost,
  SandboxToWorker,
} from "@/modules/gateway/types/sandbox.types";

const idle: Worker[] = [];

let workerUrl: URL | undefined;

export const findWorker = (base: string = import.meta.url) => {
  const local = new URL("./sandbox.worker.ts", base);
  if (existsSync(fileURLToPath(local))) return local;
  const root = new URL(".", base);
  const parts = SANDBOX_WORKER_SOURCE.split("/");
  const bundled = parts
    .map((_, index) => new URL(`${parts.slice(index).join("/")}.js`, root))
    .find((url) => existsSync(fileURLToPath(url)));
  if (!bundled) throw new Error(SANDBOX_MESSAGES.workerMissing);
  return bundled;
};

const spawnWorker = () => {
  workerUrl ??= findWorker();
  return new Worker(workerUrl);
};

const takeWorker = () => {
  const worker = idle.pop() ?? spawnWorker();
  worker.ref();
  return worker;
};

const releaseWorker = (worker: Worker) => {
  worker.onmessage = null;
  worker.onerror = null;
  if (idle.length >= SANDBOX_POOL_SIZE) return worker.terminate();
  worker.unref();
  idle.push(worker);
};

const parseToolArgs = (text: string): ToolArgs | null => {
  const parsed = attemptSync(() => JSON.parse(text) as unknown, "INVALID_INPUT");
  if (parsed.error) return null;
  const value = parsed.data;
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as ToolArgs) : null;
};

const resolveTool = async (tools: ToolNamespace, source: string, name: string): Promise<Result<ToolFn>> => {
  const entry = Object.hasOwn(tools, source) ? tools[source] : undefined;
  if (typeof entry === "function") return entry(name);
  const tool = entry && Object.hasOwn(entry, name) ? entry[name] : undefined;
  return tool ? ok(tool) : fail("TOOL_NOT_FOUND", SANDBOX_MESSAGES.missingTool(source, name));
};

const callTool = async (tools: ToolNamespace, source: string, name: string, argsText: string): Promise<string> => {
  const resolved = await attempt(() => resolveTool(tools, source, name), "TOOL_FAILED");
  const tool = resolved.error ? resolved : resolved.data;
  if (tool.error) return JSON.stringify(tool);
  const args = parseToolArgs(argsText);
  if (!args) return JSON.stringify(fail("INVALID_INPUT", SANDBOX_MESSAGES.invalidArgs));
  const called = await attempt(() => tool.data(args), "TOOL_FAILED");
  const serialized = attemptSync(() => JSON.stringify(called.error ? called : called.data), "TOOL_FAILED");
  return serialized.data ?? JSON.stringify(fail("TOOL_FAILED", SANDBOX_MESSAGES.invalidToolResult));
};

export const runInSandbox = async (
  code: string,
  tools: ToolNamespace,
  limits: SandboxLimits,
): Promise<Result<ExecuteOutput>> => {
  let worker: Worker | undefined;
  let killTimer: ReturnType<typeof setTimeout> | undefined;
  try {
    const source = `${code}`;
    const manifest: SandboxManifest = Object.fromEntries(
      Object.entries(tools).map(([name, entry]) => [name, typeof entry === "function" ? null : Object.keys(entry)]),
    );
    const running = takeWorker();
    worker = running;
    const outcome = Promise.withResolvers<SandboxOutcome>();
    const send = (message: SandboxToWorker) => running.postMessage(message);
    running.onmessage = (event: MessageEvent<SandboxToHost>) => {
      const message = event.data;
      if (message.type === "done") return outcome.resolve({ result: message.result, healthy: message.healthy });
      callTool(tools, message.source, message.name, message.args).then((text) => {
        if (worker === running) send({ type: "reply", id: message.id, text });
      });
    };
    running.onerror = (event) => {
      event.preventDefault();
      outcome.resolve({ result: fail("EXECUTE_FAILED", event.message || "sandbox falhou"), healthy: false });
    };
    killTimer = setTimeout(
      () => outcome.resolve({ result: fail("EXECUTE_FAILED", SANDBOX_MESSAGES.wall(limits)), healthy: false }),
      limits.wallMs + SANDBOX_KILL_GRACE_MS,
    );
    send({ type: "run", code: source, manifest, limits });
    const { result, healthy } = await outcome.promise;
    worker = undefined;
    if (healthy) releaseWorker(running);
    else running.terminate();
    return result;
  } catch (error) {
    worker?.terminate();
    return fail("EXECUTE_FAILED", errorMessage(error));
  } finally {
    clearTimeout(killTimer);
  }
};
