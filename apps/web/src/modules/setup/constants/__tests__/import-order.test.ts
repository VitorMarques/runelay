/// <reference types="bun" />
import { expect, test } from "bun:test";

const snippets = "@/modules/api-keys/constants/client-snippets.constants";
const setup = "@/modules/setup/constants/setup.constants";

test.each([
  ["snippets first", [snippets, setup]],
  ["setup first", [setup, snippets]],
])("loads the constants in a fresh process with %s", (_name, order) => {
  const script = order.map((path) => `await import("${path}");`).join("");
  const { exitCode, stderr } = Bun.spawnSync([process.execPath, "-e", script], {
    cwd: `${import.meta.dir}/../../../../..`,
  });
  expect(stderr.toString()).toBe("");
  expect(exitCode).toBe(0);
});
