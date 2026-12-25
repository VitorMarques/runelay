import {
  type AddConnectionToolInput,
  type AgentConnectionView,
  type CatalogMatchView,
  type ConnectionSecretRef,
  createSourceSchema,
  fail,
  ok,
  type Result,
  type SourceView,
} from "@runelay/shared";
import { z } from "zod";
import { env } from "@/config/env";
import { RESERVED_SOURCES } from "@/modules/activity/constants/activity.constants";
import { recordToolCall } from "@/modules/activity/repositories/activity.repository";
import { installCatalogItem, listCatalog } from "@/modules/catalog/services/catalog.service";
import { refreshCommunityCatalog } from "@/modules/catalog/services/community-catalog.service";
import { listSourceTools } from "@/modules/connectors/services/connection.service";
import { CODEMODE_MESSAGES, READ_SECRET_TOOL } from "@/modules/gateway/constants/codemode.constants";
import type { GatewayCaller } from "@/modules/gateway/types/gateway.types";
import { OAUTH_DONE_PATH } from "@/modules/oauth/constants/oauth.constants";
import { ensurePermission } from "@/modules/organizations/services/permission.service";
import { readGrantedSecret } from "@/modules/secrets/services/secret.service";
import { createSource, removeSource } from "@/modules/sources/services/source.service";
import type { SourceActor } from "@/modules/sources/types/source-policy.types";

const SECRET_FIELD = /auth|cookie|token|secret|password|key/i;

const agentActor = ({ viewerId }: GatewayCaller): SourceActor => ({ authMethod: "api_key", role: null, viewerId });

export const authorizeUrlOf = (name: string) => `${env.PUBLIC_URL}${OAUTH_DONE_PATH}/${encodeURIComponent(name)}`;

export const searchCatalog = async (organizationId: string, query?: string): Promise<Result<CatalogMatchView[]>> => {
  await refreshCommunityCatalog();
  const listed = await listCatalog(organizationId, query);
  if (listed.error) return listed;
  const matches = listed.data.sections.flatMap((section) =>
    section.items.map(({ id, name, description, auth, url, installed, sourceName }) => ({
      id,
      name,
      description,
      auth,
      url,
      installed,
      sourceName,
    })),
  );
  return ok([...new Map(matches.map((match) => [match.id, match])).values()]);
};

const connectionOutcome = async (organizationId: string, view: SourceView): Promise<Result<AgentConnectionView>> => {
  const { name, status } = view;
  if (status === "needs_auth") return ok({ status, name, authorizeUrl: authorizeUrlOf(name) });
  if (status !== "ok") return ok({ status: "error", name, error: view.error });
  const tools = await listSourceTools({ organizationId, name });
  return ok({ status: "connected", name, tools: tools.data?.map((tool) => tool.name) ?? [] });
};

const readSecretRef = ({ organizationId, apiKeyId, viewerId }: GatewayCaller, secret: string): Result<string> => {
  if (!apiKeyId) return fail("FORBIDDEN", CODEMODE_MESSAGES.connectionSecretNeedsKey);
  const startedAt = performance.now();
  const read = readGrantedSecret(organizationId, apiKeyId, secret);
  recordToolCall({
    organizationId,
    apiKeyId,
    callerUserId: viewerId,
    source: RESERVED_SOURCES.runelay,
    tool: `${READ_SECRET_TOOL}:${secret}`,
    ok: Boolean(read.data),
    durationMs: performance.now() - startedAt,
  });
  if (read.error) return read;
  return read.data ? ok(read.data.value) : fail("FORBIDDEN", CODEMODE_MESSAGES.secretNotGranted(secret));
};

const resolveSecretRefs = (
  caller: GatewayCaller,
  refs: Record<string, ConnectionSecretRef>,
): Result<Record<string, string>> => {
  const resolved: Record<string, string> = {};
  for (const [field, { secret, prefix = "" }] of Object.entries(refs)) {
    const value = readSecretRef(caller, secret);
    if (value.error) return value;
    resolved[field] = `${prefix}${value.data}`;
  }
  return ok(resolved);
};

const configOf = (input: AddConnectionToolInput, headers: Record<string, string>, query: Record<string, string>) =>
  input.kind === "mcp"
    ? { kind: input.kind, url: input.url, headers }
    : { kind: input.kind, spec: input.specUrl, baseUrl: input.baseUrl ?? null, headers, query };

export const addConnection = async (
  caller: GatewayCaller,
  input: AddConnectionToolInput,
): Promise<Result<AgentConnectionView>> => {
  const { organizationId, viewerId } = caller;
  const allowed = ensurePermission(organizationId, viewerId, "connections.create");
  if (allowed.error) return allowed;
  const plain = [...Object.keys(input.headers), ...Object.keys(input.query)].find((field) => SECRET_FIELD.test(field));
  if (plain) return fail("INVALID_INPUT", CODEMODE_MESSAGES.plainConnectionSecret(plain));
  const secretHeaders = resolveSecretRefs(caller, input.secretHeaders);
  if (secretHeaders.error) return secretHeaders;
  const secretQuery = resolveSecretRefs(caller, input.secretQuery);
  if (secretQuery.error) return secretQuery;
  const parsed = createSourceSchema.safeParse({
    name: input.name,
    config: configOf(input, { ...input.headers, ...secretHeaders.data }, { ...input.query, ...secretQuery.data }),
  });
  if (!parsed.success) return fail("INVALID_INPUT", z.prettifyError(parsed.error));
  const created = await createSource(organizationId, parsed.data, agentActor(caller), {
    createOnly: true,
  });
  return created.error ? created : connectionOutcome(organizationId, created.data);
};

export const installCatalog = async (
  caller: GatewayCaller,
  { id, name }: { id: string; name?: string },
): Promise<Result<AgentConnectionView>> => {
  const { organizationId, viewerId } = caller;
  const allowed = ensurePermission(organizationId, viewerId, "connections.create");
  if (allowed.error) return allowed;
  const installed = await installCatalogItem(organizationId, id, agentActor(caller), { name });
  return installed.error ? installed : connectionOutcome(organizationId, installed.data);
};

export const removeConnection = async ({ organizationId, viewerId }: GatewayCaller, name: string) => {
  const allowed = ensurePermission(organizationId, viewerId, "connections.delete");
  return allowed.error ? allowed : removeSource({ organizationId, name }, viewerId);
};
