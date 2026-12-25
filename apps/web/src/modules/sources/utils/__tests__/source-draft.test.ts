/// <reference types="bun" />
import { describe, expect, mock, test } from "bun:test";
import { type GoogleConfig, ok, type SourceConfig, sourceConfigSchema } from "@runelay/shared";
import { draftFromConfig, emptyDraft } from "@/modules/sources/utils/source-draft";
import { redactConfig, restoreHiddenSecrets } from "../../../../../../api/src/modules/sources/utils/redact-config";

mock.module("@/lib/i18n", () => ({ translate: (key: string) => key }));
const { sourceDraftSchema } = await import("@/modules/sources/schemas/source-draft.schema");

type EditableConfig = Exclude<SourceConfig, GoogleConfig>;

const stdio = (command: string, args: string[] = []): EditableConfig => ({
  kind: "stdio",
  command,
  args,
  env: { TOKEN: "synthetic" },
});

const openApi: EditableConfig = {
  kind: "openapi",
  spec: "https://api.example.com/openapi.json",
  baseUrl: "https://api.example.com",
  headers: { "X-Test": "synthetic" },
  query: { api_key: "synthetic", "filter[a]=b": "two words", " spaced ": "" },
};

const saveUnchanged = (config: EditableConfig) => {
  const visible = redactConfig(config);
  if (visible.kind === "google") throw new Error("Unexpected config");
  return restoreHiddenSecrets(sourceConfigSchema.parse(sourceDraftSchema.parse(draftFromConfig(visible))), config);
};

const typed = (command: string) => sourceDraftSchema.safeParse({ ...emptyDraft("stdio"), command });

describe("saving a connector without changes", () => {
  test.each<[string, EditableConfig]>([
    ["openapi query", openApi],
    ["remote mcp", { kind: "mcp", url: "https://mcp.example.com/mcp", headers: { Authorization: "synthetic" } }],
    ["plain arguments", stdio("npx", ["-y", "server", "--port=1"])],
    ["arguments with spaces", stdio("node", ["--name", "two  words", " edge ", "tab\there"])],
    ["empty arguments", stdio("node", ["", "--value", ""])],
    ["quotes", stdio("node", ['{"a": "b"}', "it's", `both ' and "`, "$'x'"])],
    ["backslashes", stdio("node", ["C:\\tools\\new", "\\\\host\\share dir\\", '\\"', "\\", "a\\nb c"])],
    ["line breaks", stdio("node", ["-e", "one\ntwo\r\nit's \\n three"])],
    ["shell syntax", stdio("node", ["$(echo no)", "`echo no`", "$HOME", "a;b", "*"])],
    ["a command path with spaces", stdio("/opt/my tools/server", ["run"])],
  ])("keeps %s", (_, config) => {
    expect(saveUnchanged(config)).toEqual(ok(config));
  });

  test("shows line breaks in a single line field", () => {
    expect(draftFromConfig(stdio("node", ["one\r\ntwo"])).command).not.toMatch(/[\r\n]/);
  });

  test("never puts the stored query value in the draft", () => {
    expect(JSON.stringify(draftFromConfig(redactConfig(openApi) as EditableConfig))).not.toContain("synthetic");
  });
});

describe("editing a connector", () => {
  test("still asks for the hidden query again when the address changes", () => {
    const draft = draftFromConfig(redactConfig(openApi) as EditableConfig);
    const next = sourceDraftSchema.parse({ ...draft, headers: "", spec: "https://other.example.com/openapi.json" });
    expect(restoreHiddenSecrets(next, openApi).error?.code).toBe("INVALID_INPUT");
  });

  test.each<[string, string[]]>([
    ["node a  b", ["a", "b"]],
    [`node --name="two words" 'x y'`, ["--name=two words", "x y"]],
    ["node C:\\tools\\x", ["C:\\tools\\x"]],
  ])("reads %s", (command, args) => {
    expect(typed(command).data).toMatchObject({ kind: "stdio", command: "node", args });
  });

  test.each(['node "open', "node 'open", "node $'open", "", '""'])("rejects %s", (command) => {
    expect(typed(command).success).toBe(false);
  });

  test("explains an unclosed quote without repeating the command", () => {
    expect(typed('node "open').error?.issues).toEqual([
      { code: "custom", path: ["command"], message: "sources.fields.unclosedQuote" },
    ]);
  });
});
