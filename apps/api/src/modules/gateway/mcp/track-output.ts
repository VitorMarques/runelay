import type { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { CallToolResult, JSONRPCMessage } from "@modelcontextprotocol/sdk/types.js";
import { recordAgentOutput } from "@/modules/activity/repositories/usage.repository";
import type { GatewayCaller } from "@/modules/gateway/types/gateway.types";

const toolOutputChars = (message: JSONRPCMessage): number | null => {
  if (!("result" in message) || !Array.isArray(message.result.content)) return null;
  const content = message.result.content as CallToolResult["content"];
  return content.reduce((total, part) => total + (part.type === "text" ? part.text.length : 0), 0);
};

export const trackOutput = (
  transport: WebStandardStreamableHTTPServerTransport,
  { organizationId, apiKeyId, viewerId }: GatewayCaller,
) => {
  const send = transport.send.bind(transport);
  transport.send = (message, options) => {
    const chars = toolOutputChars(message);
    if (chars !== null) recordAgentOutput({ organizationId, apiKeyId, userId: viewerId, chars });
    return send(message, options);
  };
};
