import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { communityEntrySchema, communityJsonSchema, isPublicHttpsUrl } from "@runelay/shared";
import { BUILT_IN_CATALOG } from "@/modules/catalog/constants/catalog.constants";
import { catalogSections } from "@/modules/catalog/utils/catalog-index";
import {
  communitySections,
  normalizeCatalogUrl,
  validateCommunityFiles,
} from "@/modules/catalog/utils/community-catalog";
import { readCommunityFiles, readRegularFile } from "@/modules/catalog/utils/community-files";
import { builtInCatalog, communityEntry, communityFile } from "./fixtures";

const root = join(import.meta.dir, "../../../../../../..");

describe("community entry schema", () => {
  test("accepts the contract example and nullable fields left out", () => {
    expect(communityEntrySchema.safeParse(communityEntry()).success).toBe(true);
    const {
      tokenUrl: _token,
      icon: _icon,
      homepage: _homepage,
      repository: _repository,
      ...minimal
    } = communityEntry();
    expect(communityEntrySchema.safeParse({ ...minimal, submittedBy: { name: "Jane" } }).success).toBe(true);
  });

  test.each([
    ["an id with uppercase", { id: "Acme" }],
    [
      "a description with a link",
      { description: { en: "See https://acme.com now", "pt-BR": "Contatos do Acme aqui." } },
    ],
    ["a description with a bare domain", { description: { en: "Contacts from acme.com today", "pt-BR": "Contatos." } }],
    ["a description with emoji", { description: { en: "Contacts and deals 🚀", "pt-BR": "Contatos e negócios." } }],
    ["a short description", { description: { en: "Short", "pt-BR": "Contatos e negócios." } }],
    ["an http url", { url: "http://mcp.acme.com/mcp" }],
    ["an IPv4 url", { url: "https://10.0.0.1/mcp" }],
    ["an IPv6 url", { url: "https://[::1]/mcp" }],
    ["a localhost url", { url: "https://localhost/mcp" }],
    ["a private host", { url: "https://mcp.corp.internal/mcp" }],
    ["credentials in the url", { url: "https://user:pass@mcp.acme.com/mcp" }],
    ["an icon that is not an image", { icon: "https://acme.com/logo.gif" }],
    ["a tokenUrl without api_key", { tokenUrl: "https://acme.com/keys" }],
    ["an unknown category", { category: "games" }],
    ["an e-mail as the submitter", { submittedBy: { name: "jane@acme.com" } }],
    ["an invalid github handle", { submittedBy: { name: "Jane", github: "jane_doe" } }],
    ["an invalid date", { addedAt: "2026-02-30" }],
    ["an unknown field", { email: "jane@acme.com" }],
    ["too many tools", { tools: Array.from({ length: 201 }, (_, index) => `tool_${index}`) }],
  ])("rejects %s", (_label, overrides) => {
    expect(communityEntrySchema.safeParse(communityEntry(overrides)).success).toBe(false);
  });

  test("allows tokenUrl with api_key and rejects unparseable urls", () => {
    expect(
      communityEntrySchema.safeParse(communityEntry({ auth: "api_key", tokenUrl: "https://acme.com/keys" })).success,
    ).toBe(true);
    expect(isPublicHttpsUrl("https://")).toBe(false);
    expect(isPublicHttpsUrl("https://intranet/mcp")).toBe(false);
  });
});

describe("validateCommunityFiles", () => {
  test("accepts valid files, sorts them by id and drops $schema from the records", () => {
    const result = validateCommunityFiles(
      [communityFile({ id: "zeta-tools", url: "https://zeta.example.org/mcp" }), communityFile()],
      builtInCatalog,
    );
    expect(result.errors).toEqual([]);
    expect(result.entries.map((entry) => entry.id)).toEqual(["acme-crm", "zeta-tools"]);
    expect(result.records[0]).not.toHaveProperty("$schema");
    expect(result.records[0]).toMatchObject({ id: "acme-crm", auth: "oauth" });
  });

  test("reports every kind of problem with the file name", () => {
    const result = validateCommunityFiles(
      [
        { name: "notes.txt", content: "hello" },
        { name: "link.json", content: null },
        { name: "broken.json", content: "{" },
        communityFile({ name: "" }),
        communityFile({ id: "wrong-name", url: "https://wrong.example.org/mcp" }, "other.json"),
        communityFile({ id: "deepwiki", url: "https://deep.example.org/mcp" }),
        communityFile({ id: "wiki-copy", url: "https://MCP.deepwiki.com/mcp/" }),
        communityFile({ id: "acme-copy" }),
        { name: "root.json", content: "[]" },
      ],
      builtInCatalog,
    );
    expect(result.entries.map((entry) => entry.id)).toEqual(["acme-copy"]);
    expect(result.errors).toEqual([
      "acme-crm.json: name: Too small: expected string to have >=1 characters",
      "broken.json: is not valid JSON",
      'deepwiki.json: id "deepwiki" is already used by a built-in connector',
      "link.json: must be a regular file",
      "notes.txt: only .json files belong in catalog/community",
      "other.json: file name must be wrong-name.json",
      "root.json: (root): Invalid input: expected object, received array",
      "wiki-copy.json: url https://MCP.deepwiki.com/mcp/ is already in the built-in catalog",
    ]);
    const duplicate = validateCommunityFiles(
      [communityFile(), communityFile({ id: "acme-twin", url: "https://mcp.acme-crm.example.org/mcp/" })],
      builtInCatalog,
    );
    expect(duplicate.errors).toEqual([
      "acme-twin.json: url https://mcp.acme-crm.example.org/mcp/ is already listed by acme-crm.json",
    ]);
  });

  test("normalizes urls the way the catalog compares them", () => {
    expect(normalizeCatalogUrl("  HTTPS://Mcp.Acme.com/mcp// ")).toBe("https://mcp.acme.com/mcp");
  });
});

describe("communitySections", () => {
  test("maps valid entries to a Comunidade section with the pt-BR description", () => {
    const sections = communitySections(
      [
        communityEntry({ auth: "api_key", tokenUrl: "https://acme.com/keys" }),
        communityEntry({ id: "plain", url: "https://plain.example.org/mcp", icon: null, auth: "none" }),
      ],
      builtInCatalog,
    );
    expect(sections).toEqual([
      {
        id: "community",
        title: "Comunidade",
        items: [
          {
            id: "acme-crm",
            name: "Acme CRM",
            description: "Contatos, negócios e notas do Acme.",
            url: "https://mcp.acme-crm.example.org/mcp",
            icon: "https://acme-crm.example.org/logo.svg",
            auth: "api_key",
            tokenUrl: "https://acme.com/keys",
          },
          {
            id: "plain",
            name: "Acme CRM",
            description: "Contatos, negócios e notas do Acme.",
            url: "https://plain.example.org/mcp",
            icon: null,
            auth: "none",
          },
        ],
      },
    ]);
  });

  test("drops invalid entries and collisions, and returns no section when nothing is left", () => {
    expect(
      communitySections(
        [
          { id: "broken" },
          communityEntry({ id: "deepwiki" }),
          communityEntry({ id: "wiki-copy", url: "https://mcp.deepwiki.com/mcp" }),
          communityEntry(),
          communityEntry({ url: "https://other.example.org/mcp" }),
        ],
        builtInCatalog,
      ).flatMap((section) => section.items.map((item) => item.id)),
    ).toEqual(["acme-crm"]);
    expect(communitySections([], builtInCatalog)).toEqual([]);
    expect(communitySections([null, "text", 1], builtInCatalog)).toEqual([]);
  });

  test("keeps an entry that carries a field this version does not know", () => {
    const [section] = communitySections([communityEntry({ rating: 5 })], builtInCatalog);
    expect(section?.items.map((item) => item.id)).toEqual(["acme-crm"]);
  });
});

describe("committed catalog files", () => {
  test("catalog/community is valid and ships in the catalog", () => {
    const catalog = validateCommunityFiles(readCommunityFiles(join(root, "catalog/community")), BUILT_IN_CATALOG);
    expect(catalog.errors).toEqual([]);
    expect(catalogSections().slice(0, BUILT_IN_CATALOG.length)).toEqual(BUILT_IN_CATALOG);
    expect(
      catalogSections()
        .slice(BUILT_IN_CATALOG.length)
        .flatMap((section) => section.items.map((item) => item.id))
        .toSorted(),
    ).toEqual(catalog.entries.map((entry) => entry.id).toSorted());
  });

  test("community.schema.json matches the zod schema", () => {
    expect(readRegularFile(join(root, "catalog/community.schema.json"))).toBe(
      `${JSON.stringify(communityJsonSchema(), null, 2)}\n`,
    );
  });
});
