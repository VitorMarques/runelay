import { describe, expect, test } from "bun:test";
import { REVIEW_MARKER, reviewCommunityCatalog } from "@/modules/catalog/utils/community-review";
import type { ProbeResult } from "@/modules/catalog/utils/mcp-probe";
import { builtInCatalog, communityFile } from "./fixtures";

const probing = (results: Record<string, ProbeResult>) => {
  const probed: string[] = [];
  const probe = async (url: string) => {
    probed.push(url);
    return results[url] ?? { ok: false as const, reason: "unexpected" };
  };
  return { probed, probe };
};

describe("reviewCommunityCatalog", () => {
  test("passes a new entry whose probe matches and skips unchanged ones", async () => {
    const unchanged = communityFile({ id: "old-one", url: "https://old.example.org/mcp" });
    const added = communityFile();
    const { probed, probe } = probing({
      "https://mcp.acme-crm.example.org/mcp": { ok: true, auth: "oauth", server: null, tools: [] },
    });
    const review = await reviewCommunityCatalog({
      files: [unchanged, added],
      baseFiles: [unchanged],
      builtIn: builtInCatalog,
      probe,
    });
    expect(probed).toEqual(["https://mcp.acme-crm.example.org/mcp"]);
    expect(review.ok).toBe(true);
    expect(review.markdown.startsWith(REVIEW_MARKER)).toBe(true);
    expect(review.markdown).toContain("### Catalog review: passed");
    expect(review.markdown).toContain("| acme-crm | Acme CRM | oauth | oauth | - | pass |");
  });

  test("passes and says when nothing needs a probe", async () => {
    const review = await reviewCommunityCatalog({
      files: [],
      baseFiles: [],
      builtIn: builtInCatalog,
      probe: probing({}).probe,
    });
    expect(review.ok).toBe(true);
    expect(review.markdown).toContain("No new or changed community entries to probe.");
  });

  test("fails on auth mismatches, missing tools, unreachable servers and schema errors, escaping the text", async () => {
    const files = [
      communityFile({
        id: "mismatch",
        url: "https://mismatch.example.org/mcp",
        name: "Mis|match <b>@octocat</b> & co",
      }),
      communityFile({ id: "empty-none", url: "https://empty.example.org/mcp", auth: "none", tools: [] }),
      communityFile({ id: "down", url: "https://down.example.org/mcp", auth: "none" }),
      communityFile({ id: "good-none", url: "https://good.example.org/mcp", auth: "none" }),
      { name: "@someone.json", content: "{" },
    ];
    const { probe } = probing({
      "https://mismatch.example.org/mcp": { ok: true, auth: "api_key", server: null, tools: [] },
      "https://empty.example.org/mcp": { ok: true, auth: "none", server: null, tools: [] },
      "https://down.example.org/mcp": { ok: false, reason: "The server answered HTTP 500 to initialize" },
      "https://good.example.org/mcp": {
        ok: true,
        auth: "none",
        server: { name: "Good", version: "1" },
        tools: [{ name: "a", description: null }],
      },
    });
    const review = await reviewCommunityCatalog({ files, baseFiles: [], builtIn: builtInCatalog, probe });
    expect(review.ok).toBe(false);
    expect(review.markdown).toContain("### Catalog review: failed");
    expect(review.markdown).toContain(
      "| mismatch | Mis\\|match &lt;b>&#64;octocat&lt;/b> &amp; co | oauth | api_key | - | fail |",
    );
    expect(review.markdown).toContain("| empty-none | Acme CRM | none | none | 0 | fail |");
    expect(review.markdown).toContain("| down | Acme CRM | none | unreachable | - | fail |");
    expect(review.markdown).toContain("| good-none | Acme CRM | none | none | 1 | pass |");
    expect(review.markdown).toContain("- &#64;someone.json: is not valid JSON");
    expect(review.markdown).toContain('- mismatch.json: declares auth "oauth" but the server answered as "api_key"');
    expect(review.markdown).toContain("- empty-none.json: the server lists no tools");
    expect(review.markdown).toContain("- empty-none.json: tools must list the server tools when auth is none");
    expect(review.markdown).toContain("- down.json: probe failed: The server answered HTTP 500 to initialize");
  });
});
