import { fail, ok, type Result } from "@runelay/shared";
import {
  EXECUTE_CONCURRENCY,
  MCP_RATE_WINDOW_MS,
  SANDBOX_MESSAGES,
} from "@/modules/gateway/constants/sandbox.constants";

const runningByOrganization = new Map<string, number>();
let runningTotal = 0;

export const acquireExecuteSlot = (organizationId: string): Result<() => void> => {
  const running = runningByOrganization.get(organizationId) ?? 0;
  if (running >= EXECUTE_CONCURRENCY.perOrganization) return fail("RATE_LIMITED", SANDBOX_MESSAGES.busyOrganization);
  if (runningTotal >= EXECUTE_CONCURRENCY.perProcess) return fail("RATE_LIMITED", SANDBOX_MESSAGES.busyServer);
  runningByOrganization.set(organizationId, running + 1);
  runningTotal += 1;
  let released = false;
  return ok(() => {
    if (released) return;
    released = true;
    runningTotal -= 1;
    const left = (runningByOrganization.get(organizationId) ?? 1) - 1;
    if (left > 0) runningByOrganization.set(organizationId, left);
    else runningByOrganization.delete(organizationId);
  });
};

const messageWindows = new Map<string, number[]>();
let sweptAt = 0;

const sweep = (now: number) => {
  if (now - sweptAt < MCP_RATE_WINDOW_MS) return;
  sweptAt = now;
  for (const [key, hits] of messageWindows) {
    if (hits.every((at) => now - at >= MCP_RATE_WINDOW_MS)) messageWindows.delete(key);
  }
};

export const trackedMessageKeys = () => messageWindows.size;

export const consumeMessages = (key: string, count: number, limit: number, now = performance.now()) => {
  sweep(now);
  const recent = messageWindows.get(key) ?? [];
  let kept = 0;
  for (const at of recent) {
    if (now - at < MCP_RATE_WINDOW_MS) recent[kept++] = at;
  }
  recent.length = kept;
  if (recent.length + count > limit) {
    if (!recent.length) messageWindows.delete(key);
    const oldest = recent[0] ?? now;
    return { allowed: false, retryAfter: Math.max(1, Math.ceil((MCP_RATE_WINDOW_MS - (now - oldest)) / 1000)) };
  }
  for (let index = 0; index < count; index += 1) recent.push(now);
  messageWindows.set(key, recent);
  return { allowed: true, retryAfter: 0 };
};

export const countMessages = async (request: Request): Promise<number> => {
  if (request.method !== "POST" || !request.headers.get("content-type")?.includes("json")) return 1;
  const payload = (await request
    .clone()
    .json()
    .catch(() => null)) as unknown;
  return Array.isArray(payload) ? Math.max(1, payload.length) : 1;
};
