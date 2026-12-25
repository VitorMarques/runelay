import {
  type BulkSourceContextInput,
  type BulkSourceVisibilityInput,
  type BulkUpdateView,
  type CreateSourceInput,
  fail,
  type ImportedOAuthInput,
  type ImportSourceInput,
  type ImportSourcesInput,
  type ImportView,
  type OAuthClientInput,
  ok,
  type Result,
  type SourceView,
  type UpdateSourceInput,
} from "@runelay/shared";
import { parseClientConfig } from "@runelay/shared/importers";
import { connectSource, disconnectSource } from "@/modules/connectors/services/connection.service";
import { PRIVATE_OWNER_REQUIRED_MESSAGE } from "@/modules/organizations/constants/team.constants";
import { can } from "@/modules/organizations/services/permission.service";
import {
  deleteSource,
  findSource,
  findSourceView,
  insertSource,
  isSourceHidden,
  listConnectedSourceNames,
  renameSource,
  updateCacheTtl,
  updateEnabled,
  updateOAuth,
  updateSourceOwner,
  updateSourcesOwner,
  upsertSource,
  upsertSources,
} from "@/modules/sources/repositories/source.repository";
import { linkSourceContext } from "@/modules/sources/repositories/source-context.repository";
import { checkSourcePolicy } from "@/modules/sources/services/source-policy.service";
import type { OAuthState, SourceKey } from "@/modules/sources/types/source.types";
import type { SourceActor } from "@/modules/sources/types/source-policy.types";
import { endpointOf, restoreHiddenSecrets } from "@/modules/sources/utils/redact-config";
import { clearToolCache } from "@/modules/tool-cache/services/tool-cache.service";
import { importSizeQuota } from "@/shared/quota";
import { allowPrivatize, allowVisibility, canPrivatizeShared, ownerFor } from "@/shared/utils/visibility";

export { findSourceView, listSourceViews, summarizeSources } from "@/modules/sources/repositories/source.repository";

const CLEARED_LOGIN: Partial<OAuthState> = { client: undefined, tokens: undefined, verifier: undefined };

const RESET_LOGIN: Partial<OAuthState> = {
  ...CLEARED_LOGIN,
  imported: undefined,
  broker: undefined,
  google: undefined,
  customClient: undefined,
  login: undefined,
};

const CREDENTIALS_FORBIDDEN =
  "Só admins, ou o dono de uma conexão privada, trocam o endereço, os segredos ou o login desta conexão.";

const OWN_CLIENT_KINDS = new Set(["mcp", "google"]);

const GOOGLE_SECRET_REQUIRED = "O Google exige o client secret do seu cliente OAuth.";

// Swapping the client invalidates the old tokens and, for Google, the scopes they carried.
const clearedLogin = (kind: string): Partial<OAuthState> =>
  kind === "google" ? { ...CLEARED_LOGIN, google: undefined } : CLEARED_LOGIN;

const nameTaken = (name: string) => fail("ALREADY_EXISTS", `Já existe uma conexão chamada "${name}".`);

export const ensureSourceVisible = (key: SourceKey, viewerId: string | null): Result<null> => {
  const hidden = isSourceHidden(key, viewerId);
  if (hidden.error) return hidden;
  return hidden.data ? fail("SOURCE_NOT_FOUND", `Conexão "${key.name}" não encontrada.`) : ok(null);
};

export const ensureCredentialsEditable = (key: SourceKey, actor: SourceActor): Result<null> => {
  const viewerId = actor.viewerId ?? null;
  const view = findSourceView(key, viewerId);
  if (view.error) return view;
  if (view.data.ownerId !== null && view.data.ownerId === viewerId) return ok(null);
  if (actor.role === "owner" || actor.role === "admin") return ok(null);
  const allowed = viewerId ? can(key.organizationId, viewerId, "connections.share") : ok(false);
  if (allowed.error) return allowed;
  return allowed.data ? ok(null) : fail("FORBIDDEN", CREDENTIALS_FORBIDDEN);
};

export const ensureLoginAllowed = (key: SourceKey, actor: SourceActor): Result<null> => {
  const visible = ensureSourceVisible(key, actor.viewerId ?? null);
  if (visible.error) return visible;
  const source = findSource(key);
  if (source.error) return source;
  return source.data.oauth.tokens ? ensureCredentialsEditable(key, actor) : ok(null);
};

export const createSource = async (
  organizationId: string,
  input: CreateSourceInput,
  actor: SourceActor,
  { oauth, createOnly }: { oauth?: Partial<OAuthState>; createOnly?: boolean } = {},
): Promise<Result<SourceView>> => {
  const allowed = await checkSourcePolicy(input.config, actor);
  if (allowed.error) return allowed;
  if (input.config.kind === "google" && input.oauthClient && !input.oauthClient.clientSecret) {
    return fail("INVALID_INPUT", GOOGLE_SECRET_REQUIRED);
  }
  const viewerId = actor.viewerId ?? null;
  const visibility = await allowVisibility(input.visibility, viewerId);
  if (visibility.error) return visibility;
  const key = { organizationId, name: input.name };
  const hidden = isSourceHidden(key, viewerId);
  if (hidden.error) return hidden;
  if (hidden.data) return nameTaken(input.name);
  const existing = findSource(key);
  if (existing.error && existing.error.code !== "SOURCE_NOT_FOUND") return existing;
  const stored = existing.data ?? null;
  if (stored && !createOnly) {
    const editable = ensureCredentialsEditable(key, actor);
    if (editable.error) return editable;
  }
  const restored = restoreHiddenSecrets(input.config, stored?.config ?? null);
  if (restored.error) return restored;
  const config = restored.data;
  const saved = createOnly
    ? insertSource(organizationId, { ...input, config })
    : upsertSource(organizationId, { ...input, config });
  if (saved.error) return saved;
  if (stored && !createOnly && endpointOf(stored.config) !== endpointOf(config)) {
    const reset = updateOAuth(key, RESET_LOGIN);
    if (reset.error) return reset;
  }
  const owner = ownerFor(input.visibility, viewerId);
  if (owner !== undefined) {
    const owned = updateSourceOwner({ organizationId, name: input.name }, owner);
    if (owned.error) return owned;
  }
  if (input.cacheTtlSeconds !== undefined) updateCacheTtl(key, input.cacheTtlSeconds);
  if (oauth) updateOAuth({ organizationId, name: input.name }, oauth);
  if (input.oauthClient && OWN_CLIENT_KINDS.has(input.config.kind)) {
    updateOAuth(
      { organizationId, name: input.name },
      { ...clearedLogin(input.config.kind), customClient: input.oauthClient },
    );
  }
  await connectSource({ organizationId, name: input.name });
  return findSourceView({ organizationId, name: input.name }, viewerId);
};

export const addSourceAccount = async (
  key: SourceKey,
  name: string,
  actor: SourceActor,
): Promise<Result<SourceView>> => {
  const view = findSourceView(key, actor.viewerId ?? null);
  if (view.error) return view;
  const { config, auth, oauthClientId, status } = view.data;
  if (config.kind === "google") return createSource(key.organizationId, { name, config }, actor, { createOnly: true });
  if (
    config.kind !== "mcp" ||
    Object.keys(config.headers).length !== 0 ||
    (auth !== "oauth" && !oauthClientId && status !== "needs_auth")
  )
    return fail("OAUTH_UNSUPPORTED");

  const source = findSource(key);
  if (source.error) return source;
  const { broker, customClient } = source.data.oauth;
  return createSource(key.organizationId, { name, config, oauthClient: customClient }, actor, {
    createOnly: true,
    oauth: { broker },
  });
};

const keepStoredSecret = (next: OAuthClientInput | null, stored: OAuthClientInput | undefined) => {
  if (!next) return undefined;
  const sameClient = stored?.clientId === next.clientId;
  return !next.clientSecret && sameClient && stored.clientSecret
    ? { ...next, clientSecret: stored.clientSecret }
    : next;
};

export const updateSource = async (
  key: SourceKey,
  input: UpdateSourceInput,
  actor: SourceActor,
): Promise<Result<SourceView>> => {
  const viewerId = actor.viewerId ?? null;
  const visible = ensureSourceVisible(key, viewerId);
  if (visible.error) return visible;
  const current = findSource(key);
  if (current.error) return current;
  const restored = input.config ? restoreHiddenSecrets(input.config, current.data.config) : ok(undefined);
  if (restored.error) return restored;
  const config = restored.data;
  if (config) {
    const allowed = await checkSourcePolicy(config, actor);
    if (allowed.error) return allowed;
  }
  const endpointChanged = config !== undefined && endpointOf(config) !== endpointOf(current.data.config);
  const configChanged = config !== undefined && JSON.stringify(config) !== JSON.stringify(current.data.config);
  const nameChanged = input.name !== undefined && input.name !== key.name;
  if (configChanged || nameChanged || input.oauthClient !== undefined) {
    const editable = ensureCredentialsEditable(key, actor);
    if (editable.error) return editable;
  }
  const visibility = await allowVisibility(input.visibility, viewerId);
  if (visibility.error) return visibility;
  const privatized = allowPrivatize(key.organizationId, viewerId, "connections.share", input.visibility, () =>
    findSourceView(key, viewerId),
  );
  if (privatized.error) return privatized;
  const kind = (config ?? current.data.config).kind;
  const ownClient = input.oauthClient !== undefined && OWN_CLIENT_KINDS.has(kind);
  const customClient = ownClient
    ? keepStoredSecret(input.oauthClient ?? null, endpointChanged ? undefined : current.data.oauth.customClient)
    : undefined;
  if (kind === "google" && customClient && !customClient.clientSecret) {
    return fail("INVALID_INPUT", GOOGLE_SECRET_REQUIRED);
  }
  const renamed = await renameTo(key, input.name);
  if (renamed.error) return renamed;
  const target = renamed.data;
  if (config) {
    const saved = upsertSource(target.organizationId, { name: target.name, config });
    if (saved.error) return saved;
  }
  if (endpointChanged) {
    const reset = updateOAuth(target, ownClient ? { ...RESET_LOGIN, customClient } : RESET_LOGIN);
    if (reset.error) return reset;
  } else if (ownClient) {
    const stored = updateOAuth(target, { ...clearedLogin(kind), customClient });
    if (stored.error) return stored;
  }
  if (input.cacheTtlSeconds !== undefined) updateCacheTtl(target, input.cacheTtlSeconds);
  clearToolCache(target);
  if (input.enabled !== undefined) {
    const toggled = updateEnabled(target, input.enabled);
    if (toggled.error) return toggled;
  }
  const owner = ownerFor(input.visibility, viewerId);
  if (owner !== undefined) {
    const owned = updateSourceOwner(target, owner);
    if (owned.error) return owned;
  }
  const renameOnly = input.config === undefined && input.enabled === undefined && input.oauthClient === undefined;
  const settingsOnly =
    renameOnly && target.name === key.name && (input.visibility !== undefined || input.cacheTtlSeconds !== undefined);
  if (input.enabled === false) await disconnectSource(target);
  else if (!settingsOnly && (!renameOnly || current.data.enabled)) await connectSource(target);
  return findSourceView(target, viewerId);
};

const renameTo = async (key: SourceKey, name: string | undefined): Promise<Result<SourceKey>> => {
  if (name === undefined || name === key.name) return ok(key);
  const target = { organizationId: key.organizationId, name };
  const taken = findSource(target);
  if (!taken.error) return nameTaken(name);
  if (taken.error.code !== "SOURCE_NOT_FOUND") return taken;
  await disconnectSource(key);
  const renamed = renameSource(key, name);
  return renamed.error ? renamed : ok(target);
};

export const testSource = async (key: SourceKey, viewerId: string | null = null): Promise<Result<SourceView>> => {
  const visible = ensureSourceVisible(key, viewerId);
  if (visible.error) return visible;
  await connectSource(key);
  return findSourceView(key, viewerId);
};

export const removeSource = async (key: SourceKey, viewerId: string | null = null): Promise<Result<null>> => {
  const visible = ensureSourceVisible(key, viewerId);
  if (visible.error) return visible;
  const current = findSource(key);
  if (current.error) return current;
  await disconnectSource(key);
  return deleteSource(key);
};

const oauthStateFromImport = (oauth: ImportedOAuthInput, now = Date.now()): OAuthState => {
  const expiresIn = oauth.expiresAt ? Math.floor((oauth.expiresAt - now) / 1000) : undefined;
  return {
    client: { client_id: oauth.clientId, ...(oauth.clientSecret ? { client_secret: oauth.clientSecret } : {}) },
    tokens: {
      access_token: oauth.accessToken ?? "",
      token_type: oauth.tokenType ?? "Bearer",
      ...(oauth.refreshToken ? { refresh_token: oauth.refreshToken } : {}),
      ...(oauth.scope ? { scope: oauth.scope } : {}),
      ...(expiresIn !== undefined && expiresIn > 0 ? { expires_in: expiresIn } : {}),
    },
    verifier: undefined,
    imported: true,
  };
};

const importOne = async (organizationId: string, source: ImportSourceInput) => {
  const key = { organizationId, name: source.name };
  if (source.oauth && source.config.kind === "mcp") {
    const stored = updateOAuth(key, oauthStateFromImport(source.oauth));
    if (stored.error) return false;
  }
  const connected = await connectSource(key);
  return !connected.error;
};

export const importSources = async (
  organizationId: string,
  input: ImportSourcesInput,
  actor: SourceActor,
): Promise<Result<ImportView>> => {
  const parsed: Result<ImportSourceInput[]> =
    "config" in input ? parseClientConfig(input.config, {}) : ok(input.sources);
  if (parsed.error) return parsed;
  const size = importSizeQuota(parsed.data.length);
  if (size.error) return size;
  const viewerId = actor.viewerId ?? null;
  const checks = await Promise.all(
    parsed.data.map(async (source) => {
      const allowed = await checkSourcePolicy(source.config, actor);
      if (allowed.error) return allowed;
      const key = { organizationId, name: source.name };
      const visible = ensureSourceVisible(key, viewerId);
      if (visible.error) return visible.error.code === "SOURCE_NOT_FOUND" ? nameTaken(source.name) : visible;
      const existing = findSourceView(key, viewerId);
      if (existing.error) return existing.error.code === "SOURCE_NOT_FOUND" ? ok(null) : existing;
      return existing.data.status === "ok" ? ok(null) : ensureCredentialsEditable(key, actor);
    }),
  );
  const permitted = parsed.data.filter((_, index) => !checks[index]?.error);
  const names = permitted.map(({ name }) => name);
  const connectedNames = listConnectedSourceNames(organizationId, names, viewerId);
  const isConnected = (name: string) =>
    connectedNames.error
      ? findSourceView({ organizationId, name }, viewerId).data?.status === "ok"
      : connectedNames.data.has(name);
  const alreadyConnected = new Set(names.filter(isConnected));
  const allowed = permitted.filter((source) => !alreadyConnected.has(source.name));
  const skipped = parsed.data.flatMap((source, index) => {
    const reason = checks[index]?.error?.message;
    return reason ? [{ name: source.name, reason }] : [];
  });
  const moved = allowed.filter((source) => {
    const existing = findSource({ organizationId, name: source.name });
    return !existing.error && endpointOf(existing.data.config) !== endpointOf(source.config);
  });
  const saved = upsertSources(
    organizationId,
    allowed.map(({ name, config }) => ({ name, config })),
  );
  if (saved.error) return saved;
  for (const source of moved) {
    const reset = updateOAuth({ organizationId, name: source.name }, RESET_LOGIN);
    if (reset.error) return reset;
  }
  const results = await Promise.all(allowed.map((source) => importOne(organizationId, source)));
  return ok({
    imported: permitted.map((source) => source.name),
    connected: [...alreadyConnected, ...allowed.filter((_, index) => results[index]).map((source) => source.name)],
    skipped,
  });
};

export const setSourcesVisibility = async (
  organizationId: string,
  { names, visibility }: BulkSourceVisibilityInput,
  viewerId: string | null,
): Promise<Result<BulkUpdateView>> => {
  if (visibility === "private" && !viewerId) return fail("FORBIDDEN", PRIVATE_OWNER_REQUIRED_MESSAGE);
  const privileged =
    visibility === "private" ? canPrivatizeShared(organizationId, viewerId, "connections.share") : ok(true);
  if (privileged.error) return privileged;
  const owner = ownerFor(visibility, viewerId) ?? null;
  const updated = updateSourcesOwner(organizationId, names, owner, viewerId, !privileged.data);
  return updated.error ? updated : ok({ updated: updated.data });
};

export const linkSourcesContext = async (
  organizationId: string,
  input: BulkSourceContextInput,
  viewerId: string | null,
): Promise<Result<BulkUpdateView>> => {
  const linked = linkSourceContext(organizationId, input, viewerId);
  return linked.error ? linked : ok({ updated: linked.data });
};
