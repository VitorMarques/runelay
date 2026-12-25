/// <reference types="bun" />
import { afterAll, afterEach, beforeEach, describe, expect, mock, spyOn, test } from "bun:test";
import { INVITATION_LABEL_MAX, listTeamQuerySchema, type MeView } from "@runelay/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as React from "react";
import { isValidElement, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import type { TeamFilter } from "@/modules/teams/api/teams.api";

const globals = { navigator: { language: "en" }, document: { documentElement: { lang: "en" } } };
const originals = Object.keys(globals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
for (const [key, value] of Object.entries(globals)) {
  Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
}

const { useSyncExternalStore } = React;
mock.module("react", () => ({
  ...React,
  useSyncExternalStore: (
    subscribe: (listener: () => void) => () => void,
    snapshot: () => unknown,
    serverSnapshot = snapshot,
  ) => useSyncExternalStore(subscribe, snapshot, serverSnapshot),
}));

const { loadDictionary } = await import("@/lib/i18n/dictionary");
await loadDictionary("en");
const { api } = await import("@/lib/api-client");
const { teamQuery } = await import("@/modules/teams/api/teams.api");
const { Route } = await import("@/routes/_app/members/index");
const { MemberTable } = await import("../member-table");

const me = {} as MeView;
const filter: TeamFilter = { query: "ana", status: "invited" };
const get = spyOn(api, "get");

let queryClient: QueryClient;
let view: ReactNode;

function Probe() {
  view = MemberTable({ me, filter });
  return view;
}

const render = () =>
  renderToString(
    <QueryClientProvider client={queryClient}>
      <Probe />
    </QueryClientProvider>,
  );

const findRetry = (node: ReactNode): (() => void) | undefined => {
  if (Array.isArray(node)) return node.map(findRetry).find(Boolean);
  if (!isValidElement<{ onClick?: () => void; action?: ReactNode; children?: ReactNode }>(node)) return undefined;
  const { onClick, action, children } = node.props;
  return onClick ?? findRetry(action) ?? findRetry(children);
};

beforeEach(() => {
  get.mockReset();
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: false } } });
});

afterEach(() => queryClient.clear());

afterAll(() => {
  get.mockRestore();
  for (const [key, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

describe("member table", () => {
  test("shows the skeleton while the first load is pending", () => {
    const html = render();
    expect(html).toContain("animate-");
    expect(html).not.toContain('role="alert"');
  });

  test("shows the error and retries with the same filter", async () => {
    get.mockRejectedValueOnce(new Error("offline"));
    await queryClient.prefetchQuery(teamQuery(filter));

    const html = render();
    expect(html).toContain('role="alert"');
    expect(html).toContain("offline");

    get.mockResolvedValueOnce([]);
    findRetry(view)?.();
    await Bun.sleep(0);

    expect(get.mock.calls).toEqual([
      ["/organizations/members?query=ana&status=invited"],
      ["/organizations/members?query=ana&status=invited"],
    ]);
    expect(render()).not.toContain('role="alert"');
  });

  test("keeps loaded data when a refresh fails", async () => {
    queryClient.setQueryData(teamQuery(filter).queryKey, []);
    get.mockRejectedValueOnce(new Error("offline"));
    await queryClient.refetchQueries({ queryKey: teamQuery(filter).queryKey });
    expect(render()).not.toContain('role="alert"');
  });
});

describe("members search", () => {
  const { validateSearch } = Route.options;
  const parse = (q: unknown) => (typeof validateSearch === "function" ? validateSearch({ q }) : undefined);

  test("keeps the query within the server limit", () => {
    const query = "x".repeat(INVITATION_LABEL_MAX);
    expect(listTeamQuerySchema.safeParse({ query: `${query}x` }).success).toBe(false);
    expect(listTeamQuerySchema.safeParse({ query }).success).toBe(true);
    expect(parse(`${query}x`)).toMatchObject({ q: query });
    expect(parse("ana")).toMatchObject({ q: "ana" });
    expect(parse(undefined)).toMatchObject({ q: undefined });
  });
});
