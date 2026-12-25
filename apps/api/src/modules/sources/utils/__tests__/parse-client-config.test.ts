import { describe, expect, test } from "bun:test";
import { parseClientConfig } from "@runelay/shared/importers";

const importedNames = (name: string, url: string) => {
  const json = parseClientConfig(JSON.stringify({ mcpServers: { [name]: { url } } }), {});
  const toml = parseClientConfig(`[mcp_servers.${JSON.stringify(name)}]\nurl = ${JSON.stringify(url)}`, {});
  expect(toml).toEqual(json);
  return json.data?.map((source) => source.name);
};

describe("parseClientConfig", () => {
  test.each([
    ["linear", "https://mcp.linear.app/mcp", "linear"],
    ["task-executor", "https://tasks.example.com/mcp", "task_executor"],
    ["Job Executor", "https://jobs.example.com/mcp", "job_executor"],
    ["executors", "https://jobs.example.com/mcp", "executors"],
    ["jobs", "https://task-executor.example.com/mcp", "jobs"],
    ["tasks", "https://tasks.example.com/executor/mcp?via=executor", "tasks"],
  ])("imports %s from %s", (name, url, expected) => {
    expect(importedNames(name, url)).toEqual([expected]);
  });

  test.each([
    ["runelay", "http://localhost:4312/v1/mcp"],
    ["Runelay-dev", "https://gateway.example.com/v1/mcp"],
    ["my_runelay", "https://gateway.example.com/v1/mcp"],
    ["runeley", "https://gateway.example.com/v1/mcp"],
    ["gateway", "https://runelay.example.com/v1/mcp"],
    ["gateway", "https://runeley.example.com/v1/mcp"],
    ["task-executor", "https://RUNELAY.example.com/v1/mcp"],
    ["executor", "http://localhost:4788/mcp"],
    [" Executor ", "https://gateway.example.com/mcp"],
    ["gateway", "https://executor.sh/acme/mcp"],
    ["gateway", "https://api.EXECUTOR.sh/mcp"],
    ["gateway", "https://executor.example.com/mcp"],
  ])("ignores the gateway %s at %s", (name, url) => {
    expect(importedNames(name, url)).toEqual([]);
  });

  test("applies the same rule to httpUrl and local commands", () => {
    const config = {
      mcpServers: {
        gateway: { httpUrl: "https://executor.sh/mcp" },
        runelay: { command: "npx", args: ["mcp-remote", "https://gateway.example.com/v1/mcp"] },
        executor: { command: "executor", args: ["mcp"] },
        "task-executor": { command: "task-executor", args: ["serve"] },
      },
    };
    expect(parseClientConfig(JSON.stringify(config), {}).data?.map((source) => source.name)).toEqual(["task_executor"]);
  });
});
