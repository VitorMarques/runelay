import { afterAll, beforeAll, expect, spyOn, test } from "bun:test";
import type { OAuthStartView } from "@runelay/shared";
import { createOAuthProvider } from "@/modules/oauth/providers/oauth-client.provider";
import * as oauthService from "@/modules/oauth/services/oauth.service";
import { issueLoginState } from "@/modules/oauth/utils/login-state";
import { findSource, findSourceView, updateOAuth } from "@/modules/sources/repositories/source.repository";
import { connectGateway, textOf } from "../../../../../test/gateway-helpers";
import { body, call, createApiKey, signUp, type TestAccount } from "../../../../../test/helpers";
import { type FakeMcpServer, GOOD_CODE, INLINE_SPEC, startFakeMcp, withEnv } from "../../../../../test/sources-helpers";

let account: TestAccount;
let server: FakeMcpServer;
let restore: () => void;
let restoreExecute: () => void;

beforeAll(async () => {
  restore = withEnv("RUNELAY_ALLOW_PRIVATE_URLS", true);
  restoreExecute = withEnv("RUNELAY_ENABLE_EXECUTE", false);
  account = await signUp("OAuth Owner");
  server = startFakeMcp({ requireToken: true });
  await call("/v1/sources", {
    method: "POST",
    cookie: account.cookie,
    json: { name: "guarded", config: { kind: "mcp", url: server.mcpUrl } },
  });
  await call("/v1/sources", {
    method: "POST",
    cookie: account.cookie,
    json: { name: "spec", config: { kind: "openapi", spec: INLINE_SPEC } },
  });
});

afterAll(() => {
  restore();
  restoreExecute();
  server.stop();
});

const key = () => ({ organizationId: account.organizationId, name: "guarded" });

const callback = (query: string, auth: { cookie?: string; bearer?: string } = {}) =>
  call(`/v1/oauth/callback?${query}`, auth.bearer ? auth : { cookie: auth.cookie ?? account.cookie });

const startState = async (name = "guarded") => {
  const response = await call(`/v1/sources/${name}/oauth`, { method: "POST", cookie: account.cookie });
  const { data } = await body<OAuthStartView>(response);
  return new URL(data.authorizationUrl ?? "").searchParams.get("state") ?? "";
};

test("callback requires a session", async () => {
  const apiKey = await createApiKey(account, "oauth");
  const response = await callback("state=guarded&code=x", { bearer: apiKey.key });
  expect(response.status).toBe(401);
});

test("callback without a code redirects with the provider error", async () => {
  const described = await callback("state=guarded&error=access_denied&error_description=Negado");
  expect(described.status).toBe(302);
  expect(described.headers.get("location")).toBe("/connectors/guarded?oauth=done&oauth_error=Negado");
  const plain = await callback("state=guarded&error=access_denied");
  expect(plain.headers.get("location")).toBe("/connectors/guarded?oauth=done&oauth_error=access_denied");
  const bare = await callback("");
  expect(bare.headers.get("location")).toBe("/connectors/?oauth=done&oauth_error=sem+code");
});

test("callback before login started reports the missing client", async () => {
  const response = await callback(`state=${issueLoginState(key(), account.userId)}&code=early`);
  expect(response.headers.get("location")).toStartWith("/connectors/guarded?oauth=done&oauth_error=");
});

test("start returns the authorization url with state and pkce", async () => {
  const response = await call("/v1/sources/guarded/oauth", { method: "POST", cookie: account.cookie });
  const { data } = await body<OAuthStartView>(response);
  const url = new URL(data.authorizationUrl ?? "");
  expect(url.origin + url.pathname).toBe(`${server.base}/authorize`);
  expect(url.searchParams.get("state")).toMatch(/^guarded\.[A-Za-z0-9_-]{32}$/);
  expect(url.searchParams.get("client_id")).toBe("fake-client");
  expect(url.searchParams.get("code_challenge")).toBeTruthy();
});

test("callback with a rejected code redirects with the error", async () => {
  const response = await callback(`state=${await startState()}&code=wrong`);
  expect(response.headers.get("location")).toStartWith("/connectors/guarded?oauth=done&oauth_error=");
  expect(findSource(key()).data?.oauth.tokens).toBeUndefined();
});

test("callback with a valid code stores tokens and connects", async () => {
  const state = await startState();
  const response = await callback(`state=${state}&code=${GOOD_CODE}`);
  expect(response.headers.get("location")).toBe("/connectors/guarded?oauth=done");
  const view = findSourceView(key());
  expect(view.data?.status).toBe("ok");
  expect(view.data?.connectedAt).toBeTruthy();
  expect(findSource(key()).data?.oauth.tokens?.access_token).toBeTruthy();
});

test("a repeated callback after a successful login keeps the connection", async () => {
  const response = await callback(`state=${issueLoginState(key(), account.userId)}&code=wrong`);
  expect(response.headers.get("location")).toBe("/connectors/guarded?oauth=done");
  expect(findSourceView(key()).data?.status).toBe("ok");
});

test("a late provider error does not undo a login that finished or is finishing", async () => {
  const state = await startState();
  const failure = `state=${state}&error=invalid_request&error_description=Expired`;
  const failed = "/connectors/guarded?oauth=done&oauth_error=Expired";
  const done = "/connectors/guarded?oauth=done";
  expect((await callback(failure)).headers.get("location")).toBe(failed);
  const tokenRequested = Promise.withResolvers<string>();
  const tokenReleased = Promise.withResolvers<void>();
  const loginChecked = Promise.withResolvers<string>();
  const { loginAlreadyCompleted } = oauthService;
  const check = spyOn(oauthService, "loginAlreadyCompleted").mockImplementation((...args) => {
    const completed = loginAlreadyCompleted(...args);
    loginChecked.resolve("login checked");
    return completed;
  });
  server.hooks.beforeToken = () => {
    tokenRequested.resolve("token requested");
    return tokenReleased.promise;
  };
  try {
    const login = callback(`state=${state}&code=${GOOD_CODE}`);
    expect(await Promise.race([tokenRequested.promise, login])).toBe("token requested");
    const lateError = callback(failure);
    expect(await Promise.race([loginChecked.promise, lateError])).toBe("login checked");
    tokenReleased.resolve();
    const replies = await Promise.all([login, lateError]);
    expect(replies.map((reply) => reply.headers.get("location"))).toEqual([done, done]);
  } finally {
    tokenReleased.resolve();
    server.hooks.beforeToken = undefined;
    check.mockRestore();
  }
  expect((await callback(failure)).headers.get("location")).toBe(done);
  const retry = await startState();
  const refused = await callback(`state=${retry}&error=access_denied`);
  expect(refused.headers.get("location")).toBe(`${done}&oauth_error=access_denied`);
  await callback(`state=${retry}&code=${GOOD_CODE}`);
});

test("start explains when the provider refuses to register this server", async () => {
  const closed = startFakeMcp({ requireToken: true, rejectRegistration: true });
  await call("/v1/sources", {
    method: "POST",
    cookie: account.cookie,
    json: { name: "allowlisted", config: { kind: "mcp", url: closed.mcpUrl } },
  });
  const response = await call("/v1/sources/allowlisted/oauth", { method: "POST", cookie: account.cookie });
  const { error } = await body(response);
  closed.stop();
  expect(error?.message).toStartWith("allowlisted só libera login para apps aprovados");
});

test("complete login refuses non mcp sources", async () => {
  const result = await oauthService.completeLogin({ organizationId: account.organizationId, name: "spec" }, GOOD_CODE, {
    nonce: "x",
    userId: account.userId,
  });
  expect(result.error?.code).toBe("OAUTH_UNSUPPORTED");
});

test("provider clears credentials by scope and reads defaults", async () => {
  const provider = createOAuthProvider(key());
  expect(await provider.state?.()).toBe("guarded");
  await provider.saveCodeVerifier("verifier");
  expect(await provider.codeVerifier()).toBe("verifier");
  for (const scope of ["verifier", "tokens", "client", "discovery", "all"] as const) {
    await provider.invalidateCredentials?.(scope);
  }
  const oauth = findSource(key()).data?.oauth;
  expect(oauth?.client).toBeUndefined();
  expect(oauth?.tokens).toBeUndefined();
  expect(() => provider.codeVerifier()).toThrow("code_verifier");
  expect(provider.redirectToAuthorization(new URL("http://example.com"))).toBeUndefined();
  const missing = createOAuthProvider({ organizationId: account.organizationId, name: "nope" });
  expect(await missing.clientInformation()).toBeUndefined();
  expect(await missing.tokens()).toBeUndefined();
});

test("two accounts on the same remote MCP call tools with their own tokens", async () => {
  const tokensByCode = new Map([
    ["remote_pessoal", "personal-token"],
    ["remote_trabalho", "work-token"],
  ]);
  const upstream = startFakeMcp({ requireToken: true, tokensByCode });
  const { key } = await createApiKey(account, "remote-accounts");
  const gateway = await connectGateway(key);
  try {
    const first = await call("/v1/sources", {
      method: "POST",
      cookie: account.cookie,
      json: { name: "remote_pessoal", config: { kind: "mcp", url: upstream.mcpUrl } },
    });
    expect(first.status).toBe(201);
    const second = await call("/v1/sources/remote_pessoal/accounts", {
      method: "POST",
      cookie: account.cookie,
      json: { name: "Remote Trabalho" },
    });
    expect(second.status).toBe(201);
    expect((await body(second)).data).toMatchObject({ name: "remote_trabalho", status: "needs_auth" });
    const authorizations = await Promise.all(
      Array.from(tokensByCode.keys(), async (name) => {
        const response = await call(`/v1/sources/${name}/oauth`, {
          method: "POST",
          cookie: account.cookie,
        });
        return new URL((await body<OAuthStartView>(response)).data.authorizationUrl ?? "");
      }),
    );
    expect(new Set(authorizations.map((url) => url.searchParams.get("code_challenge"))).size).toBe(2);
    for (const url of authorizations) {
      const state = url.searchParams.get("state") ?? "";
      const name = state.slice(0, state.lastIndexOf("."));
      const completed = await callback(new URLSearchParams({ state, code: name }).toString());
      expect(completed.headers.get("location")).toBe(`/connectors/${name}?oauth=done`);
    }
    expect(new Set(upstream.tokenRequests.map(({ form }) => form.code_verifier)).size).toBe(2);
    for (const [name, token] of tokensByCode) {
      const discovered = await gateway.callTool({ name: "search_tools", arguments: { source: name } });
      expect(JSON.parse(textOf(discovered))).toContainEqual(expect.objectContaining({ name: `${name}.echo` }));
      const result = await gateway.callTool({
        name: "call_tool",
        arguments: { name: `${name}.echo`, args: { text: name } },
      });
      expect(result.isError).not.toBe(true);
      expect(textOf(result)).toBe(name);
      expect(upstream.mcpAuthorizations.at(-1)).toBe(`Bearer ${token}`);
    }
  } finally {
    await gateway.close();
    upstream.stop();
  }
});

test("a login state from another session, without nonce or reused is refused and stores nothing", async () => {
  const stranger = await signUp("OAuth Stranger");
  await call("/v1/sources", {
    method: "POST",
    cookie: account.cookie,
    json: { name: "bound", config: { kind: "mcp", url: server.mcpUrl } },
  });
  const bound = { organizationId: account.organizationId, name: "bound" };
  const state = await startState("bound");
  const foreign = await callback(`state=${state}&code=${GOOD_CODE}`, { cookie: stranger.cookie });
  expect(foreign.headers.get("location")).toStartWith("/connectors/bound?oauth=done&oauth_error=");
  const bare = await callback(`state=bound&code=${GOOD_CODE}`);
  expect(bare.headers.get("location")).toContain("oauth_error=Este+login+expirou");
  const expired = issueLoginState(bound, account.userId, Date.now() - 60 * 60 * 1000);
  expect((await callback(`state=${expired}&code=${GOOD_CODE}`)).headers.get("location")).toContain("oauth_error=");
  expect(findSource(bound).data?.oauth.tokens).toBeUndefined();
  const fresh = await startState("bound");
  const first = await callback(`state=${fresh}&code=${GOOD_CODE}`);
  expect(first.headers.get("location")).toBe("/connectors/bound?oauth=done");
  updateOAuth(bound, { tokens: undefined });
  const reused = await callback(`state=${fresh}&code=${GOOD_CODE}`);
  expect(reused.headers.get("location")).toContain("oauth_error=Este+login+expirou");
  expect(findSource(bound).data?.oauth.tokens).toBeUndefined();
});
