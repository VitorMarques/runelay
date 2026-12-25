import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { Hono } from "hono";
import { env } from "@/config/env";
import { requireOrganization } from "@/modules/auth/middlewares/authenticate";
import { MCP_BATCH_LIMIT, SANDBOX_MESSAGES } from "@/modules/gateway/constants/sandbox.constants";
import { createGatewayServer } from "@/modules/gateway/mcp/gateway.server";
import { trackOutput } from "@/modules/gateway/mcp/track-output";
import { consumeMessages, countMessages } from "@/modules/gateway/services/gateway-limits";
import { respondError } from "@/shared/http";
import type { AppEnv } from "@/shared/types/app.types";

export const gatewayRoutes = new Hono<AppEnv>()
  .post("/", requireOrganization, async (c) => {
    const messages = await countMessages(c.req.raw);
    if (messages > MCP_BATCH_LIMIT)
      return respondError(c, "INVALID_INPUT", SANDBOX_MESSAGES.batchTooLarge(MCP_BATCH_LIMIT));
    const limit = consumeMessages(
      c.var.apiKeyId ?? c.var.viewerId ?? c.var.organizationId,
      messages,
      env.RUNELAY_RATE_LIMIT_PER_MINUTE,
    );
    if (!limit.allowed) {
      c.header("retry-after", String(limit.retryAfter));
      return respondError(c, "RATE_LIMITED");
    }
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    const caller = { organizationId: c.var.organizationId, apiKeyId: c.var.apiKeyId, viewerId: c.var.viewerId };
    trackOutput(transport, caller);
    await createGatewayServer(caller).connect(transport);
    return transport.handleRequest(c.req.raw);
  })
  .all("/", requireOrganization, (c) => {
    c.header("Allow", "POST");
    return c.json({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed." }, id: null }, 405);
  });
