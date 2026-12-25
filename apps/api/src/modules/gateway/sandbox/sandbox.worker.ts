import wasmPath from "@jitl/quickjs-wasmfile-release-sync/wasm" with { type: "file" };
import { attemptSync, errorMessage, fail, ok, type Result } from "@runelay/shared";
import {
  newQuickJSWASMModule,
  newVariant,
  type QuickJSDeferredPromise,
  type QuickJSHandle,
  type QuickJSSyncVariant,
  RELEASE_SYNC,
} from "quickjs-emscripten";
import {
  SANDBOX_FILENAME,
  SANDBOX_MESSAGES,
  SANDBOX_PRELUDE,
  SANDBOX_RUNNER,
} from "@/modules/gateway/constants/sandbox.constants";
import type { ExecuteOutput } from "@/modules/gateway/types/gateway.types";
import type {
  SandboxLimits,
  SandboxManifest,
  SandboxOutcome,
  SandboxStop,
  SandboxToHost,
  SandboxToWorker,
} from "@/modules/gateway/types/sandbox.types";

declare const self: Worker;

const WASM_PAGE_BYTES = 64 * 1024;
const QUICKJS_INITIAL_PAGES = 256;
const WASM_OVERHEAD_BYTES = 5 * 1024 * 1024;
const WASM_HEADROOM_BYTES = 256 * 1024;
const UNDESCRIBED_ERRORS = ["null", "Error: "];

let quickjsModule: Promise<WebAssembly.Module> | undefined;

const compileQuickJS = () => {
  quickjsModule ??= Bun.file(wasmPath)
    .arrayBuffer()
    .then((bytes) => WebAssembly.compile(bytes));
  return quickjsModule;
};

const CHECKED_VARIANT: QuickJSSyncVariant = {
  ...RELEASE_SYNC,
  importModuleLoader: async () => {
    const imported = await RELEASE_SYNC.importModuleLoader();
    const unwrapped = typeof imported === "function" ? imported : imported.default;
    const load = typeof unwrapped === "function" ? unwrapped : unwrapped.default;
    return async (options) => {
      const module = await load(options);
      const malloc = module._malloc;
      module._malloc = (size) => {
        const headroom = malloc(size + WASM_HEADROOM_BYTES);
        if (headroom !== 0) module._free(headroom);
        const pointer = malloc(size);
        if (pointer === 0) throw new Error("out of memory");
        return pointer;
      };
      return module;
    };
  },
};

const describeGuestError = (value: unknown) => {
  if (typeof value === "object" && value !== null && "message" in value) {
    const name = "name" in value ? String(value.name) : "Error";
    return `${name}: ${String(value.message)}`;
  }
  return String(value);
};

const replies = new Map<number, (text: string) => void>();
let nextCallId = 0;

const post = (message: SandboxToHost) => self.postMessage(message);

const callHost = (source: string, name: string, args: string) => {
  nextCallId += 1;
  const id = nextCallId;
  const reply = Promise.withResolvers<string>();
  replies.set(id, reply.resolve);
  post({ type: "call", id, source, name, args });
  return reply.promise;
};

const evaluate = async (code: string, manifest: SandboxManifest, limits: SandboxLimits): Promise<SandboxOutcome> => {
  const wasmMemory = new WebAssembly.Memory({
    initial: QUICKJS_INITIAL_PAGES,
    maximum: Math.max(QUICKJS_INITIAL_PAGES, Math.ceil((limits.memoryBytes + WASM_OVERHEAD_BYTES) / WASM_PAGE_BYTES)),
  });
  const quickjs = await newQuickJSWASMModule(newVariant(CHECKED_VARIANT, { wasmModule: compileQuickJS, wasmMemory }));
  const runtime = quickjs.newRuntime();
  const context = runtime.newContext();
  runtime.newContext = () => context;
  const startedAt = performance.now();
  const logs: string[] = [];
  const pending = new Set<QuickJSDeferredPromise>();
  const outcome = Promise.withResolvers<Result<ExecuteOutput>>();
  let logChars = 0;
  let cpuUsedMs = 0;
  let sliceStartedAt: number | null = null;
  let stop: SandboxStop | null = null;
  let finished = false;
  let crashed = false;

  const finish = (result: Result<ExecuteOutput>) => {
    if (finished) return;
    finished = true;
    outcome.resolve(result);
  };

  const describeFailure = (message: string) => {
    const exhausted = UNDESCRIBED_ERRORS.includes(message) && wasmMemory.buffer.byteLength > limits.memoryBytes;
    if (stop === "cpu") return SANDBOX_MESSAGES.cpu(limits);
    if (stop === "wall") return SANDBOX_MESSAGES.wall(limits);
    if (exhausted || /out of memory|out of bounds memory access/i.test(message)) return SANDBOX_MESSAGES.memory(limits);
    return message;
  };

  const failWith = (message: string) => finish(fail("EXECUTE_FAILED", describeFailure(message)));

  const failFromGuest = (handle: QuickJSHandle) => {
    const value = context.dump(handle);
    handle.dispose();
    failWith(describeGuestError(value));
  };

  const runSlice = (slice: () => void) => {
    if (finished) return;
    sliceStartedAt = performance.now();
    try {
      slice();
    } catch (error) {
      crashed = true;
      failWith(errorMessage(error));
    } finally {
      cpuUsedMs += performance.now() - sliceStartedAt;
      sliceStartedAt = null;
    }
  };

  const drain = () => {
    runSlice(() => {
      const jobs = runtime.executePendingJobs();
      if (jobs.error) failFromGuest(jobs.error);
    });
    if (!finished && pending.size === 0) failWith(SANDBOX_MESSAGES.stalled);
  };

  const invoke = (source: string, args: QuickJSHandle[]) => {
    const evaluated = context.evalCode(source, SANDBOX_FILENAME);
    if (evaluated.error) return failFromGuest(evaluated.error);
    const called = evaluated.value.consume((fn) => context.callFunction(fn, context.undefined, args));
    if (called.error) return failFromGuest(called.error);
    called.value.dispose();
  };

  runtime.setMemoryLimit(limits.memoryBytes);
  runtime.setMaxStackSize(limits.maxStackBytes);
  runtime.setInterruptHandler(() => {
    const now = performance.now();
    if (now - startedAt > limits.wallMs) stop = "wall";
    else if (sliceStartedAt !== null && cpuUsedMs + now - sliceStartedAt > limits.cpuMs) stop = "cpu";
    return stop !== null;
  });

  let wallTimer: ReturnType<typeof setTimeout> | undefined;
  const hostHandles: QuickJSHandle[] = [];
  let result: Result<ExecuteOutput>;
  try {
    const callHandle = context.newFunction("call", (sourceHandle, nameHandle, argsHandle) => {
      const source = context.getString(sourceHandle);
      const name = context.getString(nameHandle);
      const argsText = context.getString(argsHandle);
      const deferred = context.newPromise();
      pending.add(deferred);
      callHost(source, name, argsText).then((text) => {
        pending.delete(deferred);
        if (finished) return deferred.dispose();
        runSlice(() => {
          const value = context.newString(text);
          deferred.resolve(value);
          value.dispose();
        });
        drain();
      });
      return deferred.handle;
    });

    const logHandle = context.newFunction("log", (textHandle) => {
      if (logChars >= limits.maxLogChars) return;
      const text = context.getString(textHandle).slice(0, limits.maxLogChars - logChars);
      logChars += text.length;
      logs.push(text);
    });

    const doneHandle = context.newFunction("done", (valueHandle) => {
      if (context.typeof(valueHandle) !== "string") return finish(ok({ result: undefined, logs }));
      const parsed = attemptSync(() => JSON.parse(context.getString(valueHandle)) as unknown, "EXECUTE_FAILED");
      if (parsed.error) return failWith(SANDBOX_MESSAGES.invalidResult);
      finish(ok({ result: parsed.data, logs }));
    });

    const failedHandle = context.newFunction("failed", (messageHandle) => failWith(context.getString(messageHandle)));
    hostHandles.push(callHandle, logHandle, doneHandle, failedHandle);

    const manifestHandle = context.newString(JSON.stringify(manifest));

    hostHandles.push(manifestHandle);
    runSlice(() => {
      invoke(SANDBOX_PRELUDE, [callHandle, logHandle, manifestHandle]);
      if (finished) return;
      const compiled = context.evalCode(`(async () => {\n${code}\n})`, SANDBOX_FILENAME);
      if (compiled.error) return failFromGuest(compiled.error);
      compiled.value.consume((run) => invoke(SANDBOX_RUNNER, [run, doneHandle, failedHandle]));
    });
    for (const handle of hostHandles) handle.dispose();
    drain();

    wallTimer = setTimeout(
      () => failWith(SANDBOX_MESSAGES.wall(limits)),
      Math.max(0, limits.wallMs - (performance.now() - startedAt)),
    );
    result = await outcome.promise;
  } catch (error) {
    crashed = true;
    result = fail("EXECUTE_FAILED", describeFailure(errorMessage(error)));
  }
  finished = true;
  clearTimeout(wallTimer);
  const teardown = attemptSync(() => {
    for (const handle of hostHandles) if (handle.alive) handle.dispose();
    for (const deferred of pending) deferred.dispose();
    pending.clear();
    if (context.alive) context.dispose();
    if (runtime.alive) runtime.dispose();
  }, "EXECUTE_FAILED");
  if (!teardown.error) return { result, healthy: !crashed };
  return { result: result.error ? result : teardown, healthy: false };
};

self.onmessage = (event: MessageEvent<SandboxToWorker>) => {
  const message = event.data;
  if (message.type === "reply") {
    const resolve = replies.get(message.id);
    replies.delete(message.id);
    resolve?.(message.text);
    return;
  }
  replies.clear();
  evaluate(message.code, message.manifest, message.limits).then(
    (outcome) => post({ type: "done", ...outcome }),
    (error) => post({ type: "done", result: fail("EXECUTE_FAILED", errorMessage(error)), healthy: false }),
  );
};
