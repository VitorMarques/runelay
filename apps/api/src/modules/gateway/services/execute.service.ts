import { fail, ok, type Result } from "@runelay/shared";
import { listSourceTools } from "@/modules/connectors/services/connection.service";
import type { Tool } from "@/modules/connectors/types/connector.types";
import { CODEMODE_MESSAGES } from "@/modules/gateway/constants/codemode.constants";
import { EXECUTE_LIMITS } from "@/modules/gateway/constants/sandbox.constants";
import { runInSandbox } from "@/modules/gateway/sandbox/run-in-sandbox";
import { codemodeNamespace, connectorSources } from "@/modules/gateway/services/codemode.service";
import { acquireExecuteSlot } from "@/modules/gateway/services/gateway-limits";
import { runelayNamespace } from "@/modules/gateway/services/runelay-namespace";
import { callTrackedTool } from "@/modules/gateway/services/tool-call.service";
import type { ExecuteOutput, GatewayCaller, LazyToolSet, ToolNamespace } from "@/modules/gateway/types/gateway.types";
import { toIdentifier } from "@/modules/gateway/utils/schema-to-typescript";
import { listEnabledSources } from "@/modules/sources/repositories/source.repository";

export const runCode = async (
  caller: GatewayCaller,
  code: string,
  { allowWrites = false }: { allowWrites?: boolean } = {},
): Promise<Result<ExecuteOutput>> => {
  const slot = acquireExecuteSlot(caller.organizationId);
  if (slot.error) return slot;
  try {
    return await runCodeInSlot(caller, code, allowWrites);
  } finally {
    slot.data();
  }
};

const runCodeInSlot = async (
  caller: GatewayCaller,
  code: string,
  allowWrites: boolean,
): Promise<Result<ExecuteOutput>> => {
  const { organizationId, viewerId } = caller;
  const listed = listEnabledSources(organizationId, viewerId);
  if (listed.error) return listed;
  const sources = connectorSources(listed.data);
  const loaded = new Map<string, Promise<Result<Tool[]>>>();
  const toolsOf = (name: string) => {
    const tools = loaded.get(name) ?? listSourceTools({ organizationId, name });
    loaded.set(name, tools);
    return tools;
  };

  const connector =
    (source: string): LazyToolSet =>
    async (name) => {
      const tools = await toolsOf(source);
      if (tools.error) return tools;
      const tool =
        tools.data.find((candidate) => candidate.name === name) ??
        tools.data.find((candidate) => toIdentifier(candidate.name) === name);
      if (!tool) return fail("TOOL_NOT_FOUND", CODEMODE_MESSAGES.missingTool(source, name));
      if (!allowWrites && tool.readOnly !== true) {
        return fail("FORBIDDEN", CODEMODE_MESSAGES.writeNeedsApproval(source, tool.name));
      }
      return ok((args = {}) => callTrackedTool(caller, tool, args));
    };

  const namespace: ToolNamespace = {
    runelay: runelayNamespace(caller, { allowWrites }),
    codemode: codemodeNamespace(caller, { sources, toolsOf }),
    ...Object.fromEntries(sources.map(({ name }) => [name, connector(name)])),
  };

  return runInSandbox(code, namespace, EXECUTE_LIMITS);
};
