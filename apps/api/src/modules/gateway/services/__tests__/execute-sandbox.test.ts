import { describe, expect, spyOn, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { fail, ok } from "@runelay/shared";
import { EXECUTE_LIMITS, SANDBOX_MESSAGES } from "@/modules/gateway/constants/sandbox.constants";
import { findWorker, runInSandbox } from "@/modules/gateway/sandbox/run-in-sandbox";
import type { ToolNamespace } from "@/modules/gateway/types/gateway.types";
import type { SandboxLimits } from "@/modules/gateway/types/sandbox.types";

const limits: SandboxLimits = { ...EXECUTE_LIMITS, cpuMs: 300, wallMs: 2_000 };

const calls: string[] = [];

const tools: ToolNamespace = {
  github: {
    get_user: async (args) => {
      calls.push(`github.get_user ${JSON.stringify(args)}`);
      return ok({ login: String(args?.login ?? "anon"), id: 7 });
    },
    broken: async () => fail("TOOL_FAILED", "upstream down"),
  },
  linear: {
    create_issue: async (args) => {
      calls.push(`linear.create_issue ${JSON.stringify(args)}`);
      return ok({ title: args?.title, assignee: args?.assignee });
    },
  },
};

const run = (code: string, overrides: Partial<SandboxLimits> = {}) =>
  runInSandbox(code, tools, { ...limits, ...overrides });

describe("runInSandbox", () => {
  test("returns a value", async () => {
    const result = await run("return { sum: 1 + 2, list: [1, 'a', null] };");
    expect(result).toEqual({ data: { result: { sum: 3, list: [1, "a", null] }, logs: [] }, error: null });
  });

  test("returns undefined when nothing is returned", async () => {
    const result = await run("const a = 1;");
    expect(result.error).toBeNull();
    expect(result.data?.result).toBeUndefined();
  });

  test("chains two awaited tool calls", async () => {
    const result = await run(`
      const user = await tools.github.get_user({ login: "octo" });
      const issue = await tools.linear.create_issue({ title: "hi", assignee: user.data.login });
      return issue;
    `);
    expect(result.data?.result).toEqual({ data: { title: "hi", assignee: "octo" }, error: null });
  });

  test("runs tool calls with Promise.all", async () => {
    const ready = Promise.withResolvers<void>();
    let started = 0;
    const parallel: ToolNamespace = {
      linear: {
        create_issue: async (args) => {
          if (++started === 3) ready.resolve();
          await ready.promise;
          return ok({ title: args?.title });
        },
      },
    };
    const result = await runInSandbox(
      `const results = await Promise.all([
        tools.linear.create_issue({ title: "a" }),
        tools.linear.create_issue({ title: "b" }),
        tools.linear.create_issue({ title: "c" }),
      ]);
      return results.map((item) => item.data.title);`,
      parallel,
      limits,
    );
    expect(result.data?.result).toEqual(["a", "b", "c"]);
  });

  test("passes tool errors through as data", async () => {
    const result = await run("return await tools.github.broken();");
    expect(result.data?.result).toMatchObject({ data: null, error: { code: "TOOL_FAILED", message: "upstream down" } });
  });

  test("rejects non object tool args without calling the tool", async () => {
    calls.length = 0;
    const result = await run("return await tools.github.get_user([1, 2]);");
    expect(result.data?.result).toMatchObject({ error: { code: "INVALID_INPUT" } });
    expect(calls).toEqual([]);
  });

  test("captures console.log and console.error", async () => {
    const result = await run(`console.log("hello", { a: 1 }, 2); console.error("bad"); return null;`);
    expect(result.data?.logs).toEqual(['hello {"a":1} 2', "bad"]);
  });

  test("blocks the constructor escape to process", async () => {
    const result = await run(`return this.constructor.constructor("return typeof process")();`);
    expect(result.data?.result ?? result.error?.message).not.toBe("object");
    const direct = await run(`return this.constructor.constructor("return process")();`);
    expect(direct.error?.code).toBe("EXECUTE_FAILED");
    expect(direct.error?.message).toContain("process");
  });

  test("exposes no host globals", async () => {
    const result = await run(`
      return [typeof globalThis.process, typeof require, typeof fetch, typeof setTimeout, typeof Bun, typeof module];
    `);
    expect(result.data?.result).toEqual(["undefined", "undefined", "undefined", "undefined", "undefined", "undefined"]);
  });

  test("dynamic import fails", async () => {
    const result = await run(`return await import("node:fs");`);
    expect(result.error?.code).toBe("EXECUTE_FAILED");
  });

  test("tools reach no host object", async () => {
    const result = await run(`
      const fn = tools.github.get_user;
      const escaped = await fn.constructor("return typeof process")();
      return [escaped, Object.isFrozen(tools), typeof console.log.constructor("return this")().process];
    `);
    expect(result.data?.result).toEqual(["undefined", true, "undefined"]);
  });

  test("interrupts an infinite loop within the cpu deadline", async () => {
    const startedAt = performance.now();
    const result = await run("while (true) {}");
    expect(result.error?.code).toBe("EXECUTE_FAILED");
    expect(result.error?.message).toContain("processamento");
    expect(performance.now() - startedAt).toBeLessThan(limits.cpuMs + 500);
  });

  test("interrupts an infinite loop after an awaited tool call", async () => {
    const result = await run("await tools.github.get_user({}); for (;;) {}");
    expect(result.error?.message).toContain("processamento");
  });

  test("enforces the memory limit across allocations", async () => {
    const memoryBytes = 16 * 1024 * 1024;
    const allocate =
      "const chunks = Array.from({ length: 5 }, () => new ArrayBuffer(4 * 1024 * 1024)); return chunks.length;";
    expect((await run(allocate)).data?.result).toBe(5);
    const result = await run(allocate, { memoryBytes });
    expect(result.error?.code).toBe("EXECUTE_FAILED");
    expect(result.error?.message).toBe(SANDBOX_MESSAGES.memory({ ...limits, memoryBytes }));
    expect((await run("return 42;")).data?.result).toBe(42);
  });

  test("allows allocations close to the memory limit and rejects those above it", async () => {
    const allocate = (count: number, mebibytes: number) =>
      `const chunks = Array.from({ length: ${count} }, () => new ArrayBuffer(${mebibytes * 1024 * 1024})); return chunks.length;`;
    const at = (mebibytes: number) => ({ memoryBytes: mebibytes * 1024 * 1024 });
    expect((await run(allocate(8, 3.75), at(32))).data?.result).toBe(8);
    expect((await run(allocate(1, 31.75), at(32))).data?.result).toBe(1);
    for (const [size, budget] of [
      [33, 32],
      [20, 16],
    ] as const) {
      const result = await run(allocate(1, size), at(budget));
      expect(result.error?.code).toBe("EXECUTE_FAILED");
      expect(result.error?.message).toBe(SANDBOX_MESSAGES.memory({ ...limits, ...at(budget) }));
    }
  });

  test("returns a connector result that grows the wasm memory", async () => {
    const data = "x".repeat(6_000_000);
    const result = await runInSandbox(
      "return (await c.big()).data;",
      { c: { big: async () => ok(data) } },
      EXECUTE_LIMITS,
    );
    expect(result.error).toBeNull();
    expect(result.data?.result === data).toBe(true);
  });

  test("reports the memory limit for connector results above it and keeps working", async () => {
    for (const size of [12_000_000, 40_000_000]) {
      const big: ToolNamespace = { c: { big: async () => ok("x".repeat(size)) } };
      const result = await runInSandbox("return (await c.big()).data.length;", big, EXECUTE_LIMITS);
      expect(result.error).toMatchObject({ code: "EXECUTE_FAILED", message: SANDBOX_MESSAGES.memory(EXECUTE_LIMITS) });
      expect((await run("return 42;")).data?.result).toBe(42);
    }
  });

  test("refuses small allocations that add up past the limit after a tool call", async () => {
    const result = await runInSandbox(
      "await tools.github.get_user({}); return Array.from({ length: 40000 }, () => new ArrayBuffer(1024)).length;",
      tools,
      EXECUTE_LIMITS,
    );
    expect(result.error?.message).toBe(SANDBOX_MESSAGES.memory(EXECUTE_LIMITS));
    expect((await run("return 42;")).data?.result).toBe(42);
  });

  test("keeps every tool call when the wasm memory grows while they are created", async () => {
    for (const mebibytes of [8, 9, 10, 11, 12]) {
      const result = await run(
        `const kept = Array.from({ length: ${mebibytes * 990} }, (_, index) => "x".repeat(1000) + index);
        const calls = Array.from({ length: 3000 }, () => tools.github.get_user({}));
        return (await Promise.all(calls)).filter(({ data }) => data.id === 7).length;`,
        EXECUTE_LIMITS,
      );
      expect(result.error).toBeNull();
      expect(result.data?.result).toBe(3000);
    }
  });

  test("keeps a thrown null as it is while memory is available", async () => {
    expect((await run("throw null;")).error?.message).toBe("null");
  });

  test("drops a worker that reports a crashed teardown", async () => {
    const crashed = fail("EXECUTE_FAILED", "original error");
    const terminate = spyOn(Worker.prototype, "terminate");
    const postMessage = spyOn(Worker.prototype, "postMessage").mockImplementationOnce(function (this: Worker) {
      this.onmessage?.(new MessageEvent("message", { data: { type: "done", result: crashed, healthy: false } }));
    });
    try {
      expect(await run("return 1;")).toEqual(crashed);
      expect(terminate).toHaveBeenCalledTimes(1);
      expect((await run("return 42;")).data?.result).toBe(42);
      expect(terminate).toHaveBeenCalledTimes(1);
    } finally {
      terminate.mockRestore();
      postMessage.mockRestore();
    }
  });

  test("stops deep recursion at the stack limit", async () => {
    const result = await run("const f = (n) => f(n + 1) + 1; return f(0);");
    expect(result.error?.code).toBe("EXECUTE_FAILED");
    expect(result.error?.message).toContain("stack");
  });

  test("returns a thrown error as EXECUTE_FAILED", async () => {
    const result = await run(`throw new TypeError("deu ruim");`);
    expect(result).toMatchObject({ data: null, error: { code: "EXECUTE_FAILED", message: "TypeError: deu ruim" } });
  });

  test("returns a syntax error as EXECUTE_FAILED", async () => {
    const result = await run("return (;");
    expect(result.error?.code).toBe("EXECUTE_FAILED");
    expect(result.error?.message).toContain("SyntaxError");
  });

  test("fails fast when awaiting a promise that never settles", async () => {
    const result = await run("await new Promise(() => {});");
    expect(result.error?.message).toContain("nunca resolve");
  });

  test("enforces the wall clock deadline while waiting on tools", async () => {
    const slow: ToolNamespace = { slow: { wait: () => new Promise(() => {}) } };
    const result = await runInSandbox("await tools.slow.wait();", slow, { ...limits, wallMs: 200 });
    expect(result.error?.message).toContain("execute passou de 0.2s");
  });

  test("describes a thrown primitive and a message-only object", async () => {
    const primitive = await run("}); throw 42; (() => {");
    expect(primitive.error).toMatchObject({ code: "EXECUTE_FAILED", message: "42" });
    const object = await run("}); throw { message: 'plain' }; (() => {");
    expect(object.error?.message).toBe("Error: plain");
  });

  test("returns a host failure inside a slice as EXECUTE_FAILED", async () => {
    const code = {
      toString: () => {
        throw new Error("host boom");
      },
    } as unknown as string;
    const result = await runInSandbox(code, tools, limits);
    expect(result.error).toMatchObject({ code: "EXECUTE_FAILED", message: "host boom" });
  });

  test("returns a host failure outside a slice as EXECUTE_FAILED", async () => {
    const broken = { broken: null } as unknown as ToolNamespace;
    const result = await runInSandbox("return 1;", broken, limits);
    expect(result.error?.code).toBe("EXECUTE_FAILED");
  });

  test("reports a missing tool and a tool result that is not JSON", async () => {
    const odd: ToolNamespace = { odd: { bigint: async () => ok(1n) } };
    Object.defineProperty(odd.odd, "gone", { enumerable: true, get: () => undefined });
    const result = await runInSandbox("return [await tools.odd.gone(), await tools.odd.bigint()];", odd, limits);
    expect(result.data?.result).toMatchObject([
      { error: { code: "TOOL_NOT_FOUND", message: "a tool odd.gone não existe" } },
      { error: { code: "TOOL_FAILED", message: "a resposta da tool não é JSON" } },
    ]);
  });

  test("exposes namespaces as sanitized globals without overwriting existing ones", async () => {
    const named: ToolNamespace = {
      "my-source": { "list-items": async () => ok("listed"), valid_name: async () => ok("valid") },
      "9lives": { ping: async () => ok("pong") },
      console: { hijack: async () => ok("nope") },
      tools: { hijack: async () => ok("nope") },
    };
    const result = await runInSandbox(
      `return [
        (await my_source.list_items()).data,
        (await tools["my-source"]["list-items"]()).data,
        (await my_source.valid_name()).data,
        (await _9lives.ping()).data,
        my_source === tools.my_source,
        typeof console.log,
        typeof tools.console.hijack,
        typeof tools.tools.hijack,
      ];`,
      named,
      limits,
    );
    expect(result.data?.result).toEqual([
      "listed",
      "listed",
      "valid",
      "pong",
      true,
      "function",
      "function",
      "function",
    ]);
  });

  test("resolves lazy namespaces on the first call", async () => {
    const resolved: string[] = [];
    const lazy: ToolNamespace = {
      gmail: async (name) => {
        resolved.push(name);
        return name === "missing" ? fail("TOOL_NOT_FOUND", "gone") : ok(async (args) => ok({ name, args }));
      },
    };
    const result = await runInSandbox(
      `const sent = await gmail.send_email({ to: "a" });
      const missing = await tools.gmail.missing();
      return [sent.data, missing.error.code, typeof gmail.then, Object.keys(gmail)];`,
      lazy,
      limits,
    );
    expect(result.data?.result).toEqual([{ name: "send_email", args: { to: "a" } }, "TOOL_NOT_FOUND", "undefined", []]);
    expect(resolved).toEqual(["send_email", "missing"]);
  });
});

describe("sandbox host", () => {
  const bundle = (worker: string | null) => {
    const root = mkdtempSync(join(tmpdir(), "runelay-bundle-"));
    if (worker) {
      mkdirSync(dirname(join(root, worker)), { recursive: true });
      writeFileSync(join(root, worker), "");
    }
    return { root, entry: pathToFileURL(join(root, "runelay-server")).href };
  };

  test("formats the limit messages from the limits in use", () => {
    expect(SANDBOX_MESSAGES.cpu(limits)).toBe("o código passou de 0.3s de processamento");
    expect(SANDBOX_MESSAGES.wall(limits)).toBe("execute passou de 2s");
    expect(SANDBOX_MESSAGES.memory({ ...limits, memoryBytes: 64 * 1024 * 1024 })).toBe(
      "o código passou do limite de 64 MB de memória",
    );
  });

  test("finds the worker beside the host, inside a compiled bundle, or reports it missing", () => {
    expect(fileURLToPath(findWorker())).toEndWith(join("sandbox", "sandbox.worker.ts"));
    for (const worker of [
      "apps/api/src/modules/gateway/sandbox/sandbox.worker.js",
      "modules/gateway/sandbox/sandbox.worker.js",
    ]) {
      const { root, entry } = bundle(worker);
      expect(fileURLToPath(findWorker(entry))).toBe(join(root, worker));
    }
    expect(() => findWorker(bundle(null).entry)).toThrow(SANDBOX_MESSAGES.workerMissing);
  });

  test("the host gives up on a worker that does not answer in time", async () => {
    const timer = spyOn(globalThis, "setTimeout").mockImplementation(((callback: () => void) => {
      queueMicrotask(callback);
      return 0;
    }) as unknown as typeof setTimeout);
    try {
      const result = await run("return 1;");
      expect(result.error?.message).toBe(SANDBOX_MESSAGES.wall(limits));
    } finally {
      timer.mockRestore();
    }
    expect((await run("return 2;")).data?.result).toBe(2);
  });
});
