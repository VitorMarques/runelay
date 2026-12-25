import { ok } from "@runelay/shared";
import { EXECUTE_LIMITS } from "@/modules/gateway/constants/sandbox.constants";
import { runInSandbox } from "@/modules/gateway/sandbox/run-in-sandbox";
import type { ToolNamespace } from "@/modules/gateway/types/gateway.types";

const RUNS = 20;

const tools: ToolNamespace = { github: { get_user: async () => ok({ login: "anon", id: 7 }) } };

const run = async (code: string) => {
  const result = await runInSandbox(code, tools, EXECUTE_LIMITS);
  if (result.error) throw new Error(result.error.message);
};

await run("return 1;");
const startedAt = performance.now();
for (let index = 0; index < RUNS; index++) await run("return await tools.github.get_user({});");
console.info(`sandbox run: ${((performance.now() - startedAt) / RUNS).toFixed(2)}ms`);
process.exit(0);
