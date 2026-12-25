import { afterAll, afterEach, beforeEach, expect, mock, test } from "bun:test";
import { EventEmitter } from "node:events";
import * as fs from "node:fs";
import * as http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = fs;
const listeners = new Map();
mock.module("node:fs", () => ({
  ...fs,
  watch: (directory, ...rest) => {
    listeners.set(directory, rest.at(-1));
    return Object.assign(new EventEmitter(), { close: () => listeners.delete(directory) });
  },
}));
let sizeCheck = null;
mock.module("node:http", () => ({
  ...http,
  request: (url, options) => sizeCheck?.(url, options) ?? http.request(url, options),
}));
const { createSkillSync, encodePayload, encodeSkill, packBatches } = await import("../skills-sync.js");

const DEFAULT_TARGET = 25 * 1024 * 1024;
const ENVELOPE_BYTES = Buffer.byteLength(JSON.stringify({ skills: [] }));
const LIMIT = 26 * 1024;
const FILE_BYTES = 200;
const base = mkdtempSync(join(tmpdir(), "runelay-skills-payload-"));
const realFetch = globalThis.fetch;
const realSetTimeout = globalThis.setTimeout;
const realClearTimeout = globalThis.clearTimeout;
const pause = (ms) => new Promise((resolve) => realSetTimeout(resolve, ms));

let sync = null;
let requests = [];
let statuses = [];
let respond = null;
let scheduled = null;

const reply = (status) =>
  Response.json(status === 200 ? { data: {} } : { error: { message: `HTTP ${status}` } }, { status });

const until = async (ready) => {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    if (ready()) return;
    await pause(25);
  }
  throw new Error("timed out");
};

const writeSkill = (root, name, fileCount, content = "x".repeat(FILE_BYTES)) => {
  const directory = join(root, name);
  rmSync(directory, { recursive: true, force: true });
  mkdirSync(directory, { recursive: true });
  for (let index = 0; index < fileCount; index += 1) writeFileSync(join(directory, `${index}.txt`), content);
  writeFileSync(join(directory, "SKILL.md"), `---\nname: ${name}\n---\nbody`);
  listeners.get(root)("rename", name);
};

const startSync = (name) => {
  const root = join(base, name);
  mkdirSync(root, { recursive: true });
  sync = createSkillSync({
    directories: [root],
    connection: { url: "http://runelay.test", apiKey: "key" },
    log: () => {},
    targetBytes: LIMIT,
    onStatus: (status) => statuses.push(status),
  });
  sync.start();
  return root;
};

const flush = async (delay = 5_000) => {
  expect(scheduled?.delay).toBe(delay);
  const { run } = scheduled;
  scheduled = null;
  const before = statuses.length;
  run();
  await until(() => statuses.length > before);
  return statuses.at(-1);
};

const slugsOf = ({ skills }) => skills.map(({ slug }) => slug);

beforeEach(() => {
  requests = [];
  statuses = [];
  sizeCheck = null;
  respond = ({ bytes }) => (bytes > LIMIT ? 413 : 200);
  globalThis.fetch = async (_url, { body }) => {
    const request = { bytes: Buffer.byteLength(body), skills: JSON.parse(body).skills };
    requests.push(request);
    return reply(respond(request));
  };
  scheduled = null;
  globalThis.setTimeout = (run, delay) => {
    scheduled = { run, delay };
    return scheduled;
  };
  globalThis.clearTimeout = () => {
    scheduled = null;
  };
});

afterEach(() => {
  sync?.stop();
  sync = null;
  globalThis.setTimeout = realSetTimeout;
  globalThis.clearTimeout = realClearTimeout;
  globalThis.fetch = realFetch;
});

afterAll(() => rmSync(base, { recursive: true, force: true }));

const skillOfBytes = (bytes) => {
  const empty = { slug: "s", body: "", files: [] };
  return { ...empty, body: "x".repeat(bytes - Buffer.byteLength(JSON.stringify({ skills: [empty] }))) };
};

test("the default grouping size is exactly 25 MiB of request body", () => {
  const under = { bytes: DEFAULT_TARGET - ENVELOPE_BYTES - 1 };
  const exact = { bytes: DEFAULT_TARGET - ENVELOPE_BYTES };
  const over = { bytes: DEFAULT_TARGET - ENVELOPE_BYTES + 1 };
  const first = { bytes: 1_000 };
  const rest = (offset) => ({ bytes: exact.bytes - first.bytes - 1 + offset });
  expect(packBatches([over, exact, under])).toEqual([[exact], [under], [over]]);
  expect(packBatches([first, rest(-1)])).toHaveLength(1);
  expect(packBatches([first, rest(0)])).toHaveLength(1);
  expect(packBatches([first, rest(1)])).toHaveLength(2);
});

test("the grouping size matches the bytes sent, to the byte", () => {
  const first = encodeSkill(skillOfBytes(LIMIT / 2));
  const pair = (offset) => [first, encodeSkill(skillOfBytes(LIMIT / 2 + ENVELOPE_BYTES - 1 + offset))];
  expect([-1, 0, 1].map((offset) => Buffer.byteLength(encodePayload(pair(offset))) - LIMIT)).toEqual([-1, 0, 1]);
  expect([-1, 0, 1].map((offset) => packBatches(pair(offset), LIMIT).length)).toEqual([1, 1, 2]);
});

test("batches measure escaped UTF-8 JSON, keep every skill whole and cap at 20 skills", () => {
  const skills = Array.from({ length: 45 }, (_, index) => ({
    slug: `skill-${index}`,
    body: "",
    files: index < 9 ? [{ path: "a.md", content: '世"\n'.repeat(700) }] : [],
  }));
  const batches = packBatches(skills.map(encodeSkill), LIMIT);
  const payloads = batches.map(encodePayload);
  expect(payloads.every((payload) => Buffer.byteLength(payload) <= LIMIT)).toBe(true);
  expect(batches.map(({ length }) => length)).toEqual([5, 20, 20]);
  expect(payloads.flatMap((payload) => JSON.parse(payload).skills)).toEqual(skills);
});

test("a server at the grouping size refuses an oversized skill once while the others sync", async () => {
  const root = startSync("oversized");
  writeSkill(root, "big", 128);
  writeSkill(root, "small", 1);
  expect(await flush()).toMatchObject({ ok: false, tooLarge: ["big"] });
  expect(requests.map(slugsOf)).toEqual([["small"], ["big"]]);
  expect(scheduled).toBeNull();

  writeSkill(root, "small", 2);
  expect(await flush()).toMatchObject({ ok: false, tooLarge: ["big"] });
  expect(requests).toHaveLength(3);

  writeSkill(root, "big", 100);
  expect(await flush()).toMatchObject({ ok: true, count: 1 });
  expect(requests.at(-1).skills[0].files).toHaveLength(100);
});

test("a server with a higher limit receives the oversized skill whole", async () => {
  respond = ({ bytes }) => (bytes > 2 * LIMIT ? 413 : 200);
  const root = startSync("higher-limit");
  writeSkill(root, "big", 128);
  writeSkill(root, "small", 1);
  expect(await flush()).toMatchObject({ ok: true, count: 2 });
  expect(requests.map(slugsOf)).toEqual([["small"], ["big"]]);
  expect(requests[1].bytes).toBeGreaterThan(LIMIT);
  expect(requests[1].skills[0].files).toHaveLength(128);
});

test("a temporary failure keeps the oversized skill in the queue", async () => {
  respond = () => (requests.length === 1 ? 503 : 200);
  const root = startSync("oversized-temporary");
  writeSkill(root, "big", 128);
  expect(await flush()).toMatchObject({ ok: false, message: "HTTP 503" });
  expect(await flush(60_000)).toMatchObject({ ok: true, count: 1 });
  expect(requests[1].skills[0].files).toHaveLength(128);
});

const dropped = new TypeError("fetch failed");
const timedOut = new DOMException("The operation timed out.", "TimeoutError");

test.each([
  ["413", dropped, "response", { statusCode: 413 }, { tooLarge: ["big"] }, false],
  ["413 after a timeout", timedOut, "response", { statusCode: 413 }, { tooLarge: ["big"] }, false],
  ["503", dropped, "response", { statusCode: 503 }, { message: dropped.message }, true],
  ["offline", dropped, "error", new Error("offline"), { message: dropped.message }, true],
  ["timeout", timedOut, "error", timedOut, { message: timedOut.message }, true],
])("a dropped upload is settled by the size check: %s", async (name, failure, event, value, status, retries) => {
  const checks = [];
  sizeCheck = (_url, { headers }) => {
    checks.push(headers["content-length"]);
    return Object.assign(new EventEmitter(), {
      destroy: () => {},
      flushHeaders() {
        this.emit(event, value);
      },
    });
  };
  globalThis.fetch = async () => {
    throw failure;
  };
  const root = startSync(`dropped-${name}`);
  writeSkill(root, "big", 128);
  expect(await flush()).toMatchObject({ ok: false, ...status });
  expect(scheduled !== null).toBe(retries);
  expect(checks).toHaveLength(1);
  expect(checks[0]).toBeGreaterThan(LIMIT);
});

test("removing the oversized skill clears the error", async () => {
  const root = startSync("removed");
  writeSkill(root, "big", 128);
  expect(await flush()).toMatchObject({ ok: false, tooLarge: ["big"] });
  rmSync(join(root, "big"), { recursive: true });
  listeners.get(root)("rename", "big");
  expect(await flush()).toMatchObject({ ok: true, count: 0 });
  expect(requests).toHaveLength(1);
});

test("a server with a lower limit isolates the skill it refuses", async () => {
  respond = ({ bytes }) => (bytes > 500 ? 413 : 200);
  const root = startSync("lower-limit");
  writeSkill(root, "a", 1);
  writeSkill(root, "b", 3);
  writeSkill(root, "c", 1);
  expect(await flush()).toMatchObject({ ok: false, tooLarge: ["b"] });
  const sent = requests.length;
  expect(
    requests
      .filter(({ bytes }) => bytes <= 500)
      .flatMap(slugsOf)
      .sort(),
  ).toEqual(["a", "c"]);
  expect(scheduled).toBeNull();
  expect(requests).toHaveLength(sent);
});

test("a temporary failure retries only what was not delivered", async () => {
  const root = startSync("temporary");
  writeSkill(root, "a", 70);
  writeSkill(root, "b", 70);
  respond = () => (requests.length === 2 ? 503 : 200);
  expect(await flush()).toMatchObject({ ok: false, message: "HTTP 503" });
  expect(await flush(60_000)).toMatchObject({ ok: true, count: 1 });
  expect(requests).toHaveLength(3);
  expect(slugsOf(requests[2])).toEqual(slugsOf(requests[1]));
  expect(slugsOf(requests[2])).not.toEqual(slugsOf(requests[0]));
});
