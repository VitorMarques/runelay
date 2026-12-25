import { afterEach, beforeAll, expect, spyOn, test } from "bun:test";
import type { GithubSkillCandidate, SkillInstallView, SkillView } from "@runelay/shared";
import { env } from "@/config/env";
import { consumeGithubQuota, resetGithubQuota } from "@/modules/skills/middlewares/github-rate-limit";
import { createAccount } from "../../../../test/account-helpers";
import { body, call, createApiKey, signUp, type TestAccount } from "../../../../test/helpers";
import { changeRole, createRole, joinTeam, memberIdOf } from "../../../../test/team-helpers";

const COMMIT = "a".repeat(40);
const TREE = "b".repeat(40);
const REPOSITORY = "examples/agent-skills";
const SKILL_PATH = "skills/review";
const AUTHORS = [
  { name: "agent-skills", path: "." },
  { name: "review", path: SKILL_PATH },
  { name: "test", path: "skills/test" },
] as const;

const file = (path: string, size = 20) => ({ path, size, type: "blob", mode: "100644" });
const entries = [
  file("SKILL.md"),
  file("README.md"),
  file(`${SKILL_PATH}/SKILL.md`),
  file(`${SKILL_PATH}/references/pattern notes.md`),
  file(`${SKILL_PATH}/sample.png`),
  file(`${SKILL_PATH}/.runelay`),
  { ...file(`${SKILL_PATH}/link`), mode: "120000" },
  file("skills/test/SKILL.md"),
  { path: "skills", type: "tree", mode: "040000" },
];

let account: TestAccount;
let apiKey: string;
let restore: (() => void) | undefined;

beforeAll(async () => {
  account = await signUp("Github Skills");
  apiKey = (await createApiKey(account, "skills-cli")).key;
});

afterEach(() => {
  restore?.();
  restore = undefined;
  resetGithubQuota();
});

const fakeGithub = ({
  tree = entries,
  truncated = false,
  commitStatus = 200,
  skillDocument = "---\nname: Review changes\ndescription: Review a pull request.\n---\n\nRead the diff.",
  authorizations = [] as (string | null)[],
  readFile = undefined as ((path: string) => Promise<Response>) | undefined,
} = {}) => {
  const urls: string[] = [];
  const spy = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(
      async (input: string | URL | Request, init?: RequestInit) => {
        const url = new URL(input instanceof Request ? input.url : input);
        urls.push(url.href);
        authorizations.push(new Headers(init?.headers).get("authorization"));
        expect(init?.redirect).toBe("error");
        if (url.hostname === "api.github.com" && url.pathname.includes("/commits/")) {
          return Response.json({ sha: COMMIT, commit: { tree: { sha: TREE } } }, { status: commitStatus });
        }
        if (url.hostname === "api.github.com" && url.pathname.endsWith(`/git/trees/${TREE}`)) {
          return Response.json({ tree, truncated });
        }
        if (url.hostname === "raw.githubusercontent.com" && url.pathname.startsWith(`/${REPOSITORY}/${COMMIT}/`)) {
          const path = decodeURIComponent(url.pathname.slice(`/${REPOSITORY}/${COMMIT}/`.length));
          if (readFile) return readFile(path);
          switch (path) {
            case "SKILL.md":
              return new Response("Root instructions");
            case "✨/SKILL.md":
            case `${SKILL_PATH}/SKILL.md`:
              return new Response(skillDocument);
            case "README.md":
            case `${SKILL_PATH}/references/pattern notes.md`:
              return new Response("Reference content");
            case `${SKILL_PATH}/sample.png`:
              return new Response(new Uint8Array([137, 80, 78, 71]));
          }
        }
        throw new Error(`Unexpected GitHub request: ${url}`);
      },
      { preconnect: globalThis.fetch.preconnect },
    ),
  );
  restore = () => spy.mockRestore();
  return urls;
};

const discover = (source: string) =>
  call("/v1/skills/github/discover", { method: "POST", cookie: account.cookie, json: { source } });

const install = (source: string, skill?: string) =>
  call("/v1/skills/github/install", { method: "POST", bearer: apiKey, json: { source, skill } });

test("discovers public skills from shorthand, GitHub folders and files, and skills.sh", async () => {
  const urls = fakeGithub();
  const all = await body<GithubSkillCandidate[]>(await discover(REPOSITORY));
  expect(all.data).toEqual([...AUTHORS]);
  for (const source of [
    `${REPOSITORY}@review`,
    `https://github.com/${REPOSITORY}/tree/main/${SKILL_PATH}/`,
    `https://github.com/${REPOSITORY}/blob/main/${SKILL_PATH}/SKILL.md`,
    `https://skills.sh/${REPOSITORY}/review`,
  ]) {
    const result = await body<GithubSkillCandidate[]>(await discover(source));
    expect(result.data).toEqual([AUTHORS[1]]);
  }
  expect(urls).toContain(`https://api.github.com/repos/${REPOSITORY}/commits/main`);
});

test("installs the selected skill and its text assets into the authenticated organization", async () => {
  const urls = fakeGithub();
  const result = await install(REPOSITORY, SKILL_PATH);
  expect(result.status).toBe(201);
  expect((await body<SkillView>(result)).data).toMatchObject({
    slug: "review",
    name: "Review changes",
    description: "Review a pull request.",
    body: "Read the diff.",
    fileCount: 1,
    enabled: true,
  });
  expect(urls).toContain(
    `https://raw.githubusercontent.com/${REPOSITORY}/${COMMIT}/${SKILL_PATH}/references/pattern%20notes.md`,
  );
  const asset = await call("/v1/skills/review/files?path=references%2Fpattern%20notes.md", { cookie: account.cookie });
  expect((await body(asset)).data).toEqual({ path: "references/pattern notes.md", content: "Reference content" });
  const duplicate = await install(REPOSITORY, "review");
  expect(duplicate.status).toBe(409);
  const other = await createAccount("Other Skills Owner");
  expect((await call("/v1/skills/review", { cookie: other.cookie })).status).toBe(404);
});

test("sends the configured GitHub token on every GitHub request", async () => {
  const authorizations: (string | null)[] = [];
  fakeGithub({ authorizations });
  env.GITHUB_TOKEN = "github_pat_test";
  try {
    expect((await discover(REPOSITORY)).status).toBe(200);
  } finally {
    env.GITHUB_TOKEN = undefined;
  }
  expect(authorizations.length).toBeGreaterThan(0);
  expect(authorizations.every((value) => value === "Bearer github_pat_test")).toBe(true);
});

test("installs a root skill without pulling other skill folders", async () => {
  fakeGithub();
  const result = await install(`https://github.com/${REPOSITORY}/blob/main/SKILL.md`);
  expect(result.status).toBe(201);
  expect((await body<SkillView>(result)).data).toMatchObject({
    slug: "agent-skills",
    name: "agent-skills",
    description: "",
    body: "Root instructions",
    files: [{ path: "README.md", size: 17 }],
  });
});

test("requires an explicit choice from a repository with multiple skills", async () => {
  fakeGithub();
  expect((await install(REPOSITORY)).status).toBe(400);
  expect((await install(REPOSITORY, "absent")).status).toBe(404);
});

test.each([
  "http://github.com/examples/agent-skills",
  "https://example.test/examples/agent-skills",
  "https://outside@github.com/examples/agent-skills",
  "https://skills.sh/examples/agent-skills",
  "https://github.com/examples/agent-skills/issues/1",
  "https://github.com/examples/agent-skills/blob/main/README.md",
  "https://github.com/examples/agent-skills/tree/%ZZ",
  "https://github.com/examples/agent-skills/tree/%20",
  "examples/agent-skills@",
  "examples",
  "*/agent-skills",
])("rejects the source %s before fetching", async (source) => {
  const urls = fakeGithub();
  expect((await discover(source)).status).toBe(400);
  expect(urls).toEqual([]);
});

test("rejects authentication-free installs and validates the request", async () => {
  const anonymous = await call("/v1/skills/github/install", { method: "POST", json: { source: REPOSITORY } });
  expect(anonymous.status).toBe(401);
  expect((await discover("")).status).toBe(400);
});

test("reports a missing repository and a truncated tree", async () => {
  fakeGithub({ commitStatus: 404 });
  expect((await discover(REPOSITORY)).status).toBe(502);
  restore?.();
  fakeGithub({ truncated: true });
  expect((await discover(REPOSITORY)).status).toBe(502);
});

test("refuses oversized packages and downloads without writing a partial skill", async () => {
  fakeGithub({
    tree: [
      file(`${SKILL_PATH}/SKILL.md`),
      ...Array.from({ length: 105 }, (_, index) => file(`${SKILL_PATH}/${index}.txt`, 500_000)),
    ],
  });
  expect((await install(REPOSITORY)).status).toBe(400);
  restore?.();
  fakeGithub({ skillDocument: "a".repeat(200_001) });
  const huge = await install(REPOSITORY, "review");
  expect(huge.status).toBe(502);
  expect((await body(huge)).error?.message).toContain("size limit");
});

test("installs many skills reading the tree once, and one failure does not stop the others", async () => {
  const urls = fakeGithub();
  const owner = await createAccount("Batch Owner");
  const installMany = (json: object) =>
    call("/v1/skills/github/install-many", { method: "POST", cookie: owner.cookie, json });
  expect((await installMany({ source: REPOSITORY, skills: [] })).status).toBe(400);
  expect((await installMany({ source: REPOSITORY, skills: Array(51).fill("review") })).status).toBe(400);
  expect(urls).toEqual([]);
  const result = await installMany({
    source: REPOSITORY,
    skills: [".", SKILL_PATH, SKILL_PATH, "absent"],
    visibility: "private",
  });
  expect(result.status).toBe(200);
  const { data } = await body<SkillInstallView>(result);
  expect(data?.installed).toEqual(["agent-skills", "review"]);
  expect(data?.failed.map(({ path, code }) => [path, code])).toEqual([
    [SKILL_PATH, "ALREADY_EXISTS"],
    ["absent", "SKILL_NOT_FOUND"],
  ]);
  expect(urls.filter((url) => url.startsWith("https://api.github.com/"))).toHaveLength(2);
  const installed = await body<SkillView>(await call("/v1/skills/review", { cookie: owner.cookie }));
  expect(installed.data?.visibility).toBe("private");
});

const SKILL_COUNT = 5;
const ASSET_COUNT = 12;
const POOL_SIZE = 16;

const batchTree = (size = 20) =>
  Array.from({ length: SKILL_COUNT }, (_, skill) => [
    file(`batch/s${skill}/SKILL.md`),
    ...Array.from({ length: ASSET_COUNT }, (_, asset) => file(`batch/s${skill}/f${asset}.md`, size)),
  ]).flat();

const installBatch = async (name: string) => {
  const owner = await signUp(name);
  const response = await call("/v1/skills/github/install-many", {
    method: "POST",
    cookie: owner.cookie,
    json: { source: REPOSITORY, skills: Array.from({ length: SKILL_COUNT }, (_, skill) => `batch/s${skill}`) },
  });
  return { owner, data: (await body<SkillInstallView>(response)).data };
};

test("shares one bounded download pool across skills and keeps the requested order", async () => {
  let active = 0;
  let peak = 0;
  const urls = fakeGithub({
    tree: batchTree(),
    readFile: async (path) => {
      active += 1;
      peak = Math.max(peak, active);
      await Bun.sleep(path.includes("/s0/") ? 6 : 1);
      active -= 1;
      return new Response(path);
    },
  });
  const { owner, data } = await installBatch("Pool Owner");
  expect(data).toEqual({ installed: ["s0", "s1", "s2", "s3", "s4"], failed: [] });
  expect(peak).toBe(POOL_SIZE);
  expect(urls).toHaveLength(2 + SKILL_COUNT * (ASSET_COUNT + 1));
  expect(new Set(urls).size).toBe(urls.length);
  const asset = await call("/v1/skills/s3/files?path=f7.md", { cookie: owner.cookie });
  expect((await body(asset)).data).toEqual({ path: "f7.md", content: "batch/s3/f7.md" });
});

test.each([403, 429])("stops asking GitHub for files after HTTP %d", async (status) => {
  let requests = 0;
  fakeGithub({
    tree: batchTree(),
    readFile: async (path) => {
      requests += 1;
      await Bun.sleep(1);
      return path.endsWith("/SKILL.md") ? new Response(path) : new Response(null, { status });
    },
  });
  const { data } = await installBatch(`Limited Owner ${status}`);
  expect(data?.installed).toEqual([]);
  expect(data?.failed).toEqual(
    Array.from({ length: SKILL_COUNT }, (_, skill) => ({
      path: `batch/s${skill}`,
      code: "UPSTREAM_FAILED" as const,
      message: `GitHub returned HTTP ${status}.`,
    })),
  );
  expect(requests).toBeLessThanOrEqual(SKILL_COUNT + POOL_SIZE);
});

test("a missing file stops its own skill only", async () => {
  const requested: string[] = [];
  fakeGithub({
    tree: [...Array.from({ length: 60 }, (_, asset) => file(`batch/s0/extra${asset}.md`)), ...batchTree()],
    readFile: async (path) => {
      requested.push(path);
      await Bun.sleep(1);
      return path === "batch/s0/extra0.md" ? new Response(null, { status: 404 }) : new Response(path);
    },
  });
  const { data } = await installBatch("Missing File Owner");
  expect(data?.installed).toEqual(["s1", "s2", "s3", "s4"]);
  expect(data?.failed).toEqual([{ path: "batch/s0", code: "UPSTREAM_FAILED", message: "GitHub returned HTTP 404." }]);
  expect(requested.filter((path) => path.startsWith("batch/s0/")).length).toBeLessThanOrEqual(2 * POOL_SIZE);
});

test("never downloads more than one package limit of skills at a time", async () => {
  const pending = new Map<string, number>();
  let peak = 0;
  fakeGithub({
    tree: [0, 1, 2, 3, 4].flatMap((skill) => [
      file(`batch/s${skill}/SKILL.md`),
      ...Array.from({ length: 50 }, (_, asset) => file(`batch/s${skill}/f${asset}.md`, 500_000)),
    ]),
    readFile: async (path) => {
      const [, skill = ""] = path.split("/");
      pending.set(skill, (pending.get(skill) ?? 51) - 1);
      peak = Math.max(peak, [...pending.values()].filter((left) => left > 0).length);
      await Bun.sleep(1);
      return new Response(path);
    },
  });
  const { data } = await installBatch("Large Owner");
  expect(data?.installed).toHaveLength(SKILL_COUNT);
  expect(peak).toBe(2);
});

test("reports a folder that cannot become a skill slug", async () => {
  fakeGithub({ tree: [file("✨/SKILL.md")] });
  expect((await install(REPOSITORY)).status).toBe(400);
});

test("adds a Markdown or text document with the same authentication and slug protection", async () => {
  const upload = (filename: string, content: string) =>
    call("/v1/skills/upload", { method: "POST", bearer: apiKey, json: { filename, content } });
  const markdown = "---\nname: Feedback Guide\ndescription: Review notes.\n---\n\nUse actionable feedback.";
  const result = await upload("SKILL.md", markdown);
  expect(result.status).toBe(201);
  expect((await body<SkillView>(result)).data).toMatchObject({
    slug: "feedback-guide",
    name: "Feedback Guide",
    description: "Review notes.",
    body: "Use actionable feedback.",
  });
  expect((await upload("Feedback Guide.txt", "replacement")).status).toBe(409);

  const text = await upload("Anotações.txt", "Prefer simple configuration.");
  expect(text.status).toBe(201);
  expect((await body<SkillView>(text)).data).toMatchObject({
    slug: "anotacoes",
    name: "Anotações",
    body: "Prefer simple configuration.",
  });
  expect((await upload("asset.pdf", "unsupported")).status).toBe(400);
  expect((await upload("blank.md", " ")).status).toBe(400);
});

test("discovery needs skills.write and is rate limited per organization", async () => {
  const viewer = await joinTeam(account, "Github Viewer");
  const { data: reader } = await createRole(account, "Leitor de skills", []);
  await changeRole(account, await memberIdOf(account, viewer), reader.id);
  const refused = await call("/v1/skills/github/discover", {
    method: "POST",
    cookie: viewer.cookie,
    json: { source: REPOSITORY },
  });
  expect(refused.status).toBe(403);
  for (let index = 0; index < 10; index += 1) consumeGithubQuota(account.organizationId);
  const limited = await call("/v1/skills/github/discover", {
    method: "POST",
    cookie: account.cookie,
    json: { source: REPOSITORY },
  });
  expect(limited.status).toBe(429);
  expect(limited.headers.get("retry-after")).toBeTruthy();
});
