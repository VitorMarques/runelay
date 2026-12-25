import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import {
  contextSearchSchema,
  fail,
  memoryFolderToolSchema,
  memoryImportToolSchema,
  memoryListToolSchema,
  memorySlugSchema,
  memoryUpdateToolSchema,
  memoryWriteSchema,
  ok,
  skillFileSchema,
  skillSlugSchema,
  skillWriteSchema,
} from "@runelay/shared";
import { z } from "zod";
import { env } from "@/config/env";
import { RESERVED_SOURCES } from "@/modules/activity/constants/activity.constants";
import { recordToolCall, trackedItemOf } from "@/modules/activity/repositories/activity.repository";
import { findTool } from "@/modules/connectors/services/connection.service";
import { pinnedInstructions, searchContextWithBodies } from "@/modules/context/services/context.service";
import { EXECUTE_WRITE_INTRO } from "@/modules/gateway/constants/codemode.constants";
import {
  EXECUTE_CODE_MAX_CHARS,
  GATEWAY_INFO,
  GATEWAY_INSTRUCTIONS,
  GATEWAY_INSTRUCTIONS_MAX_CHARS,
  LEGACY_GATEWAY_INSTRUCTIONS,
  READ_MEMORY_BATCH_LIMIT,
  TOOL_DESCRIPTIONS,
} from "@/modules/gateway/constants/gateway.constants";
import { toToolResponse } from "@/modules/gateway/mcp/tool-response";
import { executeDescription } from "@/modules/gateway/services/codemode.service";
import { runCode } from "@/modules/gateway/services/execute.service";
import { permitted, permittedWrite, runelayNamespace } from "@/modules/gateway/services/runelay-namespace";
import { searchTools } from "@/modules/gateway/services/search.service";
import { callTrackedTool } from "@/modules/gateway/services/tool-call.service";
import type { GatewayCaller } from "@/modules/gateway/types/gateway.types";
import { findMemory, writeMemory } from "@/modules/memories/services/memory.service";
import { findSkill, findSkillFile, writeSkill, writeSkillFile } from "@/modules/skills/services/skill.service";
import { listSourceViews } from "@/modules/sources/services/source.service";
import { redactView } from "@/modules/sources/utils/redact-config";

const READ_ONLY = { readOnlyHint: true, openWorldHint: false } as const;

const DESTRUCTIVE = { readOnlyHint: false, destructiveHint: true, openWorldHint: false } as const;

const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const;

export const createGatewayServer = (caller: GatewayCaller) => {
  const { organizationId, viewerId } = caller;
  const codeMode = env.RUNELAY_ENABLE_EXECUTE;
  const lead = codeMode ? GATEWAY_INSTRUCTIONS : LEGACY_GATEWAY_INSTRUCTIONS;
  const server = new McpServer(GATEWAY_INFO);
  let instructions: string | undefined;
  Object.defineProperty(server.server, "_instructions", {
    get: () => {
      if (instructions === undefined) {
        const budget = GATEWAY_INSTRUCTIONS_MAX_CHARS - lead.length - 2;
        const pinned = pinnedInstructions(organizationId, budget, viewerId);
        instructions = [lead, pinned.data ?? ""].filter(Boolean).join("\n\n");
      }
      return instructions;
    },
  });

  if (codeMode) {
    let description: string | undefined;
    const describe = () => {
      description ??= executeDescription(caller);
      return description;
    };
    const codeSchema = z.string().max(EXECUTE_CODE_MAX_CHARS);
    const execute = server.registerTool(
      "execute",
      {
        inputSchema: { code: codeSchema },
        annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
      },
      async ({ code }) => toToolResponse(await runCode(caller, code)),
    );
    const executeWrite = server.registerTool(
      "execute_write",
      {
        inputSchema: { code: codeSchema },
        annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
      },
      async ({ code }) => toToolResponse(await runCode(caller, code, { allowWrites: true })),
    );
    Object.defineProperty(execute, "description", { get: describe });
    Object.defineProperty(executeWrite, "description", { get: () => `${EXECUTE_WRITE_INTRO}\n\n${describe()}` });
    return server;
  }

  const track = async (source: string, tool: string, run: () => CallToolResult | Promise<CallToolResult>) => {
    const itemBefore = trackedItemOf(organizationId, source, tool);
    const startedAt = performance.now();
    const response = await run();
    recordToolCall({
      organizationId,
      apiKeyId: caller.apiKeyId,
      callerUserId: viewerId,
      source,
      tool,
      itemBefore,
      ok: !response.isError,
      durationMs: performance.now() - startedAt,
    });
    return response;
  };

  server.registerTool(
    "list_connections",
    { description: TOOL_DESCRIPTIONS.listConnections, inputSchema: {}, annotations: READ_ONLY },
    () =>
      track(RESERVED_SOURCES.runelay, "list_connections", () => {
        const views = listSourceViews(organizationId, undefined, viewerId);
        return toToolResponse(views.error ? views : ok(views.data.map(redactView)));
      }),
  );

  server.registerTool(
    "search_tools",
    {
      description: TOOL_DESCRIPTIONS.searchTools,
      inputSchema: {
        query: z.string().optional(),
        source: z.string().optional(),
        limit: z.number().int().positive().optional(),
      },
      annotations: READ_ONLY,
    },
    (input) =>
      track(RESERVED_SOURCES.runelay, "search_tools", async () =>
        toToolResponse(await searchTools(organizationId, input, viewerId)),
      ),
  );

  server.registerTool(
    "call_tool",
    {
      description: TOOL_DESCRIPTIONS.callTool,
      inputSchema: { name: z.string(), args: z.record(z.string(), z.unknown()).optional() },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
    },
    async ({ name, args }) => {
      const tool = await findTool(organizationId, name, viewerId);
      if (tool.error) return toToolResponse(tool);
      return toToolResponse(await callTrackedTool(caller, tool.data, args ?? {}));
    },
  );

  server.registerTool(
    "search_context",
    { description: TOOL_DESCRIPTIONS.searchContext, inputSchema: contextSearchSchema.shape, annotations: READ_ONLY },
    (input) =>
      track(RESERVED_SOURCES.runelay, "search_context", () =>
        toToolResponse(searchContextWithBodies(organizationId, input, viewerId)),
      ),
  );

  server.registerTool(
    "read_memory",
    {
      description: TOOL_DESCRIPTIONS.readMemory,
      inputSchema: {
        slug: memorySlugSchema.optional(),
        slugs: z.array(memorySlugSchema).min(1).max(READ_MEMORY_BATCH_LIMIT).optional(),
      },
      annotations: READ_ONLY,
    },
    ({ slug, slugs }) => {
      const wanted = [...new Set([...(slug ? [slug] : []), ...(slugs ?? [])])];
      if (wanted.length === 0) return toToolResponse(fail("INVALID_INPUT", "Informe slug ou slugs."));
      if (wanted.length === 1) {
        const [only] = wanted as [string];
        return track(RESERVED_SOURCES.memories, only, () => toToolResponse(findMemory(organizationId, only, viewerId)));
      }
      return track(RESERVED_SOURCES.memories, "read_memory", () =>
        toToolResponse(
          ok(
            wanted.map((each) => {
              const memory = findMemory(organizationId, each, viewerId);
              return memory.error ? { slug: each, error: memory.error } : memory.data;
            }),
          ),
        ),
      );
    },
  );

  server.registerTool(
    "write_memory",
    {
      description: TOOL_DESCRIPTIONS.writeMemory,
      inputSchema: memoryWriteSchema.shape,
      annotations: WRITE,
    },
    (input) =>
      track(RESERVED_SOURCES.memories, input.slug, async () =>
        toToolResponse(
          await permittedWrite(caller, "memories.write", input.visibility, () =>
            writeMemory(organizationId, input, undefined, viewerId),
          ),
        ),
      ),
  );

  const methods = runelayNamespace(caller, { allowWrites: true });

  server.registerTool(
    "import_memory",
    {
      description: TOOL_DESCRIPTIONS.importMemory,
      inputSchema: memoryImportToolSchema.shape,
      annotations: WRITE,
    },
    async (input) => toToolResponse(await methods.import_memory(input)),
  );

  server.registerTool(
    "read_skill",
    { description: TOOL_DESCRIPTIONS.readSkill, inputSchema: { slug: skillSlugSchema }, annotations: READ_ONLY },
    ({ slug }) => track(RESERVED_SOURCES.skills, slug, () => toToolResponse(findSkill(organizationId, slug, viewerId))),
  );

  server.registerTool(
    "read_skill_file",
    {
      description: TOOL_DESCRIPTIONS.readSkillFile,
      inputSchema: { slug: skillSlugSchema, path: z.string().min(1) },
      annotations: READ_ONLY,
    },
    ({ slug, path }) =>
      track(RESERVED_SOURCES.skills, slug, () => toToolResponse(findSkillFile(organizationId, slug, path, viewerId))),
  );

  server.registerTool(
    "write_skill",
    { description: TOOL_DESCRIPTIONS.writeSkill, inputSchema: skillWriteSchema.shape, annotations: DESTRUCTIVE },
    (input) =>
      track(RESERVED_SOURCES.skills, input.slug, async () =>
        toToolResponse(
          await permittedWrite(caller, "skills.write", input.visibility, () =>
            writeSkill(organizationId, input, viewerId),
          ),
        ),
      ),
  );

  server.registerTool(
    "write_skill_file",
    {
      description: TOOL_DESCRIPTIONS.writeSkillFile,
      inputSchema: { slug: skillSlugSchema, ...skillFileSchema.shape },
      annotations: DESTRUCTIVE,
    },
    ({ slug, ...file }) =>
      track(RESERVED_SOURCES.skills, slug, () =>
        toToolResponse(permitted(caller, "skills.write", () => writeSkillFile(organizationId, slug, file, viewerId))),
      ),
  );

  server.registerTool(
    "list_memories",
    { description: TOOL_DESCRIPTIONS.listMemories, inputSchema: memoryListToolSchema.shape, annotations: READ_ONLY },
    async (input) => toToolResponse(await methods.list_memories(input)),
  );

  server.registerTool(
    "update_memory",
    { description: TOOL_DESCRIPTIONS.updateMemory, inputSchema: memoryUpdateToolSchema.shape, annotations: WRITE },
    async (input) => toToolResponse(await methods.update_memory(input)),
  );

  server.registerTool(
    "delete_memory",
    { description: TOOL_DESCRIPTIONS.deleteMemory, inputSchema: { slug: memorySlugSchema }, annotations: DESTRUCTIVE },
    async (input) => toToolResponse(await methods.delete_memory(input)),
  );

  server.registerTool(
    "list_memory_versions",
    {
      description: TOOL_DESCRIPTIONS.listMemoryVersions,
      inputSchema: { slug: memorySlugSchema },
      annotations: READ_ONLY,
    },
    async (input) => toToolResponse(await methods.list_memory_versions(input)),
  );

  server.registerTool(
    "list_folders",
    { description: TOOL_DESCRIPTIONS.listFolders, inputSchema: {}, annotations: READ_ONLY },
    async () => toToolResponse(await methods.list_folders()),
  );

  server.registerTool(
    "create_folder",
    { description: TOOL_DESCRIPTIONS.createFolder, inputSchema: memoryFolderToolSchema.shape, annotations: WRITE },
    async (input) => toToolResponse(await methods.create_folder(input)),
  );

  server.registerTool(
    "delete_skill",
    { description: TOOL_DESCRIPTIONS.deleteSkill, inputSchema: { slug: skillSlugSchema }, annotations: DESTRUCTIVE },
    async (input) => toToolResponse(await methods.delete_skill(input)),
  );

  return server;
};
