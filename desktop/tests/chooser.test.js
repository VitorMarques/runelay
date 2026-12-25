import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { chooserOptions, listedServers } from "../server-choice.js";

const source = readFileSync(new URL("../chooser/chooser.js", import.meta.url), "utf8");
const saved = [
  { id: "local", name: "Este computador", kind: "local" },
  { id: "vps", name: "vps.acme.com", kind: "remote", url: "https://vps.acme.com" },
  { id: "cloud", name: "acme.runelay.cloud", kind: "remote", url: "https://acme.runelay.cloud" },
];

class FakeElement {
  constructor(className = "", children = []) {
    Object.assign(this, {
      className,
      hidden: false,
      textContent: "",
      value: "",
      dataset: {},
      style: {},
      attributes: {},
    });
    this.listeners = {};
    this.classList = { add() {} };
    this.append(...children);
  }
  append(...children) {
    this.children = children;
    for (const child of children) child.parent = this;
  }
  setAttribute(name, value) {
    this.attributes[name] = value;
  }
  removeAttribute(name) {
    delete this.attributes[name];
  }
  toggleAttribute(name, on) {
    if (on) return this.setAttribute(name, "");
    this.removeAttribute(name);
  }
  addEventListener(type, listener) {
    this.listeners[type] = listener;
  }
  click() {
    return this.listeners.click();
  }
  focus() {}
  querySelector(selector) {
    return this.children.find(({ className }) => `.${className}` === selector);
  }
  querySelectorAll() {
    return this.querySelector(".copy").children;
  }
  before(node) {
    const { children } = this.parent;
    this.parent.append(...children.slice(0, children.indexOf(this)), node, ...children.slice(children.indexOf(this)));
  }
  replaceWith(node) {
    this.parent.append(...this.parent.children.map((child) => (child === this ? node : child)));
  }
  cloneNode() {
    const clone = new FakeElement(
      this.className,
      this.children.map((child) => child.cloneNode()),
    );
    clone.hidden = this.hidden;
    clone.attributes = { ...this.attributes };
    return clone;
  }
}

const option = () =>
  new FakeElement("card", [
    new FakeElement("icon-tile"),
    new FakeElement("copy", [new FakeElement(), new FakeElement()]),
  ]);

const openChooser = async (mode, active) => {
  const elements = { local: option(), "remote-toggle": option(), "cloud-card": new FakeElement() };
  const byId = (id) => {
    elements[id] ??= new FakeElement();
    return elements[id];
  };
  const options = new FakeElement("options", [elements.local, elements["cloud-card"]]);
  const document = {
    documentElement: {},
    body: new FakeElement(),
    getElementById: byId,
    querySelector: (selector) => (selector === ".options" ? options : new FakeElement()),
    querySelectorAll: () => [],
    addEventListener() {},
  };
  const requests = [];
  const context = {
    mode,
    options: chooserOptions(mode),
    servers: chooserOptions(mode).servers ? listedServers(saved, active) : [],
  };
  const window = {
    matchMedia: () => ({ matches: true }),
    runelayChooser: {
      context: async () => context,
      choose: async (request) => {
        requests.push(request);
        return { error: "stop" };
      },
    },
  };
  new Function("window", "document", "navigator", "requestAnimationFrame", source)(
    window,
    document,
    { language: "en" },
    () => {},
  );
  await Bun.sleep(0);
  return { local: elements.local, cards: options.children.slice(1, -1), proceed: byId("continue"), requests };
};

test.each([
  ["local", ["vps.acme.com", "acme.runelay.cloud"]],
  ["vps", ["This computer", "acme.runelay.cloud"]],
])("switching from %s shows every other saved server", async (active, names) => {
  const { local, cards } = await openChooser("switch", active);
  expect(local.hidden).toBe(true);
  expect(cards.filter(({ hidden }) => !hidden).map((card) => card.querySelectorAll()[0].textContent)).toEqual(names);
});

test("a saved server card selects and requests its own server", async () => {
  const { cards, proceed, requests } = await openChooser("switch", "local");
  cards[1].click();
  expect(cards.map(({ attributes }) => attributes["aria-pressed"])).toEqual(["false", "true"]);
  await proceed.click();
  expect(requests).toEqual([{ mode: "server", id: "cloud" }]);
});

test("the local option only shows on the first run", async () => {
  const setup = await openChooser("setup");
  const add = await openChooser("add", "local");
  expect([setup.local.hidden, setup.cards.length]).toEqual([false, 0]);
  expect([add.local.hidden, add.cards.length]).toEqual([true, 0]);
});
