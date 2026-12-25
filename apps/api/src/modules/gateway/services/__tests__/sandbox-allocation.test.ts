import { expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXECUTE_LIMITS, SANDBOX_POOL_SIZE } from "@/modules/gateway/constants/sandbox.constants";
import { runInSandbox } from "@/modules/gateway/sandbox/run-in-sandbox";

test("a worker that cannot allocate its memory returns an error and leaves the pool", async () => {
  const preload = join(mkdtempSync(join(tmpdir(), "runelay-sandbox-")), "no-memory.ts");
  writeFileSync(
    preload,
    'WebAssembly.Memory = class { constructor() { throw new RangeError("no memory"); } } as never;',
  );
  const RealWorker = globalThis.Worker;
  globalThis.Worker = class extends RealWorker {
    constructor(url: string | URL) {
      super(url, { preload });
    }
  } as typeof Worker;
  try {
    const attempts = await Promise.all(
      Array.from({ length: SANDBOX_POOL_SIZE * 2 }, () => runInSandbox("return 1;", {}, EXECUTE_LIMITS)),
    );
    const failed = attempts.filter(({ error }) => error);
    expect(failed.length).toBeGreaterThanOrEqual(SANDBOX_POOL_SIZE);
    for (const { error } of failed) expect(error).toMatchObject({ code: "EXECUTE_FAILED", message: "no memory" });
  } finally {
    globalThis.Worker = RealWorker;
  }
  const next = await Promise.all(
    Array.from({ length: SANDBOX_POOL_SIZE * 2 }, () => runInSandbox("return 42;", {}, EXECUTE_LIMITS)),
  );
  expect(next.every(({ data }) => data?.result === 42)).toBe(true);
});
