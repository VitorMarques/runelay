import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync, watch } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

const DEBOUNCE_MS = 5_000;
const RETRY_MS = 60_000;
const PUSH_TIMEOUT_MS = 30_000;
const BATCH_SIZE = 20;
const ENTRY_FILE = "SKILL.md";
const MARKER_FILES = [".runelay", ".runelay-cloud"];
const FILE_MAX_BYTES = 200 * 1024;
const FILES_MAX = 200;
const LIMITS = { name: 200, description: 2000, body: 200_000, filePath: 300 };
const SLUG_PATTERN = /^[a-z0-9]+(?:[-:][a-z0-9]+)*$/;
const SKIPPED_DIRECTORIES = new Set(["node_modules", ".git", ".venv", "__pycache__", "dist", "build"]);
const WATCHED_FOLDERS_MAX = 1_000;
const isHidden = (name) => name.startsWith(".");
const BINARY_EXTENSIONS =
  /\.(png|jpe?g|gif|webp|ico|icns|pdf|zip|gz|tgz|tar|woff2?|ttf|otf|mp3|mp4|mov|wav|webm|sqlite|db|wasm|so|dylib|exe|bin|psd|fig|sketch|heic|pyc|class|jar|DS_Store)$/i;

export const skillDirectories = (home, customDir) =>
  customDir
    ? [customDir]
    : [
        join(home, ".claude", "skills"),
        join(home, ".agents", "skills"),
        join(home, ".codex", "skills"),
        join(home, ".cursor", "skills"),
        join(home, ".grok", "skills"),
        join(home, ".gemini", "skills"),
        join(home, ".config", "opencode", "skills"),
      ];

const toSlug = (name) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9:]+/g, "-")
    .replace(/^[-:]+|[-:]+$/g, "");

const unquote = (value) => {
  const trimmed = value.trim();
  if (trimmed.length >= 2 && trimmed[0] === trimmed.at(-1) && (trimmed[0] === '"' || trimmed[0] === "'")) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
};

const readBlock = (lines, start, style) => {
  const collected = [];
  let index = start;
  while (index < lines.length && (lines[index].trim() === "" || /^\s/.test(lines[index]))) {
    collected.push(lines[index].trim());
    index += 1;
  }
  const text = style === "|" ? collected.join("\n") : collected.filter(Boolean).join(" ");
  return { text: text.trim(), next: index };
};

export const splitFrontmatter = (text) => {
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!match) return { meta: {}, body: text };
  const lines = match[1].split(/\r?\n/);
  const meta = {};
  let index = 0;
  while (index < lines.length) {
    const field = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(lines[index]);
    if (!field) {
      index += 1;
      continue;
    }
    const [, key, raw] = field;
    const block = /^([|>])[-+]?\s*$/.exec(raw);
    const { text: value, next } = block
      ? readBlock(lines, index + 1, block[1])
      : (() => {
          const rest = readBlock(lines, index + 1, ">");
          return { text: [unquote(raw), rest.text].filter(Boolean).join(" "), next: rest.next };
        })();
    meta[key] = value;
    index = next;
  }
  return { meta, body: text.slice(match[0].length) };
};

const collectFiles = (root, directory, files, latestMtime) => {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (SKIPPED_DIRECTORIES.has(entry.name) || isHidden(entry.name)) continue;
    const path = join(directory, entry.name);
    const stats = lstatSync(path, { throwIfNoEntry: false });
    if (!stats || stats.isSymbolicLink()) continue;
    if (stats.isDirectory()) {
      latestMtime = collectFiles(root, path, files, latestMtime);
      continue;
    }
    if (!stats.isFile() || stats.size > FILE_MAX_BYTES || BINARY_EXTENSIONS.test(path)) continue;
    const relativePath = relative(root, path).split(sep).join("/");
    if (relativePath === ENTRY_FILE || relativePath.length > LIMITS.filePath) continue;
    const bytes = readFileSync(path);
    if (bytes.subarray(0, 8000).includes(0)) continue;
    latestMtime = Math.max(latestMtime, stats.mtimeMs);
    if (files.length < FILES_MAX) files.push({ path: relativePath, content: bytes.toString("utf8") });
  }
  return latestMtime;
};

const isEntryInside = (root, entry) => {
  if (lstatSync(entry).isSymbolicLink() && !realpathSync(entry).startsWith(`${realpathSync(root)}${sep}`)) return false;
  return statSync(entry).isFile();
};

export const readSkill = (directory, name) => {
  const root = join(directory, name);
  const entry = join(root, ENTRY_FILE);
  if (isHidden(name) || !existsSync(entry) || MARKER_FILES.some((marker) => existsSync(join(root, marker)))) return null;
  if (!isEntryInside(root, entry)) return null;
  const slug = toSlug(name);
  if (!slug || slug.length > 120 || !SLUG_PATTERN.test(slug)) return null;
  const entryMtime = statSync(entry).mtimeMs;
  const { meta, body } = splitFrontmatter(readFileSync(entry, "utf8"));
  const files = [];
  const latestMtime = collectFiles(root, root, files, entryMtime);
  const text = (value) => (typeof value === "string" ? value.trim() : "");
  return {
    slug,
    name: (text(meta.name) || name).slice(0, LIMITS.name),
    description: text(meta.description).slice(0, LIMITS.description),
    body: body.trim().slice(0, LIMITS.body),
    enabled: true,
    files,
    updatedAt: new Date(latestMtime).toISOString(),
  };
};

const pushBatch = async ({ url, apiKey }, skills) => {
  const response = await fetch(`${url}/v1/skills/import`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ skills }),
    signal: AbortSignal.timeout(PUSH_TIMEOUT_MS),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload || payload.error) {
    throw new Error(payload?.error?.message ?? `${url} respondeu HTTP ${response.status}`);
  }
};

const visibleSegments = (file) => {
  const segments = String(file).split(/[\\/]/).filter(Boolean);
  return segments.some(isHidden) ? null : segments;
};

const isDirectory = (path) => Boolean(lstatSync(path, { throwIfNoEntry: false })?.isDirectory());

const watchFolders = (root, onChange, log) => {
  const watchers = new Map();
  let limited = false;

  const reportLimit = (reason) => {
    if (!limited) log(`skills: nem todas as subpastas de ${root} serão observadas: ${reason}`);
    limited = true;
  };

  const unwatchTree = (path) => {
    for (const [folder, watcher] of watchers) {
      if (folder !== path && !folder.startsWith(`${path}${sep}`)) continue;
      watcher.close();
      watchers.delete(folder);
    }
  };

  const watchFolder = (folder, skill) => {
    const watcher = watch(folder, (event, file) => {
      const name = file && String(file);
      if (name && isHidden(name)) return;
      if (skill ?? name) onChange(skill ?? name);
      if (event !== "rename" || !name || SKIPPED_DIRECTORIES.has(name)) return;
      const path = join(folder, name);
      unwatchTree(path);
      watchTree(path, skill ?? name);
    });
    watcher.on("error", (error) => log(`skills: erro ao observar ${folder}: ${error.message}`));
    watchers.set(folder, watcher);
  };

  const subfolders = (folder, skill) =>
    readdirSync(folder, { withFileTypes: true })
      .filter(({ name }) => !isHidden(name) && !SKIPPED_DIRECTORIES.has(name))
      .filter((entry) => entry.isDirectory())
      .map(({ name }) => ({ folder: join(folder, name), skill: skill ?? name }));

  const watchQueue = (queue) => {
    for (const { folder, skill } of queue) {
      if (watchers.has(folder)) continue;
      if (watchers.size >= WATCHED_FOLDERS_MAX && dirname(folder) !== root) {
        reportLimit(`limite de ${WATCHED_FOLDERS_MAX} pastas`);
        continue;
      }
      try {
        if (!isDirectory(folder)) continue;
        watchFolder(folder, skill);
        queue.push(...subfolders(folder, skill));
      } catch (error) {
        if (error.code !== "ENOENT") reportLimit(error.message);
      }
    }
  };

  const watchTree = (folder, skill) => watchQueue([{ folder, skill }]);

  watchFolder(root);
  watchQueue(subfolders(root));
  return {
    close: () => {
      for (const watcher of watchers.values()) watcher.close();
      watchers.clear();
    },
  };
};

export const watchDirectory = (directory, onChange, log) => {
  if (process.platform === "linux") return watchFolders(resolve(directory), onChange, log);
  const watcher = watch(directory, { recursive: true }, (_event, file) => {
    const segments = file && visibleSegments(file);
    if (segments?.length) onChange(segments[0]);
  });
  return watcher.on("error", (error) => log(`skills: erro ao observar: ${error.message}`));
};

export const createSkillSync = ({ directories, connection, onStatus, log }) => {
  let watchers = [];
  let pending = new Map();
  let timer = null;
  let syncing = false;

  const schedule = (delay) => {
    clearTimeout(timer);
    timer = setTimeout(flush, delay);
  };

  const queue = (directory, name) => {
    if (!name || isHidden(name)) return;
    pending.set(`${directory}\0${name}`, { directory, name });
    schedule(DEBOUNCE_MS);
  };

  async function flush() {
    timer = null;
    if (pending.size === 0) return;
    if (syncing) return schedule(DEBOUNCE_MS);
    syncing = true;
    const batch = pending;
    pending = new Map();
    try {
      const skills = [...batch.values()].flatMap(({ directory, name }) => {
        try {
          return readSkill(directory, name) ?? [];
        } catch (error) {
          log(`skills: não consegui ler ${join(directory, name)}: ${error instanceof Error ? error.message : error}`);
          return [];
        }
      });
      for (let index = 0; index < skills.length; index += BATCH_SIZE) {
        await pushBatch(connection, skills.slice(index, index + BATCH_SIZE));
      }
      if (skills.length > 0) onStatus({ ok: true, at: new Date(), count: skills.length });
    } catch (error) {
      for (const [key, value] of batch) if (!pending.has(key)) pending.set(key, value);
      const message = error instanceof Error ? error.message : String(error);
      log(`skills: falha ao sincronizar: ${message}`);
      onStatus({ ok: false, at: new Date(), message });
      if (watchers.length > 0) schedule(RETRY_MS);
    } finally {
      syncing = false;
    }
  }

  const start = () => {
    if (watchers.length > 0) return;
    for (const directory of directories) {
      if (!existsSync(directory)) continue;
      try {
        watchers.push(watchDirectory(directory, (name) => queue(directory, name), log));
      } catch (error) {
        log(`skills: não consegui observar ${directory}: ${error instanceof Error ? error.message : error}`);
      }
    }
  };

  const stop = () => {
    clearTimeout(timer);
    timer = null;
    pending = new Map();
    for (const watcher of watchers) watcher.close();
    watchers = [];
  };

  return { start, stop, watching: () => watchers.length > 0 };
};
