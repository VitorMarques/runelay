import { expect, test } from "bun:test";
import {
  insertSource,
  listEnabledSources,
  listSources,
  listSourceViews,
  updateEnabled,
  updateSourceOwner,
  updateStatus,
} from "@/modules/sources/repositories/source.repository";

test("gateway metadata matches enabled sources and views in name order for each viewer", () => {
  const organizationId = "org-gateway-metadata";
  const config = { kind: "mcp", url: "https://example.com/mcp", headers: {} } as const;
  for (const name of ["shared", "mine", "other", "disabled"]) {
    expect(insertSource(organizationId, { name, config }).error).toBeNull();
  }
  expect(insertSource("other-org-gateway", { name: "unrelated", config }).error).toBeNull();
  updateEnabled({ organizationId, name: "disabled" }, false);
  updateSourceOwner({ organizationId, name: "mine" }, "owner");
  updateSourceOwner({ organizationId, name: "other" }, "teammate");
  updateStatus({ organizationId, name: "mine" }, { status: "ok", error: null, toolCount: 7 });
  updateStatus({ organizationId, name: "shared" }, { status: "needs_auth", error: "expired" });

  for (const viewerId of [null, "owner", "teammate", "stranger"]) {
    const listed = listEnabledSources(organizationId, viewerId);
    expect(listed.error).toBeNull();
    for (const result of [
      listSources(organizationId, viewerId),
      listSourceViews(organizationId, undefined, viewerId),
    ]) {
      if (result.error) throw new Error(result.error.message);
      const expected = result.data
        .filter((source) => source.enabled)
        .map(({ name, status, toolCount }) => ({ organizationId, name, status, toolCount }));
      expect(listed.data).toEqual(expected);
    }
  }
});
