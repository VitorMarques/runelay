/// <reference types="bun" />
import { afterAll, afterEach, beforeEach, expect, test } from "bun:test";
import { GlassArt } from "../glass-art";

const FRAME_MS = 1000 / 60;
const GLOBALS = [
  "window",
  "document",
  "performance",
  "requestAnimationFrame",
  "cancelAnimationFrame",
  "ResizeObserver",
  "MutationObserver",
];
const originals = new Map(GLOBALS.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));

const define = (key: string, value: unknown) =>
  Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });

let now = 0;
let nextFrame = 1;
let dark = false;
let draws: { time: number; light: number; width: number }[] = [];
const frames = new Map<number, () => void>();
const resizeListeners = new Set<() => void>();
const themeListeners = new Set<() => void>();
const motionListeners = new Set<() => void>();
const motion = {
  matches: false,
  addEventListener: (_type: string, listener: () => void) => motionListeners.add(listener),
  removeEventListener: (_type: string, listener: () => void) => motionListeners.delete(listener),
};

const observerFor = (listeners: Set<() => void>) =>
  class {
    constructor(private readonly listener: () => void) {}
    observe() {
      listeners.add(this.listener);
    }
    disconnect() {
      listeners.delete(this.listener);
    }
  };

const emit = (listeners: Set<() => void>) => {
  for (const listener of listeners) listener();
};

const advance = (count: number) => {
  for (let i = 0; i < count; i++) {
    now += FRAME_MS;
    const pending = [...frames.values()];
    frames.clear();
    for (const callback of pending) callback();
  }
};

const createCanvas = () => {
  const uniforms = new Map<string, number>();
  const canvas = { width: 0, height: 0, clientWidth: 400, clientHeight: 300, getContext: (): unknown => gl };
  const noop = () => undefined;
  const gl = {
    createShader: () => ({}),
    createProgram: () => ({}),
    createBuffer: () => ({}),
    getAttribLocation: () => 0,
    getUniformLocation: (_program: unknown, name: string) => name,
    uniform1f: (name: string, value: number) => uniforms.set(name, value),
    drawArrays: () =>
      draws.push({ time: uniforms.get("uTime") ?? -1, light: uniforms.get("uLight") ?? -1, width: canvas.width }),
    shaderSource: noop,
    compileShader: noop,
    attachShader: noop,
    linkProgram: noop,
    useProgram: noop,
    bindBuffer: noop,
    bufferData: noop,
    enableVertexAttribArray: noop,
    vertexAttribPointer: noop,
    uniform2f: noop,
    uniform3fv: noop,
    viewport: noop,
  };
  return canvas;
};

let stop = () => {};

const mount = (reduced: boolean) => {
  motion.matches = reduced;
  const canvas = createCanvas();
  stop = GlassArt().props.children[0].props.ref(canvas);
  emit(resizeListeners);
  return canvas;
};

beforeEach(() => {
  now = 0;
  dark = false;
  draws = [];
  frames.clear();
  define("window", { devicePixelRatio: 1, matchMedia: () => motion });
  define("document", { documentElement: { classList: { contains: () => dark } } });
  define("performance", { now: () => now });
  define("requestAnimationFrame", (callback: () => void) => {
    frames.set(nextFrame, callback);
    return nextFrame++;
  });
  define("cancelAnimationFrame", (id: number) => frames.delete(id));
  define("ResizeObserver", observerFor(resizeListeners));
  define("MutationObserver", observerFor(themeListeners));
});

afterEach(() => stop());

afterAll(() => {
  for (const [key, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

test("draws every frame when motion is allowed", () => {
  mount(false);
  advance(600);
  expect(draws).toHaveLength(601);
  expect(draws[90]?.time).toBeCloseTo(0.25);
});

test("stays idle with reduced motion", () => {
  mount(true);
  advance(600);
  expect(draws).toHaveLength(2);
  expect(draws.at(-1)).toEqual({ time: 0, light: 1, width: 400 });
  expect(frames.size).toBe(0);
});

test("redraws once on resize and theme change with reduced motion", () => {
  const canvas = mount(true);
  advance(10);
  draws = [];
  canvas.clientWidth = 640;
  emit(resizeListeners);
  expect(draws).toEqual([{ time: 0, light: 1, width: 640 }]);
  dark = true;
  emit(themeListeners);
  advance(10);
  expect(draws).toEqual([
    { time: 0, light: 1, width: 640 },
    { time: 0, light: 0, width: 640 },
  ]);
});

test("follows the motion preference while mounted", () => {
  mount(false);
  advance(90);
  motion.matches = true;
  emit(motionListeners);
  expect(draws.at(-1)?.time).toBe(0);
  draws = [];
  advance(60);
  expect(draws).toHaveLength(0);
  motion.matches = false;
  emit(motionListeners);
  expect(draws.at(-1)?.time).toBe(0);
  advance(90);
  expect(draws).toHaveLength(91);
  expect(draws.at(-1)?.time).toBeCloseTo(0.25);
});

test.each([false, true])("releases frames and listeners on unmount (reduced: %p)", (reduced) => {
  mount(reduced);
  stop();
  draws = [];
  advance(10);
  expect(draws).toHaveLength(0);
  expect(frames.size + resizeListeners.size + themeListeners.size + motionListeners.size).toBe(0);
});
