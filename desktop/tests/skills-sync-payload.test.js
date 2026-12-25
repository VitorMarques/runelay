import { afterAll, afterEach, beforeEach, expect, mock, test } from "bun:test";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = fs;
const listeners = new Map();
mock.module("node:fs", () => ({
  ...fs,
  watch: (directory, ...rest) => {
    listeners.set(directory, rest.at(-1));
    return { on: () => {}, close: () => listeners.delete(directory) };
  },
}));
const { createSkillSync, encodePayload, encodeSkill, fitsPayload, packBatches } = await import("../skills-sync.js");

const LIMIT = 25 * 1024 * 1024;
const FILE_BYTES = 200 * 1024;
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

test("a payload at the limit fits and one more byte does not", () => {
  const exact = encodeSkill(skillOfBytes(LIMIT));
  expect(Buffer.byteLength(encodePayload([exact]))).toBe(LIMIT);
  expect(fitsPayload(exact)).toBe(true);
  expect(fitsPayload(encodeSkill(skillOfBytes(LIMIT + 1)))).toBe(false);
});

test("batches measure escaped UTF-8 JSON, keep every skill whole and cap at 20 skills", () => {
  const skills = Array.from({ length: 45 }, (_, index) => ({
    slug: `skill-${index}`,
    body: "",
    files: index < 9 ? [{ path: "a.md", content: '世"\n'.repeat(700_000) }] : [],
  }));
  const batches = packBatches(skills.map(encodeSkill));
  const payloads = batches.map(encodePayload);
  expect(payloads.every((payload) => Buffer.byteLength(payload) <= LIMIT)).toBe(true);
  expect(batches.every(({ length }) => length <= 20)).toBe(true);
  expect(payloads.flatMap((payload) => JSON.parse(payload).skills)).toEqual(skills);
});

test("two skills that share a batch over the limit go in separate requests", () => {
  const half = encodeSkill(skillOfBytes(LIMIT / 2));
  const other = encodeSkill(skillOfBytes(LIMIT / 2 + 14));
  const together = packBatches([half, encodeSkill(skillOfBytes(LIMIT / 2 + 12))]);
  expect(together).toHaveLength(1);
  expect(Buffer.byteLength(encodePayload(together[0]))).toBe(LIMIT);
  expect(packBatches([half, other])).toHaveLength(2);
});

test("an oversized skill is reported without uploads or retries while the others sync", async () => {
  const root = startSync("oversized");
  writeSkill(root, "big", 128);
  writeSkill(root, "small", 1);
  expect(await flush()).toMatchObject({ ok: false, tooLarge: ["big"] });
  expect(requests.map(slugsOf)).toEqual([["small"]]);
  expect(scheduled).toBeNull();
  expect(requests).toHaveLength(1);

  writeSkill(root, "small", 2);
  expect(await flush()).toMatchObject({ ok: false, tooLarge: ["big"] });

  writeSkill(root, "big", 100);
  expect(await flush()).toMatchObject({ ok: true, count: 1 });
  expect(requests.at(-1).skills[0].files).toHaveLength(100);
}, 20_000);

test("removing the oversized skill clears the error", async () => {
  const root = startSync("removed");
  writeSkill(root, "big", 128);
  expect(await flush()).toMatchObject({ ok: false, tooLarge: ["big"] });
  rmSync(join(root, "big"), { recursive: true });
  listeners.get(root)("rename", "big");
  expect(await flush()).toMatchObject({ ok: true, count: 0 });
  expect(requests).toHaveLength(0);
}, 20_000);

test("a server with a lower limit isolates the skill it refuses", async () => {
  respond = ({ bytes }) => (bytes > 300 * 1024 ? 413 : 200);
  const root = startSync("lower-limit");
  writeSkill(root, "a", 1);
  writeSkill(root, "b", 3);
  writeSkill(root, "c", 1);
  expect(await flush()).toMatchObject({ ok: false, tooLarge: ["b"] });
  const sent = requests.length;
  expect(
    requests
      .filter(({ bytes }) => bytes <= 300 * 1024)
      .flatMap(slugsOf)
      .sort(),
  ).toEqual(["a", "c"]);
  expect(scheduled).toBeNull();
  expect(requests).toHaveLength(sent);
}, 20_000);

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
}, 20_000);
