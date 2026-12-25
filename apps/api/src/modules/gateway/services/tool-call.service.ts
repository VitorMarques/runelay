import { ok, type Result } from "@runelay/shared";
import { recordToolCall } from "@/modules/activity/repositories/activity.repository";
import type { Tool, ToolArgs } from "@/modules/connectors/types/connector.types";
import type { GatewayCaller } from "@/modules/gateway/types/gateway.types";
import { ensurePermission } from "@/modules/organizations/services/permission.service";
import { checkToolPolicy } from "@/modules/policies/services/policy-gate.service";
import { lookupToolCache, settleToolCache } from "@/modules/tool-cache/services/tool-cache.service";

const runTool = async (caller: GatewayCaller, tool: Tool, args: ToolArgs) => {
  const lookup = lookupToolCache(caller, tool, args);
  if (lookup?.hit) return { result: ok(lookup.hit.value), cached: true };
  const result = await tool.call(args, { viewerId: caller.viewerId });
  settleToolCache(caller, tool, lookup, result);
  return { result, cached: false };
};

const authorizeCall = (caller: GatewayCaller, tool: Tool, args: ToolArgs) => {
  if (tool.readOnly !== true) {
    const allowed = ensurePermission(caller.organizationId, caller.viewerId, "connections.write");
    if (allowed.error) return allowed;
  }
  return checkToolPolicy(caller, tool.source, tool.name, args);
};

export const callTrackedTool = async (caller: GatewayCaller, tool: Tool, args: ToolArgs): Promise<Result<unknown>> => {
  const startedAt = performance.now();
  const gate = authorizeCall(caller, tool, args);
  const { result, cached } = gate.error ? { result: gate, cached: false } : await runTool(caller, tool, args);
  recordToolCall({
    organizationId: caller.organizationId,
    apiKeyId: caller.apiKeyId,
    callerUserId: caller.viewerId,
    source: tool.source,
    tool: tool.name,
    ok: !result.error,
    cached,
    durationMs: performance.now() - startedAt,
  });
  return result;
};
