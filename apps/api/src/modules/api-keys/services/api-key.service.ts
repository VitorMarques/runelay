import { defaultKeyHasher } from "@better-auth/api-key";
import {
  type AgentApiKeyView,
  type AgentKeyCheckView,
  type AuditEventView,
  attempt,
  type CreatedApiKeyView,
  fail,
  ok,
  type Page,
  type Result,
} from "@runelay/shared";
import {
  deleteApiKeyRow,
  findApiKeyIdsByName,
  findApiKeyView,
  findOrganizationOwner,
  ownedKeyMatches,
  replaceApiKeyRows,
  saveApiKeyOwner,
} from "@/modules/api-keys/repositories/api-key.repository";
import { listKeyActivity as listKeyActivityRows } from "@/modules/api-keys/repositories/audit.repository";
import { auth } from "@/modules/auth/lib/better-auth";
import { API_KEY_MANAGE_FORBIDDEN_MESSAGE } from "@/modules/organizations/constants/role.constants";
import { ensurePermission } from "@/modules/organizations/services/permission.service";

export {
  deleteApiKeyRow as deleteApiKey,
  listApiKeyViews as listApiKeys,
} from "@/modules/api-keys/repositories/api-key.repository";

export const createApiKey = async (
  organizationId: string,
  userId: string,
  name: string,
  expiresIn?: number,
): Promise<Result<CreatedApiKeyView>> => {
  const issuer = findOrganizationOwner(organizationId);
  if (issuer.error) return issuer;
  const created = await attempt(
    () => auth.api.createApiKey({ body: { name, organizationId, userId: issuer.data, expiresIn } }),
    "STORAGE_FAILED",
  );
  if (created.error) return created;
  const owned = saveApiKeyOwner(organizationId, created.data.id, userId);
  if (owned.error) {
    deleteApiKeyRow(organizationId, created.data.id);
    return owned;
  }
  const view = findApiKeyView(organizationId, created.data.id);
  if (view.error) return view;
  return ok({ ...view.data, key: created.data.key });
};

const MIN_AGENT_KEY_TTL_SECONDS = 24 * 60 * 60;
const AGENT_KEY_TTL_MARGIN_SECONDS = 5;

const inheritedTtl = (organizationId: string, callerKeyId: string): Result<number | undefined> => {
  const caller = findApiKeyView(organizationId, callerKeyId);
  if (caller.error) return caller;
  if (!caller.data.expiresAt) return ok(undefined);
  const remaining =
    Math.floor((new Date(caller.data.expiresAt).getTime() - Date.now()) / 1000) - AGENT_KEY_TTL_MARGIN_SECONDS;
  return remaining < MIN_AGENT_KEY_TTL_SECONDS ? fail("API_KEY_EXPIRING") : ok(remaining);
};

export const issueAgentApiKey = async (
  organizationId: string,
  ownerId: string | null,
  callerKeyId: string,
  name: string,
): Promise<Result<AgentApiKeyView>> => {
  if (!ownerId) return fail("FORBIDDEN");
  const ttl = inheritedTtl(organizationId, callerKeyId);
  if (ttl.error) return ttl;
  const previous = findApiKeyIdsByName(organizationId, ownerId, name);
  if (previous.error) return previous;
  const created = await createApiKey(organizationId, ownerId, name, ttl.data);
  if (created.error) return created;
  const replaced = replaceApiKeyRows(organizationId, previous.data, created.data.id);
  if (replaced.error) {
    deleteApiKeyRow(organizationId, created.data.id);
    return replaced;
  }
  return ok({ ...created.data, rotated: previous.data.length });
};

export const checkAgentApiKey = async (
  organizationId: string,
  ownerId: string | null,
  name: string,
  key: string,
): Promise<Result<AgentKeyCheckView>> => {
  if (!ownerId) return ok({ valid: false });
  const valid = ownedKeyMatches(organizationId, ownerId, name, await defaultKeyHasher(key));
  return valid.error ? valid : ok({ valid: valid.data });
};

const ensureKeyAccess = (organizationId: string, actorId: string, id: string): Result<null> => {
  const view = findApiKeyView(organizationId, id);
  if (view.error) return view;
  if (view.data.ownerId === actorId) return ok(null);
  const allowed = ensurePermission(organizationId, actorId, "apiKeys.manage", API_KEY_MANAGE_FORBIDDEN_MESSAGE);
  return allowed.error ? allowed : ok(null);
};

export const listKeyActivity = (
  organizationId: string,
  actorId: string,
  id: string,
  cursor: number,
  limit: number,
): Result<Page<AuditEventView>> => {
  const allowed = ensureKeyAccess(organizationId, actorId, id);
  return allowed.error ? allowed : listKeyActivityRows(organizationId, id, cursor, limit, actorId);
};

export const removeApiKey = (organizationId: string, actorId: string, id: string): Result<null> => {
  const allowed = ensureKeyAccess(organizationId, actorId, id);
  return allowed.error ? allowed : deleteApiKeyRow(organizationId, id);
};
