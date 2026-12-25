import { isUtf8 } from "node:buffer";
import {
  attempt,
  attemptSync,
  fail,
  type GithubSkillCandidate,
  type InstallGithubSkillsInput,
  ok,
  type Result,
  SKILL_DOCUMENT_LIMIT,
  type SkillInstallView,
} from "@runelay/shared";
import { z } from "zod";
import { env } from "@/config/env";
import { installSkillDocument } from "@/modules/skills/services/skill.service";

const ENTRY_FILE = "SKILL.md";
const GITHUB_API = "https://api.github.com/repos";
const GITHUB_RAW = "https://raw.githubusercontent.com";
const TREE_LIMIT = 8 * 1024 * 1024;
const PACKAGE_LIMIT = 50 * 1024 * 1024;
const FILE_LIMIT = 500_000;
const MAX_FILES = 5_000;
const TIMEOUT_MS = 120_000;
const DOWNLOAD_CONCURRENCY = 16;
const RATE_LIMIT_STATUSES: unknown[] = [403, 429];
const BINARY_FILE =
  /\.(png|jpe?g|gif|webp|avif|ico|bmp|tiff?|heic|psd|woff2?|ttf|otf|eot|mp4|mov|webm|mkv|avi|mp3|wav|ogg|m4a|flac|pdf|zip|gz|tgz|tar|7z|rar|wasm|exe|dll|so|dylib)$/i;
const SHA = /^[a-f0-9]{40}$/;
const REPOSITORY_PART = /^[a-z0-9_.-]+$/i;
const REF = /^[a-z0-9_./-]+$/i;
const UNSAFE_FILE_CHARACTERS = /[\\:*?"<>|\p{Cc}]/u;

const commitSchema = z.object({
  sha: z.string().regex(SHA),
  commit: z.object({ tree: z.object({ sha: z.string().regex(SHA) }) }),
});
const treeSchema = z.object({
  truncated: z.boolean(),
  tree: z.array(
    z.object({
      path: z.string(),
      mode: z.string(),
      type: z.string(),
      size: z.number().int().nonnegative().optional(),
    }),
  ),
});

type TreeEntry = z.infer<typeof treeSchema>["tree"][number];

const safeSegment = (part: string) => part !== "" && part !== "." && part !== "..";

const parseSource = (source: string) => {
  let segments: string[];
  let selector: string | undefined;
  let workspaceRef = "HEAD";
  let folder: string | undefined;
  const url = URL.parse(source);
  if (url) {
    if (url.protocol !== "https:" || url.port || url.username || url.password) return;
    segments = url.pathname.replace(/\/$/, "").split("/").slice(1);
    if (!segments.every(safeSegment)) return;
    if (url.hostname === "skills.sh") {
      if (segments.length !== 3) return;
      selector = segments.pop();
    } else if (url.hostname === "github.com") {
      const [, , kind, ref, ...path] = segments;
      if (kind) {
        if ((kind !== "tree" && kind !== "blob") || !ref || path.some((part) => !safeSegment(part))) return;
        if (kind === "blob" && path.pop() !== ENTRY_FILE) return;
        workspaceRef = decodeURIComponent(ref);
        folder = path.map((part) => decodeURIComponent(part)).join("/");
      }
    } else return;
  } else {
    const [repository, name, extra] = source.split("@");
    if (!repository || extra !== undefined || name === "") return;
    segments = repository.split("/");
    if (segments.length !== 2) return;
    selector = name;
  }
  const [owner, rawRepo] = segments;
  const repo = rawRepo?.replace(/\.git$/i, "");
  if (!owner || !repo || ![owner, repo].every((part) => safeSegment(part) && REPOSITORY_PART.test(part))) return;
  if (!REF.test(workspaceRef) || !workspaceRef.split("/").every(safeSegment)) return;
  return { repository: `${owner}/${repo}`, repo, ref: workspaceRef, folder, selector };
};

const download = async (url: string, limit: number, signal: AbortSignal) => {
  const response = await fetch(url, {
    redirect: "error",
    signal,
    headers: {
      "user-agent": "runelay-skill-installer",
      ...(env.GITHUB_TOKEN && { authorization: `Bearer ${env.GITHUB_TOKEN}` }),
    },
  });
  if (!response.ok || !response.body)
    throw new Error(`GitHub returned HTTP ${response.status}.`, { cause: response.status });
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    total += chunk.value.byteLength;
    if (total > limit) {
      await reader.cancel();
      throw new Error("The GitHub download exceeds the size limit.");
    }
    chunks.push(chunk.value);
  }
  return Buffer.concat(chunks, total);
};

const createDownloadPool = () => {
  const waiting: (() => void)[] = [];
  let active = 0;
  let rateLimit: Error | undefined;
  return async (url: string, limit: number, signal: AbortSignal) => {
    if (active < DOWNLOAD_CONCURRENCY) active += 1;
    else await new Promise<void>((resolve) => waiting.push(resolve));
    try {
      signal.throwIfAborted();
      if (rateLimit) throw rateLimit;
      return await download(url, limit, signal);
    } catch (error) {
      if (error instanceof Error && RATE_LIMIT_STATUSES.includes(error.cause)) rateLimit = error;
      throw error;
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active -= 1;
    }
  };
};

type DownloadPool = ReturnType<typeof createDownloadPool>;

const regularFile = (entry: TreeEntry) => entry.type === "blob" && (entry.mode === "100644" || entry.mode === "100755");

const loadRepository = async (source: string, signal: AbortSignal) => {
  const parsed = attemptSync(() => parseSource(source), "INVALID_INPUT");
  if (!parsed.data) return fail("INVALID_INPUT", "Use owner/repo, a GitHub skill link or a skills.sh skill link.");
  const { repository, repo, ref, folder, selector } = parsed.data;
  const loaded = await attempt(async () => {
    const api = `${GITHUB_API}/${repository}`;
    const commit = commitSchema.parse(
      JSON.parse((await download(`${api}/commits/${encodeURIComponent(ref)}`, TREE_LIMIT, signal)).toString()),
    );
    const listing = treeSchema.parse(
      JSON.parse(
        (await download(`${api}/git/trees/${commit.commit.tree.sha}?recursive=1`, TREE_LIMIT, signal)).toString(),
      ),
    );
    if (listing.truncated)
      throw new Error("GitHub truncated the repository tree. The skill could not be read in full.");
    const entries = listing.tree.filter(regularFile);
    const candidates = entries
      .filter(
        ({ path }) =>
          !UNSAFE_FILE_CHARACTERS.test(path) &&
          path.split("/").every(safeSegment) &&
          path.split("/").at(-1) === ENTRY_FILE,
      )
      .map(({ path }): GithubSkillCandidate => {
        const parts = path.split("/").slice(0, -1);
        return { name: parts.at(-1) ?? repo, path: parts.join("/") || "." };
      });
    return { entries, candidates, sha: commit.sha };
  }, "UPSTREAM_FAILED");
  if (loaded.error) return loaded;
  const candidates = loaded.data.candidates.filter(
    (candidate) =>
      (folder === undefined || candidate.path === (folder || ".")) &&
      (selector === undefined || candidate.name === selector),
  );
  return ok({ ...loaded.data, repository, candidates, allCandidates: loaded.data.candidates });
};

type Repository = NonNullable<Awaited<ReturnType<typeof loadRepository>>["data"]>;

export const discoverGithubSkills = async (source: string): Promise<Result<GithubSkillCandidate[]>> => {
  const result = await loadRepository(source, AbortSignal.timeout(TIMEOUT_MS));
  return result.error ? result : ok(result.data.candidates);
};

const selectSkill = ({ candidates, allCandidates, entries }: Repository, selector: string | undefined) => {
  const exactPath = candidates.find(({ path }) => path === selector);
  const matches = exactPath
    ? [exactPath]
    : candidates.filter(({ name }) => selector === undefined || name === selector);
  if (matches.length === 0) return fail("SKILL_NOT_FOUND", "No matching SKILL.md was found in this repository.");
  if (matches.length !== 1) return fail("INVALID_INPUT", "Choose one skill from the repository by its name or path.");
  const [candidate] = matches as [GithubSkillCandidate];
  const prefix = candidate.path === "." ? "" : `${candidate.path}/`;
  const nested = allCandidates
    .filter(({ path }) => path !== candidate.path && path.startsWith(prefix))
    .map(({ path }) => `${path}/`);
  const assets = entries.filter(({ path, size }) => {
    if (!path.startsWith(prefix) || nested.some((folder) => path.startsWith(folder))) return false;
    const relative = path.slice(prefix.length);
    return (
      relative !== ENTRY_FILE &&
      relative.length <= 300 &&
      relative.split("/").every((part) => safeSegment(part) && !part.startsWith(".")) &&
      !UNSAFE_FILE_CHARACTERS.test(relative) &&
      !BINARY_FILE.test(relative) &&
      (size ?? 0) <= FILE_LIMIT
    );
  });
  const size = assets.reduce((sum, asset) => sum + (asset.size ?? 0), 0);
  if (assets.length > MAX_FILES || size > PACKAGE_LIMIT)
    return fail("INVALID_INPUT", "This skill exceeds the Runelay package size or file count limit.");
  return ok({ name: candidate.name, prefix, assets, size });
};

type SkillSelection = ReturnType<typeof selectSkill>;

const downloadSkill = async (
  { repository, sha }: Repository,
  selection: SkillSelection,
  pool: DownloadPool,
  signal: AbortSignal,
) => {
  if (selection.error) return selection;
  const { name, prefix, assets } = selection.data;
  const stop = new AbortController();
  const skillSignal = AbortSignal.any([signal, stop.signal]);
  const downloaded = await attempt(async () => {
    const sourceUrl = `${GITHUB_RAW}/${repository}/${sha}`;
    const read = (path: string, limit: number) =>
      pool(`${sourceUrl}/${path.split("/").map(encodeURIComponent).join("/")}`, limit, skillSignal);
    const entry = await read(`${prefix}${ENTRY_FILE}`, SKILL_DOCUMENT_LIMIT);
    const content = new TextDecoder("utf-8", { fatal: true }).decode(entry);
    let total = entry.byteLength;
    const files = await Promise.all(
      assets.map(async ({ path }) => {
        const bytes = await read(path, FILE_LIMIT);
        total += bytes.byteLength;
        if (total > PACKAGE_LIMIT) throw new Error("The GitHub download exceeds the size limit.");
        if (bytes.includes(0) || !isUtf8(bytes)) return [];
        return [{ path: path.slice(prefix.length), content: bytes.toString("utf8") }];
      }),
    );
    return { content, files: files.flat() };
  }, "UPSTREAM_FAILED");
  if (!downloaded.error) return ok({ filename: name, slug: name, ...downloaded.data });
  stop.abort();
  return downloaded;
};

export const installGithubSkill = async (organizationId: string, source: string, selector?: string) => {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  const repository = await loadRepository(source, signal);
  if (repository.error) return repository;
  const document = await downloadSkill(
    repository.data,
    selectSkill(repository.data, selector),
    createDownloadPool(),
    signal,
  );
  return document.error ? document : installSkillDocument(organizationId, document.data);
};

export const installGithubSkills = async (
  organizationId: string,
  { source, skills, visibility }: InstallGithubSkillsInput,
  viewerId: string | null = null,
): Promise<Result<SkillInstallView>> => {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  const repository = await loadRepository(source, signal);
  if (repository.error) return repository;
  const outcome: SkillInstallView = { installed: [], failed: [] };
  const pool = createDownloadPool();
  const selections = skills.map((path) => ({ path, selection: selectSkill(repository.data, path) }));
  while (selections.length > 0) {
    let size = 0;
    const end = selections.findIndex(({ selection }, index) => {
      size += selection.data?.size ?? 0;
      return index > 0 && size > PACKAGE_LIMIT;
    });
    const downloads = selections.splice(0, end === -1 ? selections.length : end).map(({ path, selection }) => ({
      path,
      download: downloadSkill(repository.data, selection, pool, signal),
    }));
    for (const { path, download } of downloads) {
      const document = await download;
      const created = document.error
        ? document
        : installSkillDocument(organizationId, { ...document.data, visibility }, viewerId);
      if (created.error) outcome.failed.push({ path, code: created.error.code, message: created.error.message });
      else outcome.installed.push(created.data.slug);
    }
  }
  return ok(outcome);
};
