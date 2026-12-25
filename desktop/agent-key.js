const MAX_ORGANIZATION_LENGTH = 80;
const HIDDEN_CHARACTERS = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

export const organizationLabel = (value) => {
  if (typeof value !== "string") return null;
  const label = Array.from(value.replace(HIDDEN_CHARACTERS, " ").replace(/\s+/g, " ").trim())
    .slice(0, MAX_ORGANIZATION_LENGTH)
    .join("")
    .trim();
  return label || null;
};

const readOrganization = (body) => {
  if (!body?.data || body.error !== null) return null;
  const { organizationId: id = null, organizationName: name } = body.data;
  if (typeof name !== "string" || !name.trim()) return null;
  if (id !== null && (typeof id !== "string" || !id.trim())) return null;
  return { id, name: organizationLabel(name) };
};

export const readKeyStatus = async (url, apiKey, { timeoutMs, fetch: request = fetch }) => {
  try {
    const response = await request(`${url}/v1/cli/status`, {
      headers: { authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.status === 401 || response.status === 403) return { status: "invalid", organization: null };
    if (!response.ok) return { status: "unreachable", organization: null };
    const organization = readOrganization(await response.json().catch(() => null));
    if (!organization) return { status: "malformed", organization: null };
    return { status: "valid", organization };
  } catch {
    return { status: "unreachable", organization: null };
  }
};

export const createAgentKeyChecks = ({ findConnection, keyStatus, runReport, errors }) => {
  const check = async () => {
    const connection = findConnection();
    if (!connection) return { connection: null, malformed: false };
    const { status } = await keyStatus(connection.url, connection.apiKey);
    return { connection: status === "invalid" ? null : connection, malformed: status === "malformed" };
  };
  return {
    readiness: async () => {
      const { connection, malformed } = await check();
      if (malformed) throw new Error(errors.unreachable);
      return { ready: Boolean(connection) };
    },
    doctor: async () => {
      const { connection, malformed } = await check();
      if (!connection) return { error: errors.missingKey, code: "missing_key", agents: [], checks: [] };
      if (malformed) {
        return { error: errors.unreachable, code: "unreachable", errorCode: "CONNECTION_FAILED", agents: [], checks: [] };
      }
      return { ...(await runReport(connection)), code: null };
    },
  };
};

export const organizationChanged = (current, next) => {
  if (next?.status !== "valid") return false;
  if (current?.status === "malformed") return true;
  if (current?.status !== "valid") return false;
  const before = current.organization;
  const after = next.organization;
  if (before.id && after.id) return before.id !== after.id;
  return !before.name || !after.name || before.name !== after.name;
};

export const keyApproval = ({ trustedOrigin, current, next }) => {
  const changed = organizationChanged(current, next);
  return { organizationChanged: changed, required: !trustedOrigin || changed, confirmed: false };
};

export const canStoreKey = (approval) => Boolean(approval) && (!approval.required || approval.confirmed === true);

export const createConfirmGate = ({ cooldownMs, now = Date.now }) => {
  let running = null;
  let blockedUntil = 0;
  const cancel = () => {
    blockedUntil = now() + cooldownMs;
  };
  return {
    run: (flow, { busy, cooldown }) => {
      if (running) return busy === undefined ? running : Promise.resolve(busy);
      if (now() < blockedUntil) return Promise.resolve(cooldown);
      running = Promise.resolve()
        .then(() => flow(cancel))
        .finally(() => {
          running = null;
        });
      return running;
    },
  };
};
