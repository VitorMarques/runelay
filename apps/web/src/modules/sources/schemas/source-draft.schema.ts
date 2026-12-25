import { sourceConfigSchema } from "@runelay/shared";
import { z } from "zod";
import { translate } from "@/lib/i18n";
import { parseCommandLine } from "@/modules/sources/utils/command-line";
import { parseKeyValueLines } from "@/modules/sources/utils/key-value-lines";

export const sourceDraftSchema = z
  .object({
    kind: z.enum(["mcp", "stdio", "openapi"]),
    url: z.string().trim(),
    command: z.string().trim(),
    spec: z.string().trim(),
    baseUrl: z.string().trim(),
    headers: z.string(),
    query: z.record(z.string(), z.string()),
    env: z.string(),
    oauthClientId: z.string(),
    oauthClientSecret: z.string(),
    oauthClientScopes: z.string(),
  })
  .transform((draft, context): z.input<typeof sourceConfigSchema> => {
    const headers = parseKeyValueLines(draft.headers, ":");
    if (draft.kind === "openapi") {
      return { kind: "openapi", spec: draft.spec, baseUrl: draft.baseUrl || null, headers, query: draft.query };
    }
    if (draft.kind === "stdio") {
      const parts = parseCommandLine(draft.command);
      if (!parts) {
        context.addIssue({ code: "custom", path: ["command"], message: translate("sources.fields.unclosedQuote") });
        return z.NEVER;
      }
      const [command = "", ...args] = parts;
      return { kind: "stdio", command, args, env: parseKeyValueLines(draft.env, "=") };
    }
    return { kind: "mcp", url: draft.url, headers };
  })
  .pipe(sourceConfigSchema);

export type SourceDraft = z.input<typeof sourceDraftSchema>;

export type DraftKind = SourceDraft["kind"];
