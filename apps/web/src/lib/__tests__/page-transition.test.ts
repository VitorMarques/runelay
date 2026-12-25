/// <reference types="bun" />
import { afterAll, beforeEach, describe, expect, jest, mock, test } from "bun:test";

const originals = new Map(
  ["window", "document", "navigator", "requestAnimationFrame"].map((key) => [
    key,
    Object.getOwnPropertyDescriptor(globalThis, key),
  ]),
);

const storage = new Map<string, string>();
const classes = new Set<string>();
const root = {
  lang: "",
  classList: { toggle: (name: string, on: boolean) => (on ? classes.add(name) : classes.delete(name)) },
};
let reducedMotion = false;
let rejectEnglish = false;

const define = (key: string, value: unknown) =>
  Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });

define("window", {
  localStorage: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  },
  matchMedia: (query: string) => ({ matches: query.includes("reduced-motion") && reducedMotion }),
});
define("document", { documentElement: root });
define("navigator", { language: "pt-BR" });
define("requestAnimationFrame", (callback: () => void) => setTimeout(callback, 16));

mock.module("../i18n/dictionary", () => ({
  DICTIONARIES: {},
  loadDictionary: async (locale: string) => {
    if (locale === "en" && rejectEnglish) throw new Error("offline");
  },
}));

const { runPageTransition } = await import("../page-transition");
const { setTheme } = await import("../theme");
const { getLocale, setLocale } = await import("../i18n/locale");

jest.useFakeTimers();

const settle = () => jest.advanceTimersByTime(1000);

beforeEach(async () => {
  settle();
  reducedMotion = false;
  rejectEnglish = false;
  setTheme("light");
  await setLocale("pt-BR");
  settle();
});

afterAll(() => {
  jest.useRealTimers();
  mock.restore();
  for (const [key, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

describe("page transition", () => {
  test.each([
    ["regular", false, 150],
    ["reduced", true, 70],
  ])("runs every action in order after the %s cover", (_name, reduced, cover) => {
    reducedMotion = reduced;
    const calls: number[] = [];
    runPageTransition(() => calls.push(1));
    jest.advanceTimersByTime(cover - 1);
    runPageTransition(() => calls.push(2));
    runPageTransition(() => calls.push(3));
    expect(calls).toEqual([]);
    jest.advanceTimersByTime(17);
    expect(calls).toEqual([1, 2, 3]);
  });

  test("runs an action requested while the cover is being removed", () => {
    const calls: number[] = [];
    runPageTransition(() => calls.push(1));
    jest.advanceTimersByTime(170);
    expect(calls).toEqual([1]);
    runPageTransition(() => calls.push(2));
    settle();
    expect(calls).toEqual([1, 2]);
  });

  test("applies and stores locale and theme in either order", async () => {
    await setLocale("en");
    setTheme("dark");
    settle();
    expect([getLocale(), root.lang, storage.get("runelay-locale")]).toEqual(["en", "en", "en"]);
    expect([classes.has("dark"), storage.get("runelay-theme")]).toEqual([true, "dark"]);

    setTheme("light");
    await setLocale("zh-CN");
    settle();
    expect([getLocale(), root.lang, storage.get("runelay-locale")]).toEqual(["zh-CN", "zh-CN", "zh-CN"]);
    expect([classes.has("dark"), storage.get("runelay-theme")]).toEqual([false, "light"]);
  });

  test("keeps the last locale when the choice is reverted before the cover ends", async () => {
    await setLocale("en");
    await setLocale("pt-BR");
    settle();
    expect([getLocale(), storage.get("runelay-locale")]).toEqual(["pt-BR", "pt-BR"]);
  });

  test("allows another attempt after a dictionary fails to load", async () => {
    rejectEnglish = true;
    await expect(setLocale("en")).rejects.toThrow("offline");
    rejectEnglish = false;
    await setLocale("en");
    settle();
    expect(getLocale()).toBe("en");
  });
});
