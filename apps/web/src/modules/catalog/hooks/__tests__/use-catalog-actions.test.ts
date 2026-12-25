/// <reference types="bun" />
import { afterAll, beforeEach, describe, expect, spyOn, test } from "bun:test";
import type { CatalogAuth, CatalogConnectorView, CatalogView } from "@runelay/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRootRoute, createRouter, RouterContextProvider } from "@tanstack/react-router";
import { createElement } from "react";
import { renderToString } from "react-dom/server";

const originals = new Map(
  ["window", "document", "navigator", "fetch"].map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]),
);

const LOGIN_URL = "https://login.example/authorize";
const requests: string[] = [];
const assigned: string[] = [];
let opened = 0;
let closed = 0;
let blocked = false;
let authorizationUrl: string | null = LOGIN_URL;
let failing = "";
let tab = { opener: {}, location: { href: "" }, close: () => closed++ };

const define = (key: string, value: unknown) =>
  Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });

define("window", {
  localStorage: {
    getItem: (key: string) => (key === "runelay-sound" ? "off" : null),
    setItem: () => {},
    removeItem: () => {},
  },
  matchMedia: () => ({ matches: false }),
  location: { pathname: "/catalog", assign: (url: string) => assigned.push(url) },
  open: () => {
    opened++;
    return blocked ? null : tab;
  },
});
define("document", { documentElement: { lang: "", classList: { toggle: () => {} } } });
define("navigator", { language: "en" });
define("fetch", async (path: string) => {
  requests.push(path);
  if (path === failing)
    return Response.json({ data: null, error: { code: "INTERNAL", message: "offline", status: 500 } }, { status: 500 });
  if (path === "/v1/catalog/install")
    return Response.json({ data: { name: "acme", status: "ok", error: null }, error: null });
  return Response.json({ data: { authorizationUrl }, error: null });
});

const { useCatalogActions } = await import("../use-catalog-actions");
const toastSpy = spyOn(await import("@/lib/toast"), "toast").mockImplementation(() => {});

const INSTALL = "/v1/catalog/install";
const OAUTH = "/v1/sources/acme/oauth";

const connectorWith = (auth: CatalogAuth): CatalogConnectorView => ({
  id: "acme",
  name: "Acme",
  description: "",
  url: "https://acme.example/mcp",
  icon: null,
  auth,
  tokenUrl: null,
  featured: false,
  installed: false,
  sourceName: null,
  status: null,
});

type Actions = ReturnType<typeof useCatalogActions>;

interface ProbeProps {
  connector: CatalogConnectorView;
  onRender: (actions: Actions) => void;
}

const Probe = ({ connector, onRender }: ProbeProps) => {
  onRender(useCatalogActions(connector));
  return null;
};

const renderActions = (client: QueryClient, connector: CatalogConnectorView) => {
  const router = createRouter({ routeTree: createRootRoute(), history: createMemoryHistory() });
  const rendered: Actions[] = [];
  const probe = createElement(Probe, { connector, onRender: (actions) => rendered.push(actions) });
  renderToString(RouterContextProvider({ router, children: createElement(QueryClientProvider, { client }, probe) }));
  const [actions] = rendered;
  if (!actions) throw new Error("hook did not render");
  return actions;
};

const run = async (auth: CatalogAuth, action: "startInstall" | "startReconnect" = "startInstall") => {
  const client = new QueryClient();
  const connector = connectorWith(auth);
  client.setQueryData<CatalogView>(["catalog", ""], {
    sections: [{ id: "popular", title: "", items: [connector] }],
  });
  renderActions(client, connector)[action]();
  const [mutation] = client.getMutationCache().getAll();
  while (mutation?.state.status === "pending") await Bun.sleep(1);
  const installed = client.getQueryData<CatalogView>(["catalog", ""])?.sections[0]?.items[0]?.installed;
  client.clear();
  return { status: mutation?.state.status, installed };
};

beforeEach(() => {
  toastSpy.mockClear();
  requests.length = 0;
  assigned.length = 0;
  opened = 0;
  closed = 0;
  blocked = false;
  authorizationUrl = LOGIN_URL;
  failing = "";
  tab = { opener: {}, location: { href: "" }, close: () => closed++ };
});

afterAll(() => {
  toastSpy.mockRestore();
  for (const [key, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

describe("catalog install", () => {
  test("signs in on the current tab when the popup is blocked", async () => {
    blocked = true;
    await run("oauth");
    expect(requests).toEqual([INSTALL, OAUTH]);
    expect(assigned).toEqual([LOGIN_URL]);
  });

  test("signs in on the new tab when the popup opens", async () => {
    await run("oauth");
    expect(requests).toEqual([INSTALL, OAUTH]);
    expect(tab.location.href).toBe(LOGIN_URL);
    expect(assigned).toEqual([]);
  });

  test("stays on the page when no login is needed and the popup is blocked", async () => {
    blocked = true;
    authorizationUrl = null;
    expect(await run("oauth")).toEqual({ status: "success", installed: true });
    expect(requests).toEqual([INSTALL, OAUTH]);
    expect(assigned).toEqual([]);
  });

  test("restores the catalog when login fails to start and the popup is blocked", async () => {
    blocked = true;
    failing = OAUTH;
    expect(await run("oauth")).toEqual({ status: "error", installed: false });
    expect(assigned).toEqual([]);
  });

  test("closes the new tab when the install fails", async () => {
    failing = INSTALL;
    expect(await run("oauth")).toEqual({ status: "error", installed: false });
    expect(requests).toEqual([INSTALL]);
    expect(closed).toBe(1);
  });

  test.each(["api_key", "none"] as const)("never starts a login for %s connectors", async (auth) => {
    expect(await run(auth)).toEqual({ status: "success", installed: true });
    expect(requests).toEqual([INSTALL]);
    expect([opened, assigned.length]).toEqual([0, 0]);
  });

  test("reconnects on the current tab when the popup is blocked", async () => {
    blocked = true;
    await run("oauth", "startReconnect");
    expect(requests).toEqual([OAUTH]);
    expect(assigned).toEqual([LOGIN_URL]);
  });

  test("announces the install only when there is no login to finish", async () => {
    blocked = true;
    await run("oauth");
    expect(toastSpy).not.toHaveBeenCalled();
    await run("none");
    expect(toastSpy).toHaveBeenCalledTimes(1);
  });
});
