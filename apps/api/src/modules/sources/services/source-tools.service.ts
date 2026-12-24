import { type ListSourceToolsInput, ok, type Result, type SourceToolsView, type ToolParamView } from "@runelay/shared";
import { listSourceTools } from "@/modules/connectors/services/connection.service";
import type { JsonSchema, Tool } from "@/modules/connectors/types/connector.types";
import { rankByQuery } from "@/modules/gateway/services/search.service";
import { findSourceView } from "@/modules/sources/services/source.service";
import type { SourceKey } from "@/modules/sources/types/source.types";
import { pageOf } from "@/shared/utils/page";

const paramsOf = ({ properties, required }: JsonSchema): ToolParamView[] => {
  const names = Array.isArray(required) ? required : [];
  return Object.entries((properties ?? {}) as Record<string, JsonSchema>).map(([name, schema]) => ({
    name,
    type: typeof schema?.type === "string" ? schema.type : null,
    description: typeof schema?.description === "string" ? schema.description : null,
    required: names.includes(name),
  }));
};

const isRead = (tool: Tool) => tool.readOnly === true;

export const findSourceTools = async (
  key: SourceKey,
  { query, access, cursor, limit }: ListSourceToolsInput,
  viewerId: string | null = null,
): Promise<Result<SourceToolsView>> => {
  const source = findSourceView(key, viewerId);
  if (source.error) return source;
  const idle = !source.data.enabled || source.data.status === "needs_auth";
  const tools = idle ? ok([]) : await listSourceTools(key);
  if (tools.error) return tools;
  const matches = rankByQuery<Tool>(
    tools.data,
    ({ name, description }) => `${name} ${description}`,
    query,
    tools.data.length,
  );
  const read = matches.filter(isRead).length;
  const listed = access ? matches.filter((tool) => isRead(tool) === (access === "read")) : matches;
  const items = listed.slice(cursor, cursor + limit).map((tool) => ({
    name: tool.name,
    description: tool.description,
    readOnly: isRead(tool),
    params: paramsOf(tool.inputSchema),
  }));
  return ok({
    ...pageOf(items, listed.length, cursor),
    counts: { all: matches.length, read, write: matches.length - read },
  });
};
