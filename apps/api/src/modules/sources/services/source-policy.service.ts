import { fail, ok, type Result, type SourceConfig } from "@runelay/shared";
import { env } from "@/config/env";
import { findInstanceAdminId } from "@/modules/auth/repositories/user.repository";
import { STDIO_FORBIDDEN_MESSAGE } from "@/modules/sources/constants/source-policy.constants";
import type { SourceActor } from "@/modules/sources/types/source-policy.types";
import { resolvesToPrivateAddress } from "@/modules/sources/utils/private-address";

const urlsOf = (config: SourceConfig) => {
  if (config.kind === "mcp") return [config.url];
  if (config.kind === "openapi")
    return [config.spec, config.baseUrl].filter((url): url is string => Boolean(url && /^https?:\/\//.test(url)));
  return [];
};

export const checkSourcePolicy = async (config: SourceConfig, actor: SourceActor): Promise<Result<null>> => {
  if (config.kind === "stdio") {
    if (!env.RUNELAY_ENABLE_STDIO) {
      return fail("FORBIDDEN", "Conexões por comando local estão desligadas neste servidor (RUNELAY_ENABLE_STDIO).");
    }
    const manages = actor.role === "owner" || actor.role === "admin";
    if (actor.authMethod !== "session" || !manages || !actor.viewerId || actor.viewerId !== findInstanceAdminId()) {
      return fail("FORBIDDEN", STDIO_FORBIDDEN_MESSAGE);
    }
  }
  for (const raw of urlsOf(config)) {
    const url = URL.parse(raw);
    if (!url || (url.protocol !== "https:" && url.protocol !== "http:")) {
      return fail("INVALID_INPUT", `URL inválida: ${raw}`);
    }
    if (!env.RUNELAY_ALLOW_PRIVATE_URLS && (await resolvesToPrivateAddress(url.hostname))) {
      return fail(
        "FORBIDDEN",
        `${url.hostname} aponta para a rede interna. Libere com RUNELAY_ALLOW_PRIVATE_URLS=true.`,
      );
    }
  }
  return ok(null);
};
