import { Hono } from "hono";
import { requireSession } from "@/modules/auth/middlewares/authenticate";
import { OAUTH_DONE_PATH } from "@/modules/oauth/constants/oauth.constants";
import { completeLogin, loginAlreadyCompleted } from "@/modules/oauth/services/oauth.service";
import { parseLoginState } from "@/modules/oauth/utils/login-state";
import type { SessionEnv } from "@/shared/types/app.types";

export const oauthRoutes = new Hono<SessionEnv>().get("/callback", requireSession, async (c) => {
  const { name, nonce } = parseLoginState(c.req.query("state") ?? "");
  const code = c.req.query("code");
  const target = new URL(`${OAUTH_DONE_PATH}/${encodeURIComponent(name)}`, c.req.url);
  target.searchParams.set("oauth", "done");
  const key = { organizationId: c.var.organizationId, name };
  if (!code) {
    if (await loginAlreadyCompleted(key, nonce)) return c.redirect(target.pathname + target.search);
    target.searchParams.set("oauth_error", c.req.query("error_description") ?? c.req.query("error") ?? "sem code");
    return c.redirect(target.pathname + target.search);
  }
  const { error } = await completeLogin(key, code, {
    nonce,
    userId: c.var.viewerId,
  });
  if (error) target.searchParams.set("oauth_error", error.message);
  return c.redirect(target.pathname + target.search);
});
