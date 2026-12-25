import { fail, ok } from "@runelay/shared";
import { z } from "zod";
import { RESERVED_SOURCES } from "@/modules/activity/constants/activity.constants";
import { withinSearchWait } from "@/modules/connectors/services/connection.service";
import type { Tool } from "@/modules/connectors/types/connector.types";
import {
  BUILTIN_NAMESPACES,
  CODEMODE_MESSAGES,
  CODEMODE_METHODS,
  CODEMODE_SEARCH_MAX,
  CODEMODE_TRACKED_TOOLS,
  EXECUTE_EXAMPLE,
  EXECUTE_INTRO,
  NO_SOURCES_LINE,
  RESULT_TYPE,
  RUNELAY_METHODS,
  SOURCE_STATUS_LINES,
} from "@/modules/gateway/constants/codemode.constants";
import { SEARCH_PREVIEW_LENGTH } from "@/modules/gateway/constants/gateway.constants";
import { trackedMethod } from "@/modules/gateway/services/runelay-namespace";
import { loadSourceContexts, rankByQuery } from "@/modules/gateway/services/search.service";
import type { CodemodeEntry, ConnectorCatalog, GatewayCaller, ToolSet } from "@/modules/gateway/types/gateway.types";
import {
  hasRequiredArgs,
  jsDoc,
  namespaceDeclaration,
  schemaToType,
  toIdentifier,
} from "@/modules/gateway/utils/schema-to-typescript";
import { listEnabledSources } from "@/modules/sources/repositories/source.repository";

type BuiltinNamespace = keyof typeof BUILTIN_NAMESPACES;

const BUILTIN_METHODS: Record<BuiltinNamespace, typeof RUNELAY_METHODS> = {
  runelay: RUNELAY_METHODS,
  codemode: CODEMODE_METHODS,
};

const BUILTIN_ENTRIES: CodemodeEntry[] = Object.entries(BUILTIN_METHODS).flatMap(([namespace, methods]) =>
  Object.entries(methods).map(([name, { description }]) => ({ path: `${namespace}.${name}`, description })),
);

const isBuiltin = (name: string): name is BuiltinNamespace => Object.hasOwn(BUILTIN_NAMESPACES, name);

const builtinDeclaration = (namespace: BuiltinNamespace, only?: string) =>
  namespaceDeclaration(
    namespace,
    Object.entries(BUILTIN_METHODS[namespace])
      .filter(([name]) => !only || name === only)
      .map(([name, { description, signature }]) => `${jsDoc(description, "  ")}  ${name}${signature};`),
  );

const toolDeclaration = ({ name, description, inputSchema }: Tool) =>
  `${jsDoc(description, "  ")}  ${toIdentifier(name)}(args${hasRequiredArgs(inputSchema) ? "" : "?"}: ${schemaToType(inputSchema, "  ")}): Result;`;

const withResultType = (declaration: string) => ok({ types: `${RESULT_TYPE}\n\n${declaration}` });

export const connectorSources = <T extends { name: string }>(sources: T[]) =>
  sources.filter(({ name }) => !isBuiltin(name));

export const codemodeNamespace = (caller: GatewayCaller, { sources, toolsOf }: ConnectorCatalog): ToolSet => ({
  search: trackedMethod(
    caller,
    z.object({
      query: z.string().trim().min(1).max(300),
      limit: z.number().int().min(1).max(CODEMODE_SEARCH_MAX).optional(),
    }),
    () => [RESERVED_SOURCES.runelay, CODEMODE_TRACKED_TOOLS.search],
    async ({ query, limit }) => {
      const loaded = await Promise.all(
        sources
          .filter(({ status }) => status !== "needs_auth")
          .map(({ name }) => withinSearchWait({ organizationId: caller.organizationId, name }, toolsOf(name))),
      );
      const unreadable = loaded.find(({ error }) => error?.code === "STORAGE_FAILED");
      if (unreadable?.error) return unreadable;
      const connectorEntries = loaded
        .flatMap(({ data }) => data ?? [])
        .map(({ source, name, description }) => ({
          source,
          path: `${toIdentifier(source)}.${toIdentifier(name)}`,
          description: description.replace(/\s+/g, " ").trim().slice(0, SEARCH_PREVIEW_LENGTH),
        }));
      const ranked = rankByQuery<CodemodeEntry & { source?: string }>(
        [...BUILTIN_ENTRIES, ...connectorEntries],
        ({ path, description }) => `${path} ${description}`,
        query,
        limit,
      );
      const contexts = loadSourceContexts(
        caller.organizationId,
        ranked.flatMap(({ source }) => (source ? [source] : [])),
        caller.viewerId,
      );
      if (contexts.error) return contexts;
      const described = new Set<string>();
      return ok(
        ranked.map(({ source, ...entry }): CodemodeEntry => {
          if (!source || described.has(source)) return entry;
          described.add(source);
          const context = contexts.data.get(source);
          return context ? { ...entry, context } : entry;
        }),
      );
    },
  ),
  describe: trackedMethod(
    caller,
    z.object({ path: z.string().trim().min(1) }),
    () => [RESERVED_SOURCES.runelay, CODEMODE_TRACKED_TOOLS.describe],
    async ({ path }) => {
      const [head = "", ...rest] = path.split(".");
      const method = rest.join(".") || undefined;
      if (isBuiltin(head)) {
        if (method && !Object.hasOwn(BUILTIN_METHODS[head], method)) {
          return fail("TOOL_NOT_FOUND", CODEMODE_MESSAGES.missingTool(head, method));
        }
        return withResultType(builtinDeclaration(head, method));
      }
      const source = sources.find(({ name }) => name === head || toIdentifier(name) === head);
      if (!source) return fail("TOOL_NOT_FOUND", CODEMODE_MESSAGES.missingNamespace(head));
      const tools = await toolsOf(source.name);
      if (tools.error) return tools;
      const matching = method
        ? tools.data.filter(({ name }) => name === method || toIdentifier(name) === method)
        : tools.data;
      if (method && matching.length === 0) return fail("TOOL_NOT_FOUND", CODEMODE_MESSAGES.missingTool(head, method));
      return withResultType(namespaceDeclaration(toIdentifier(source.name), matching.map(toolDeclaration)));
    },
  ),
});

export const executeDescription = ({ organizationId, viewerId }: GatewayCaller) => {
  const listed = listEnabledSources(organizationId, viewerId);
  const sourceLines = connectorSources(listed.data ?? []).map(
    ({ name, status, toolCount }) =>
      `- ${toIdentifier(name)}: ${SOURCE_STATUS_LINES[status]}${status === "ok" ? `, ${toolCount} tools` : ""}`,
  );
  const namespaces = [
    ...Object.entries(BUILTIN_NAMESPACES).map(([name, line]) => `- ${name}: ${line}`),
    ...(sourceLines.length ? sourceLines : [NO_SOURCES_LINE]),
  ];
  return [
    EXECUTE_INTRO,
    `Namespaces (globals, also under tools.<name>; account status and tool counts are the last known):\n${namespaces.join("\n")}`,
    [RESULT_TYPE, builtinDeclaration("runelay"), builtinDeclaration("codemode")].join("\n"),
    `Example:\n${EXECUTE_EXAMPLE}`,
  ].join("\n\n");
};
