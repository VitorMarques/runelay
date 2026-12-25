/// <reference types="bun" />
import { afterAll, afterEach, beforeEach, describe, expect, jest, test } from "bun:test";
import { Window } from "happy-dom";
import { act, startTransition, use } from "react";
import type { Root } from "react-dom/client";

const KEYS = ["window", "document", "navigator", "IS_REACT_ACT_ENVIRONMENT"];
const originals = new Map(KEYS.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
const dom = new Window();
const values = [dom, dom.document, dom.navigator, true];
KEYS.forEach((key, index) => {
  Object.defineProperty(globalThis, key, { value: values[index], configurable: true, writable: true });
});

const { createRoot } = await import("react-dom/client");
const { SearchField } = await import("../search-field");

let root: Root;
let searches: string[];

const render = (value: string, key = "list") =>
  act(() =>
    root.render(<SearchField key={key} value={value} onSearch={(next) => searches.push(next)} placeholder="Search" />),
  );

const never = new Promise<never>(() => {});
const Suspended = () => use(never);

const input = () => {
  const node = document.querySelector("input");
  if (!node) throw new Error("input not rendered");
  return node;
};

const type = (text: string, caret = text.length) =>
  act(() => {
    const node = input();
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node), "value")?.set?.call(node, text);
    node.setSelectionRange(caret, caret);
    node.dispatchEvent(new window.Event("input", { bubbles: true }));
  });

const wait = (ms: number) => act(() => jest.advanceTimersByTime(ms));

beforeEach(async () => {
  jest.useFakeTimers();
  searches = [];
  const host = document.createElement("div");
  document.body.replaceChildren(host);
  root = createRoot(host);
  await render("");
});

afterEach(async () => {
  await act(() => root.unmount());
  jest.useRealTimers();
});

afterAll(() => {
  for (const [key, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

describe("search field", () => {
  test("searches once with the last text", async () => {
    await type("a");
    await wait(279);
    await type("ab ");
    await wait(279);
    expect(searches).toEqual([]);
    await wait(1);
    expect(searches).toEqual(["ab"]);
  });

  test("drops the pending search on unmount", async () => {
    await type("old");
    await act(() => root.render(null));
    await wait(1000);
    expect(searches).toEqual([]);
  });

  test("drops the pending search when the key changes", async () => {
    await type("old");
    await render("", "members");
    await wait(1000);
    expect(searches).toEqual([]);
    expect(input().value).toBe("");
  });

  test("adopts an external value and drops the pending search", async () => {
    await render("first");
    await type("first draft");
    await render("second");
    expect(input().value).toBe("second");
    await wait(1000);
    expect(searches).toEqual([]);
    await render("");
    expect(input().value).toBe("");
  });

  test("keeps typing, focus and caret when earlier searches arrive late", async () => {
    const node = input();
    node.focus();
    await type("a");
    await wait(280);
    await type("ab");
    await wait(280);
    await type("abXc ", 3);
    await render("a");
    await render("ab");
    expect(input()).toBe(node);
    expect(document.activeElement).toBe(node);
    expect([node.value, node.selectionStart, node.selectionEnd]).toEqual(["abXc ", 3, 3]);
    await wait(280);
    expect(searches).toEqual(["a", "ab", "abXc"]);
    await render("abXc");
    expect([node.value, node.selectionStart]).toEqual(["abXc ", 3]);
  });

  test("adopts an earlier search again after its result was already shown", async () => {
    await type("a");
    await wait(280);
    await render("a");
    await type("ab");
    await wait(280);
    await render("ab");
    await render("a");
    expect(input().value).toBe("a");
  });

  test("keeps the pending search when a concurrent render is not committed", async () => {
    await type("draft");
    await act(() =>
      startTransition(() =>
        root.render([
          <SearchField key="list" value="other" onSearch={(next) => searches.push(next)} placeholder="Search" />,
          <Suspended key="suspended" />,
        ]),
      ),
    );
    expect(input().value).toBe("draft");
    await wait(280);
    expect(searches).toEqual(["draft"]);
  });

  test("searches with the filter chosen while typing", async () => {
    const renderFilter = (filter: string) =>
      act(() =>
        root.render(
          <SearchField value="" onSearch={(next) => searches.push(`${filter}:${next}`)} placeholder="Search" />,
        ),
      );
    await renderFilter("all");
    await type("mail");
    await renderFilter("enabled");
    await wait(280);
    expect(searches).toEqual(["enabled:mail"]);
  });

  test("repeating the same text does not forget an earlier search", async () => {
    await type("a");
    await wait(280);
    for (let count = 0; count < 10; count++) {
      await type(count % 2 ? "ab" : "ab ");
      await wait(280);
    }
    await type("abc");
    await render("a");
    expect(input().value).toBe("abc");
  });

  test("remembers only the latest unanswered searches", async () => {
    for (let count = 1; count <= 9; count++) {
      await type(`q${count}`);
      await wait(280);
    }
    await render("q1");
    expect(input().value).toBe("q1");
  });
});
