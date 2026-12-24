import { auth } from "@modelcontextprotocol/sdk/client/auth.js";
import { attempt, fail, type McpRemoteConfig, type OAuthStartView, ok, type Result } from "@runelay/shared";
import { connectSource } from "@/modules/connectors/services/connection.service";
import { completeGoogleLogin, startGoogleLogin } from "@/modules/google/services/google-auth.service";
import { createOAuthFetch, createOAuthProvider } from "@/modules/oauth/providers/oauth-client.provider";
import { consumeLoginState } from "@/modules/oauth/utils/login-state";
import { brokerEnabled, relayCallbackUrl } from "@/modules/oauth/utils/oauth-broker";
import { findSource, updateOAuth } from "@/modules/sources/repositories/source.repository";
import type { Source, SourceKey } from "@/modules/sources/types/source.types";

const REDIRECT_REFUSED = /redirect[\s_-]?ur[il]/i;

const runMcpLogin = async (key: SourceKey, config: McpRemoteConfig, relay: boolean, userId: string | null) => {
  let authorizationUrl: string | null = null;
  const provider = createOAuthProvider(
    key,
    (url) => {
      authorizationUrl = url.toString();
    },
    { relay, userId },
  );
  const result = await attempt(
    () => auth(provider, { serverUrl: config.url, fetchFn: createOAuthFetch(key) }),
    "OAUTH_FAILED",
  );
  return result.error ? result : ok<OAuthStartView>({ authorizationUrl });
};

const startMcpLogin = async (
  key: SourceKey,
  source: Source,
  config: McpRemoteConfig,
  userId: string | null,
): Promise<Result<OAuthStartView>> => {
  const cleared = updateOAuth(
    key,
    source.oauth.imported
      ? { tokens: undefined, client: undefined, verifier: undefined, imported: undefined }
      : { tokens: undefined, verifier: undefined },
  );
  if (cleared.error) return cleared;

  const direct = await runMcpLogin(key, config, false, userId);
  const result =
    direct.error && REDIRECT_REFUSED.test(direct.error.message) && brokerEnabled()
      ? await runMcpLogin(key, config, true, userId)
      : direct;
  if (result.error && REDIRECT_REFUSED.test(result.error.message)) {
    return fail(
      "OAUTH_FAILED",
      `${key.name} só aceita endereços de retorno aprovados por ele e recusou este runelay. Use "Usar meu próprio cliente OAuth" com um app OAuth seu, ou peça ao provedor para aprovar ${relayCallbackUrl()}.`,
    );
  }
  if (result.error && /dynamic (client )?registration/i.test(result.error.message)) {
    return fail(
      "OAUTH_FAILED",
      `${key.name} não aceita registro automático de app. Abra "Usar meu próprio cliente OAuth", cole o Client ID de um app OAuth seu nesse serviço e salve.`,
    );
  }
  if (result.error && /HTTP 403/.test(result.error.message)) {
    return fail(
      "OAUTH_FAILED",
      `${key.name} só libera login para apps aprovados por ele, e recusou este runelay. Use essa conta direto no agente.`,
    );
  }
  return result;
};

export const startLogin = async (key: SourceKey, userId: string | null): Promise<Result<OAuthStartView>> => {
  const source = findSource(key);
  if (source.error) return source;
  const { config } = source.data;
  if (config.kind !== "mcp" && config.kind !== "google") return fail("OAUTH_UNSUPPORTED");
  const started =
    config.kind === "google"
      ? startGoogleLogin(key, config, userId)
      : await startMcpLogin(key, source.data, config, userId);
  if (started.error) return started;
  if (!started.data.authorizationUrl) await connectSource(key);
  return ok({ authorizationUrl: started.data.authorizationUrl });
};

const exchangeMcpCode = async (key: SourceKey, config: McpRemoteConfig, code: string): Promise<Result<unknown>> =>
  attempt(
    () =>
      auth(createOAuthProvider(key), {
        serverUrl: config.url,
        authorizationCode: code,
        fetchFn: createOAuthFetch(key),
      }),
    "OAUTH_FAILED",
  );

const exchanging = new Map<string, Promise<Result<unknown>>>();

const exchangeKey = ({ organizationId, name }: SourceKey) => `${organizationId}/${name}`;

export const loginAlreadyCompleted = async (key: SourceKey, nonce: string): Promise<boolean> => {
  if (!nonce) return false;
  await exchanging.get(exchangeKey(key));
  const oauth = findSource(key).data?.oauth;
  return Boolean(oauth?.tokens && !oauth.login);
};

export const completeLogin = async (
  key: SourceKey,
  code: string,
  { nonce, userId }: { nonce: string; userId: string | null },
): Promise<Result<null>> => {
  const source = findSource(key);
  if (source.error) return source;
  const { config } = source.data;
  if (config.kind !== "mcp" && config.kind !== "google") return fail("OAUTH_UNSUPPORTED");
  const consumed = consumeLoginState(key, nonce, userId);
  if (consumed.error) return consumed;
  if (source.data.status === "ok" && source.data.oauth.tokens) return ok(null);
  const exchange = config.kind === "google" ? completeGoogleLogin(key, code) : exchangeMcpCode(key, config, code);
  exchanging.set(exchangeKey(key), exchange);
  const exchanged = await exchange.finally(() => exchanging.delete(exchangeKey(key)));
  updateOAuth(key, { verifier: undefined });
  if (exchanged.error) return exchanged;
  const connected = await connectSource(key);
  return connected.error ? connected : ok(null);
};
