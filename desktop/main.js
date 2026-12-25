import { execFile, spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import {
  appendFileSync,
  chmodSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createConnection, createServer } from "node:net";
import { delimiter, dirname, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  Notification,
  nativeImage,
  nativeTheme,
  safeStorage,
  screen,
  session,
  shell,
  Tray,
} from "electron";
import { canStoreKey, createConfirmGate, keyApproval, readKeyStatus } from "./agent-key.js";
import { answersHealth, chooserFocus, chooserOptions, listedServers, planChoice, reconnectDelay, waitForHealth } from "./server-choice.js";
import { createServerGuard } from "./server-guard.js";
import { isOAuthHandoff, isOpenLink, MAX_URL_LENGTH, parseServerUrl, readConnectLink, URL_ERRORS } from "./server-url.js";
import electronUpdater from "electron-updater";
import { canUpdateInPlace, createAutoUpdate, hasDeveloperId, updateText } from "./auto-update.js";
import { installMacUpdate } from "./mac-install.js";
import { createSkillSync, skillDirectories } from "./skills-sync.js";
import { fetchExpectedHash, findUpdate, sha256File } from "./update.js";
import { UPDATE_PUBLIC_KEY } from "./update-key.js";
import { nativeText } from "./native-text.js";

const PREFERRED_PORT = 4312;
const PORT_ATTEMPTS = 20;
const PORT_PROBE_MS = 400;
const originFor = (port) => `http://127.0.0.1:${port}`;
const HEALTH_TIMEOUT_MS = 20_000;
const PROBE_TIMEOUT_MS = 6_000;
const STOP_TIMEOUT_MS = 5_000;
const REVEAL_AFTER_MS = 1_000;
const LOAD_LIMIT_MS = 15_000;
const LOAD_TIMED_OUT = -7;
const HANDOFF_TIMEOUT_MS = 4_000;
const FADE_MS = 220;
const FADE_STEPS = 12;
const MAX_NAME_LENGTH = 60;
const MAX_ID_LENGTH = 64;
const MAX_KEY_LENGTH = 512;
const PROTOCOL = "runelay";
const CLI_TIMEOUT_MS = 10 * 60 * 1000;
const CONFIRM_COOLDOWN_MS = 60_000;
const SHELL_PATH_TIMEOUT_MS = 5_000;
const LOCAL_SERVER = Object.freeze({ id: "local", name: "Este computador", kind: "local" });
const HIDDEN_FLAG = "--hidden";
const UPDATE_FIRST_CHECK_MS = 15_000;
const UPDATE_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
const TRAY_ICON_SIZE = { win32: 16, linux: 22 };
const TRAY_PLACE = process.platform === "darwin" ? "menuBar" : "systemTray";
const PANEL_WIDTH = 360;
const PANEL_MIN_HEIGHT = 160;
const PANEL_MAX_HEIGHT = 1200;
const PANEL_GAP = process.platform === "darwin" ? 4 : 8;
const PANEL_REOPEN_MS = 250;
const PANEL_FETCH_MS = 4_000;
const PANEL_SHADOW_MS = 200;
const PANEL_PAGES = Object.freeze({
  home: "/",
  settings: "/settings",
  connectors: "/connectors",
  reconnect: "/connectors/reconnect",
  activity: "/activity",
});
const PANEL_RECENT_CALLS = 3;
const PANEL_CATALOG_ICONS = 3;
const PANEL_SEARCH_LIMIT = 5;
const PANEL_LOCALE_MS = 500;
const PANEL_LOCALES = ["pt-BR", "en", "zh-CN"];
const PANEL_ITEMS = Object.freeze({
  memory: { path: "/memory/", pattern: /^[a-z0-9]+(?:-[a-z0-9]+)*$/ },
  skill: { path: "/skills/", pattern: /^[a-z0-9]+(?:[-:][a-z0-9]+)*$/ },
});
const MAX_SLUG_LENGTH = 120;
const MAX_QUERY_LENGTH = 300;
const MAX_NOTE_LENGTH = 100_000;
const NOTE_SLUG_WORDS = 6;
const NOTE_SLUG_LENGTH = 80;
const NOTE_NAME_LENGTH = 60;
const NOTE_ATTEMPTS = 4;
const RESERVED_SOURCES = new Set(["skills", "memories", "runelay"]);
const SIMPLE_ICONS_URL = "https://cdn.simpleicons.org";
const EXTERNAL_PROTOCOLS = new Set(["https:", "http:", "mailto:"]);
const WEB_PROTOCOLS = new Set(["https:", "http:"]);
const ALLOWED_PERMISSIONS = new Set(["clipboard-sanitized-write"]);

const ERRORS = {
  ...URL_ERRORS,
  unreachable: "Não achei um servidor runelay nesse endereço. Confira o endereço e se o servidor está no ar.",
  invalidRequest: "Pedido inválido.",
  invalidName: "O nome precisa ter de 1 a 60 caracteres.",
  duplicate: "Esse servidor já está na lista.",
  notFound: "Servidor não encontrado.",
  renameLocal: "O servidor deste computador não pode ser renomeado.",
  removeLocal: "O servidor deste computador não pode ser removido.",
  removeActive: "Troque para outro servidor antes de remover este.",
  startupFailed: "Não consegui mudar a inicialização com o sistema.",
  missingKey: "Este computador ainda não tem uma chave para este servidor.",
  invalidKey: "Essa chave não vale neste servidor.",
  cliFailed: "Não consegui conferir os agentes deste computador.",
  cliMissing: "Não encontrei o runelay CLI nem o npx. Instale o Node.js para configurar os agentes.",
  cancelled: "Cancelado.",
  busy: "Já tem um pedido igual esperando resposta.",
  cooldown: "Pedido cancelado há pouco. Espere um minuto e tente de novo.",
  localOnly: "Isso só pode ser feito na tela do runelay deste computador. Troque para Este computador no menu Servidor.",
};

let server = null;
let window = null;
let chooser = null;
let config = null;
let home = null;
let activeOrigin = null;
let failurePromptOpen = false;
let reconnectAttempt = 0;
let reconnectTimer = null;
let reconnectProbe = null;
let probeLoading = false;
let loadTimer = null;
let chooserContext = { mode: "setup", focus: null };
let handoff = null;
let tray = null;
let pendingEntry = null;
let updateBusy = false;
let autoUpdatePromise = null;
let autoUpdate = null;
let installerVersion = null;
let skillSync = null;
let skillStatus = null;
let localPort = PREFERRED_PORT;
let localOrigin = originFor(PREFERRED_PORT);
let launched = false;
let pendingConnect = null;
let panel = null;
let panelHeight = 420;
let panelPlacement = "below";
let panelHiddenAt = 0;
let panelSearch = null;

const SERVER = process.platform === "win32" ? "runelay-server.exe" : "runelay-server";

const appFile = (...parts) => join(import.meta.dirname, ...parts);

const userHome = () => process.env.RUNELAY_HOME || app.getPath("home");

const devIcon = () => appFile("build", "icon.png");

const windowIcon = () => (app.isPackaged || process.platform === "darwin" ? undefined : devIcon());

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const deferred = () => {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

const fade = async (target, from, to) => {
  if (!target || target.isDestroyed()) return;
  for (let step = 1; step <= FADE_STEPS; step += 1) {
    await wait(FADE_MS / FADE_STEPS);
    if (target.isDestroyed()) return;
    target.setOpacity(from + ((to - from) * step) / FADE_STEPS);
  }
};

const resource = (name) =>
  app.isPackaged ? join(process.resourcesPath, name) : join(import.meta.dirname, "resources", process.arch, name);

const webDist = () => (app.isPackaged ? join(process.resourcesPath, "web") : join(import.meta.dirname, "..", "apps", "web", "dist"));

const securePreferences = (preload) => ({
  preload,
  contextIsolation: true,
  sandbox: true,
  nodeIntegration: false,
});

const configPath = () => join(app.getPath("userData"), "config.json");

const prefsPath = () => join(app.getPath("userData"), "desktop-prefs.json");

const readPrefs = () => {
  try {
    const stored = JSON.parse(readFileSync(prefsPath(), "utf8"));
    return stored && typeof stored === "object" && !Array.isArray(stored) ? stored : {};
  } catch {
    return {};
  }
};

const writePrefs = (patch) => {
  mkdirSync(app.getPath("userData"), { recursive: true });
  writeFileSync(prefsPath(), JSON.stringify({ ...readPrefs(), ...patch }, null, 2), { mode: 0o600 });
};

const launchArgs = () => (app.isPackaged ? [HIDDEN_FLAG] : [app.getAppPath(), HIDDEN_FLAG]);

const autostartPath = () =>
  join(process.env.XDG_CONFIG_HOME || join(app.getPath("home"), ".config"), "autostart", "runelay.desktop");

const quoteExec = (value) =>
  `"${value
    .replace(/["`$\\]/g, (char) => `\\${char}`)
    .replace(/\\/g, "\\\\")
    .replace(/%/g, "%%")}"`;

const autostartEntry = () =>
  [
    "[Desktop Entry]",
    "Type=Application",
    "Name=runelay",
    `Exec=${[process.env.APPIMAGE ?? process.execPath, ...launchArgs()].map(quoteExec).join(" ")}`,
    "Terminal=false",
    "X-GNOME-Autostart-enabled=true",
    "",
  ].join("\n");

const loginItemSupported = () => app.isPackaged || process.platform !== "darwin";

const readOpenAtLogin = () => {
  if (!loginItemSupported()) return false;
  try {
    if (process.platform === "linux") return existsSync(autostartPath());
    return app.getLoginItemSettings({ args: launchArgs() }).openAtLogin;
  } catch {
    return false;
  }
};

const writeOpenAtLogin = (enabled) => {
  if (!loginItemSupported()) throw new Error("login item needs the packaged app on macOS");
  if (process.platform !== "linux") return app.setLoginItemSettings({ openAtLogin: enabled, args: launchArgs() });
  const file = autostartPath();
  if (!enabled) return rmSync(file, { force: true });
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, autostartEntry(), { mode: 0o644 });
};

const refreshAutostart = () => {
  if (process.platform !== "linux") return;
  try {
    const file = autostartPath();
    if (existsSync(file) && readFileSync(file, "utf8") !== autostartEntry()) writeOpenAtLogin(true);
  } catch {}
};

const openedHidden = () =>
  process.argv.includes(HIDDEN_FLAG) || (process.platform === "darwin" && app.getLoginItemSettings().wasOpenedAtLogin);

const readName = (value) => {
  if (typeof value !== "string") return null;
  const name = value.trim();
  return name.length >= 1 && name.length <= MAX_NAME_LENGTH ? name : null;
};

const defaultName = (url) => new URL(url).hostname.slice(0, MAX_NAME_LENGTH);

const readId = (value) => (typeof value === "string" && value.length > 0 && value.length <= MAX_ID_LENGTH ? value : null);

const encryptionAvailable = () => {
  try {
    if (!safeStorage.isEncryptionAvailable()) return false;
    return process.platform !== "linux" || safeStorage.getSelectedStorageBackend() !== "basic_text";
  } catch {
    return false;
  }
};

const plaintextAllowed = () => readPrefs().allowPlaintextSecrets === true;

const unsealKey = (sealed) => {
  try {
    return safeStorage.decryptString(Buffer.from(sealed, "base64"));
  } catch {
    return null;
  }
};

const sealKey = (apiKey) => {
  if (encryptionAvailable()) return { apiKeySealed: safeStorage.encryptString(apiKey).toString("base64") };
  return plaintextAllowed() ? { apiKey } : {};
};

const readApiKey = (entry) => {
  const apiKey = typeof entry?.apiKeySealed === "string" ? unsealKey(entry.apiKeySealed) : entry?.apiKey;
  return typeof apiKey === "string" && apiKey.length > 0 ? { apiKey } : {};
};

const readRemote = (entry) => {
  if (!entry || entry.kind !== "remote" || !readId(entry.id) || entry.id === LOCAL_SERVER.id) return null;
  if (typeof entry.url !== "string") return null;
  const parsed = parseServerUrl(entry.url);
  if (parsed.error) return null;
  return {
    id: entry.id,
    name: readName(entry.name) ?? defaultName(parsed.url),
    kind: "remote",
    url: parsed.url,
    ...readApiKey(entry),
  };
};

const buildConfig = (remotes, active, { local, syncSkills } = {}) => {
  const servers = [{ ...LOCAL_SERVER, ...readApiKey(local) }];
  for (const remote of remotes) {
    if (servers.some((entry) => entry.id === remote.id || entry.url === remote.url)) continue;
    servers.push(remote);
  }
  return {
    active: servers.some((entry) => entry.id === active) ? active : LOCAL_SERVER.id,
    servers,
    syncSkills: syncSkills !== false,
  };
};

const migrateConfig = (stored) => {
  const options = { syncSkills: stored?.syncSkills };
  if (stored?.mode === "local") return buildConfig([], LOCAL_SERVER.id, options);
  if (stored?.mode === "remote") {
    const remote = readRemote({ id: randomUUID(), kind: "remote", url: stored.url });
    return remote ? buildConfig([remote], remote.id, options) : null;
  }
  if (!Array.isArray(stored?.servers)) return null;
  const local = stored.servers.find((entry) => entry?.id === LOCAL_SERVER.id);
  return buildConfig(stored.servers.map(readRemote).filter(Boolean), stored.active, { ...options, local });
};

const persistedConfig = (next) => ({
  ...next,
  servers: next.servers.map(({ apiKey, apiKeySealed: _sealed, ...entry }) => ({ ...entry, ...(apiKey ? sealKey(apiKey) : {}) })),
});

const stripSecrets = (entry) => {
  if (!entry || typeof entry !== "object") return entry;
  const { apiKey: _key, apiKeySealed: _sealed, ...rest } = entry;
  return rest;
};

const withoutSecrets = (value) => (Array.isArray(value?.servers) ? { ...value, servers: value.servers.map(stripSecrets) } : value);

const hasPlainKey = (stored) => Array.isArray(stored?.servers) && stored.servers.some((entry) => typeof entry?.apiKey === "string");

const writeConfig = (next) => {
  mkdirSync(app.getPath("userData"), { recursive: true });
  writeFileSync(configPath(), JSON.stringify(persistedConfig(next), null, 2), { mode: 0o600 });
  chmodSync(configPath(), 0o600);
};

const readConfig = () => {
  let stored;
  try {
    stored = JSON.parse(readFileSync(configPath(), "utf8"));
  } catch {
    return null;
  }
  const next = migrateConfig(stored);
  const changed = next && JSON.stringify(withoutSecrets(next)) !== JSON.stringify(withoutSecrets(stored));
  if (next && (changed || (hasPlainKey(stored) && encryptionAvailable()))) writeConfig(next);
  return next;
};

const saveConfig = (next) => {
  writeConfig(next);
  config = next;
  Menu.setApplicationMenu(buildMenu());
};

const activeServer = () => config.servers.find((entry) => entry.id === config.active) ?? LOCAL_SERVER;

const findServer = (id) => config.servers.find((entry) => entry.id === id) ?? null;

const findByUrl = (url) => config?.servers.find((entry) => entry.url === url) ?? null;

const isLocalActive = () => Boolean(config) && activeServer().kind === "local";

const logPath = () => join(app.getPath("userData"), "desktop.log");

const log = (line) => {
  try {
    appendFileSync(logPath(), `${new Date().toISOString()} ${line}\n`, { mode: 0o600 });
  } catch {}
};

const cliConfigPath = () =>
  join(process.env.XDG_CONFIG_HOME || join(userHome(), ".config"), "runelay", "config.json");

const serverIdentity = (raw) => {
  try {
    const parsed = new URL(raw);
    const host = parsed.hostname === "localhost" ? "127.0.0.1" : parsed.hostname;
    return `${parsed.protocol}//${host}:${parsed.port}${parsed.pathname.replace(/\/+$/, "")}`;
  } catch {
    return null;
  }
};

const readCliKey = (url) => {
  try {
    const stored = JSON.parse(readFileSync(cliConfigPath(), "utf8"));
    if (typeof stored?.apiKey !== "string" || !stored.apiKey) return null;
    return serverIdentity(stored.url) === serverIdentity(url) ? stored.apiKey : null;
  } catch {
    return null;
  }
};

const skillConnection = () => {
  const active = activeServer();
  const url = active.kind === "local" ? localOrigin : active.url;
  const apiKey = active.apiKey ?? readCliKey(url);
  return apiKey ? { url, apiKey } : null;
};

const activeUrl = () => {
  const active = activeServer();
  return active.kind === "local" ? localOrigin : active.url;
};

const keyStatus = (url, apiKey) => readKeyStatus(url, apiKey, { timeoutMs: PROBE_TIMEOUT_MS });

const agentConnection = async () => {
  const connection = skillConnection();
  if (!connection) return null;
  return (await keyStatus(connection.url, connection.apiKey)).status === "invalid" ? null : connection;
};

const storeApiKey = (apiKey, approval) => {
  if (!canStoreKey(approval)) return false;
  saveConfig({
    ...config,
    servers: config.servers.map((entry) => (entry.id === config.active ? { ...entry, apiKey } : entry)),
  });
  startSkillSync();
  return true;
};

const EXTRA_PATH_DIRS = [
  [".local", "bin"],
  [".bun", "bin"],
  [".claude", "local"],
  [".npm-global", "bin"],
  [".volta", "bin"],
  [".cargo", "bin"],
];

const SYSTEM_PATH_DIRS = ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"];

const PATH_MARKER = "__RUNELAY_PATH__";

const loginShellPath = () =>
  new Promise((resolve) => {
    if (process.platform === "win32") return resolve("");
    execFile(
      process.env.SHELL || "/bin/sh",
      ["-ilc", `printf '${PATH_MARKER}%s${PATH_MARKER}' "$PATH"`],
      { timeout: SHELL_PATH_TIMEOUT_MS, encoding: "utf8" },
      (_error, stdout) => resolve(String(stdout ?? "").split(PATH_MARKER)[1] ?? ""),
    );
  });

let agentPathPromise = null;

const agentPath = () => {
  agentPathPromise ??= loginShellPath().then((shellPath) => {
    const home = userHome();
    const parts = [
      ...shellPath.split(delimiter),
      ...(process.env.PATH ?? "").split(delimiter),
      ...EXTRA_PATH_DIRS.map((segments) => join(home, ...segments)),
      ...(process.platform === "win32" ? [] : SYSTEM_PATH_DIRS),
    ];
    return [...new Set(parts.filter(Boolean))].join(delimiter);
  });
  return agentPathPromise;
};

const lastJsonLine = (output) => {
  const lines = output.trim().split("\n").reverse();
  for (const line of lines) {
    try {
      return JSON.parse(line);
    } catch {}
  }
  return null;
};

const CLI_NAMES = process.platform === "win32" ? ["runelay.exe", "runelay.cmd"] : ["runelay"];

const cliInvocation = (path) => {
  for (const dir of path.split(delimiter)) {
    for (const name of CLI_NAMES) {
      const candidate = join(dir, name);
      if (!existsSync(candidate)) continue;
      if (candidate.endsWith(".cmd")) return { command: `"${candidate}"`, args: [], shell: true };
      return { command: candidate, args: [], shell: false };
    }
  }
  const win = process.platform === "win32";
  return { command: win ? "npx.cmd" : "npx", args: ["-y", "runelay@latest"], shell: win };
};

const runCli = async (args, connection) => {
  const path = await agentPath();
  const { command, args: prefix, shell } = cliInvocation(path);
  const env = {
    ...process.env,
    PATH: path,
    RUNELAY_URL: connection.url,
    RUNELAY_API_KEY: connection.apiKey,
    NO_COLOR: "1",
  };
  return new Promise((resolve) => {
    let stdout = "";
    let child;
    try {
      child = spawn(command, [...prefix, ...args, "--json"], {
        env,
        stdio: ["ignore", "pipe", "pipe"],
        shell,
      });
    } catch (error) {
      return resolve({ code: -1, report: null, error: error instanceof Error ? error.message : String(error) });
    }
    const timer = setTimeout(() => child.kill(), CLI_TIMEOUT_MS);
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      for (const line of String(chunk).split("\n")) if (line.trim()) log(`cli ${args[0]}: ${line}`);
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      resolve({ code: -1, report: null, error: error.code === "ENOENT" ? ERRORS.cliMissing : error.message });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      const report = lastJsonLine(stdout);
      resolve({ code, report, error: report?.error?.message ?? null, errorCode: report?.error?.code ?? null });
    });
  });
};

let openablePaths = new Set();

const rememberPaths = (checks) => {
  openablePaths = new Set((checks ?? []).flatMap((check) => check.paths ?? []));
};

const runDoctorReport = async (connection) => {
  const { report, error, errorCode } = await runCli(["doctor"], connection);
  if (!report || report.command !== "doctor")
    return { error: error ?? ERRORS.cliFailed, errorCode: errorCode ?? null, agents: [], checks: [] };
  rememberPaths(report.checks);
  return { error: null, agents: report.agents, checks: report.checks };
};

const agentKeyGate = createConfirmGate({ cooldownMs: CONFIRM_COOLDOWN_MS });

const setupGate = createConfirmGate({ cooldownMs: CONFIRM_COOLDOWN_MS });
const serverGate = createConfirmGate({ cooldownMs: CONFIRM_COOLDOWN_MS });

const setupAgents = async (emit, connection) => {
  const step = (id, status, message = null) => emit({ type: "step", step: id, status, message });

  step("detect", "running");
  const detected = await runDoctorReport(connection);
  if (detected.error) {
    step("detect", "failed", detected.error);
    return { error: detected.error, code: "cli_failed", errorCode: detected.errorCode };
  }
  emit({ type: "agents", agents: detected.agents });
  step("detect", "done");

  step("migrate", "running");
  const migrated = await runCli(["migrate", "--yes"], connection);
  const migrate = migrated.report?.command === "migrate" ? migrated.report : null;
  step("migrate", migrate ? "done" : "failed", migrate ? null : migrated.error);

  step("connect", "running");
  const connected = await runCli(["connect"], connection);
  const connect = connected.report?.command === "connect" ? connected.report : null;
  if (connect) emit({ type: "agents", agents: connect.agents });
  step("connect", connect ? "done" : "failed", connect ? null : connected.error);

  step("pull", "running");
  const pulled = await runCli(["pull"], connection);
  step("pull", pulled.code === 0 ? "done" : "failed", pulled.code === 0 ? null : pulled.error);

  if (isLocalActive() && !readOpenAtLogin()) {
    try {
      writeOpenAtLogin(true);
    } catch {}
  }

  step("doctor", "running");
  const doctor = await runDoctorReport(connection);
  if (!doctor.error) emit({ type: "agents", agents: doctor.agents });
  step("doctor", doctor.error ? "failed" : "done", doctor.error);
  startSkillSync();

  return {
    error: null,
    code: null,
    agents: doctor.error ? (connect?.agents ?? detected.agents) : doctor.agents,
    checks: doctor.checks,
    imported: migrate?.imported ?? null,
    archived: migrate?.archived ?? null,
    pendingLogins: migrate?.pendingLogins ?? [],
    reconnectUrl: migrate?.reconnectUrl ?? null,
    failed: [migrate ? null : "migrate", connect ? null : "connect", pulled.code === 0 ? null : "pull"].filter(Boolean),
  };
};

const runsInBackground = () => Boolean(config) && Boolean(tray);

const isRunelayServer = async (base) => {
  const signal = AbortSignal.timeout(PROBE_TIMEOUT_MS);
  if (await answersHealth(base, signal)) return true;
  return fetch(`${base}/v1/setup`, { signal })
    .then((response) => response.status === 401)
    .catch(() => false);
};

const resolveRemoteUrl = async (raw) => {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > MAX_URL_LENGTH) return { error: ERRORS.invalidRequest };
  const parsed = parseServerUrl(raw);
  if (parsed.error) return parsed;
  if (findByUrl(parsed.url)) return { error: ERRORS.duplicate };
  if (!(await isRunelayServer(parsed.url))) return { error: ERRORS.unreachable };
  return parsed;
};

const hasOnlyKeys = (input, allowed) =>
  Boolean(input) && typeof input === "object" && !Array.isArray(input) && Object.keys(input).every((key) => allowed.includes(key));

const resolveChoice = async (input) => {
  if (!hasOnlyKeys(input, ["mode", "url"])) return { error: ERRORS.invalidRequest };
  if (input.mode === "local" && input.url === undefined) return { config: buildConfig([], LOCAL_SERVER.id) };
  if (input.mode !== "remote") return { error: ERRORS.invalidRequest };
  const result = await resolveRemoteUrl(input.url);
  if (result.error) return result;
  const remote = { id: randomUUID(), name: defaultName(result.url), kind: "remote", url: result.url };
  return { config: buildConfig([remote], remote.id) };
};

const isFromWindow = (event, target) =>
  Boolean(target && !target.isDestroyed() && event.sender === target.webContents && event.senderFrame && !event.senderFrame.parent);

const senderOrigin = (event) => {
  try {
    return new URL(event.senderFrame.url).origin;
  } catch {
    return null;
  }
};

const isFromMainWindow = (event) => Boolean(config) && isFromWindow(event, window) && senderOrigin(event) === activeOrigin;

const isFromLocalUi = (event) => isFromMainWindow(event) && isLocalActive() && senderOrigin(event) === localOrigin;

const hostOf = (url) => {
  try {
    return new URL(url).host;
  } catch {
    return String(url);
  }
};

const confirmAction = async ({ message, detail, confirmLabel }) => {
  const { response } = await messageBox({
    type: "warning",
    buttons: [text().cancel, confirmLabel],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
    message,
    detail,
  });
  return response === 1;
};

const organizationText = (organization) =>
  organization?.name ? text().organization(organization.name) : text().unnamedOrganization;

const confirmSetup = (organization) => {
  const target = organizationText(organization);
  if (isLocalActive())
    return confirmAction({
      message: text().setupLocal.message,
      detail: text().setupLocal.detail(target),
      confirmLabel: text().setupLocal.confirm,
    });
  const host = hostOf(activeUrl());
  return confirmAction({
    message: text().setupRemote.message(target, host),
    detail: text().setupRemote.detail(target, host),
    confirmLabel: text().setupRemote.confirm,
  });
};

const confirmAgentKey = (organization, changed) => {
  const target = organizationText(organization);
  const host = hostOf(activeUrl());
  const copy = changed ? text().keyChange : text().keyUse;
  return confirmAction({
    message: copy.message(target, host),
    detail: copy.detail(target),
    confirmLabel: copy.confirm,
  });
};

const stopServer = () =>
  new Promise((resolve) => {
    if (!server || server.exitCode !== null || server.signalCode !== null) return resolve();
    const timer = setTimeout(resolve, STOP_TIMEOUT_MS);
    server.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
    server.kill();
  });

const relaunch = async () => {
  cancelReconnect();
  await stopServer();
  app.relaunch();
  app.exit(0);
};

const activateServer = async (id) => {
  if (!config || id === config.active || !findServer(id)) {
    if (config) Menu.setApplicationMenu(buildMenu());
    return;
  }
  saveConfig({ ...config, active: id });
  await relaunch();
};

const serverMenu = () => ({
  label: text().menu.server,
  submenu: [
    ...config.servers.map((entry) => ({
      label: entry.name,
      type: "radio",
      checked: entry.id === config.active,
      click: () => activateServer(entry.id),
    })),
    { type: "separator" },
    { label: text().menu.connectCloud, click: () => openServerChooser("add", "cloud") },
    { label: text().menu.addServer, click: () => openServerChooser("add", "remote") },
  ],
});

function buildMenu() {
  const servers = config ? [serverMenu(), { type: "separator" }] : [];
  const skills = config && !tray ? [...skillMenuItems(), { type: "separator" }] : [];
  if (process.platform === "darwin") {
    return Menu.buildFromTemplate([
      {
        label: app.name,
        submenu: [
          { role: "about" },
          { label: text().menu.checkUpdates, click: () => checkForUpdates(true) },
          ...restartItems(),
          { type: "separator" },
          ...servers,
          ...skills,
          { role: "services" },
          { type: "separator" },
          { role: "hide" },
          { role: "hideOthers" },
          { role: "unhide" },
          { type: "separator" },
          { role: "quit" },
        ],
      },
      { role: "fileMenu" },
      { role: "editMenu" },
      { role: "viewMenu" },
      { role: "windowMenu" },
    ]);
  }
  return Menu.buildFromTemplate([
    {
      label: text().menu.file,
      submenu: [
        ...servers,
        { label: text().menu.checkUpdates, click: () => checkForUpdates(true) },
        ...restartItems(),
        { type: "separator" },
        { role: "quit" },
      ],
    },
    { role: "editMenu" },
    { role: "viewMenu" },
    { role: "windowMenu" },
  ]);
}

const guard = (handler) => (event, ...args) => {
  if (!isFromMainWindow(event)) throw new Error("forbidden");
  return handler(...args);
};

const localGuard = (handler) => (event, ...args) => {
  if (!isFromMainWindow(event)) throw new Error("forbidden");
  if (!isFromLocalUi(event)) return { error: ERRORS.localOnly };
  return handler(...args);
};

const serverGuard = createServerGuard({
  fromMainWindow: isFromMainWindow,
  fromLocalUi: isFromLocalUi,
  gate: serverGate,
  busy: { error: ERRORS.busy },
  cooldown: { error: ERRORS.cooldown },
});

const requestOrigin = (local) => (local ? "" : text().requestOrigin(hostOf(activeOrigin)));

const registerBridge = () => {
  ipcMain.handle(
    "runelay:list-servers",
    guard(() => ({
      active: config.active,
      servers: config.servers.map(({ id, name, kind, url }) => ({ id, name, kind, url: kind === "local" ? localOrigin : (url ?? null) })),
    })),
  );
  ipcMain.handle(
    "runelay:add-server",
    serverGuard(async ({ local, cancel }, input) => {
      if (!hasOnlyKeys(input, ["name", "url"])) return { error: ERRORS.invalidRequest, id: null };
      const name = input.name === undefined ? undefined : readName(input.name);
      if (name === null) return { error: ERRORS.invalidName, id: null };
      const result = await resolveRemoteUrl(input.url);
      if (result.error) return { error: result.error, id: null };
      if (findByUrl(result.url)) return { error: ERRORS.duplicate, id: null };
      const approved = await confirmAction({
        message: text().addServer.message(hostOf(result.url)),
        detail: `${text().addServer.detail(result.url)}${requestOrigin(local)}`,
        confirmLabel: text().addServer.confirm,
      });
      if (!approved) {
        cancel();
        return { error: ERRORS.cancelled, id: null };
      }
      const remote = { id: randomUUID(), name: name ?? defaultName(result.url), kind: "remote", url: result.url };
      saveConfig({ ...config, servers: [...config.servers, remote] });
      return { error: null, id: remote.id };
    }),
  );
  ipcMain.handle(
    "runelay:switch-server",
    serverGuard(async ({ local, cancel }, id) => {
      const target = readId(id) ? findServer(id) : null;
      if (!target) return { error: ERRORS.notFound };
      if (id === config.active) return { error: null };
      const approved = await confirmAction({
        message: text().switchServer.message(target.name),
        detail: `${
          target.kind === "local" ? text().switchServer.local : text().switchServer.remote(target.url)
        }${requestOrigin(local)}`,
        confirmLabel: text().switchServer.confirm,
      });
      if (!approved) {
        cancel();
        return { error: ERRORS.cancelled };
      }
      await activateServer(id);
      return { error: null };
    }),
  );
  ipcMain.handle(
    "runelay:rename-server",
    serverGuard(async ({ local, cancel }, id, rawName) => {
      const target = readId(id) ? findServer(id) : null;
      if (!target) return { error: ERRORS.notFound };
      if (id === LOCAL_SERVER.id) return { error: ERRORS.renameLocal };
      const name = readName(rawName);
      if (!name) return { error: ERRORS.invalidName };
      if (!local) {
        const approved = await confirmAction({
          message: text().renameServer.message(target.name, name),
          detail: `${text().renameServer.detail(target.url)}${requestOrigin(local)}`,
          confirmLabel: text().renameServer.confirm,
        });
        if (!approved) {
          cancel();
          return { error: ERRORS.cancelled };
        }
        if (!findServer(id)) return { error: ERRORS.notFound };
      }
      saveConfig({ ...config, servers: config.servers.map((entry) => (entry.id === id ? { ...entry, name } : entry)) });
      return { error: null };
    }),
  );
  ipcMain.handle(
    "runelay:remove-server",
    serverGuard(async ({ local, cancel }, id) => {
      const target = readId(id) ? findServer(id) : null;
      if (!target) return { error: ERRORS.notFound };
      if (id === LOCAL_SERVER.id) return { error: ERRORS.removeLocal };
      if (id === config.active) return { error: ERRORS.removeActive };
      if (!local) {
        const approved = await confirmAction({
          message: text().removeServer.message(target.name),
          detail: `${text().removeServer.detail(target.url)}${requestOrigin(local)}`,
          confirmLabel: text().removeServer.confirm,
        });
        if (!approved) {
          cancel();
          return { error: ERRORS.cancelled };
        }
        if (!findServer(id) || id === config.active) return { error: ERRORS.notFound };
      }
      saveConfig({ ...config, servers: config.servers.filter((entry) => entry.id !== id) });
      return { error: null };
    }),
  );
  ipcMain.handle(
    "runelay:get-startup",
    guard(() => ({ supported: Boolean(config) && loginItemSupported(), local: isLocalActive(), openAtLogin: readOpenAtLogin() })),
  );
  ipcMain.handle(
    "runelay:agent-key-status",
    guard(async () => ({ ready: Boolean(await agentConnection()) })),
  );
  ipcMain.handle("runelay:save-agent-key", async (event, apiKey) => {
    if (!isFromMainWindow(event)) throw new Error("forbidden");
    if (typeof apiKey !== "string" || apiKey.length < 8 || apiKey.length > MAX_KEY_LENGTH) {
      return { error: ERRORS.invalidRequest };
    }
    const trustedOrigin = isFromLocalUi(event);
    const origin = activeOrigin;
    return agentKeyGate.run(
      async (cancel) => {
        const url = activeUrl();
        const next = await keyStatus(url, apiKey);
        if (next.status !== "valid") return { error: next.status === "invalid" ? ERRORS.invalidKey : ERRORS.unreachable };
        const stored = skillConnection();
        if (stored?.apiKey === apiKey) return { error: null };
        const current = stored ? await keyStatus(stored.url, stored.apiKey) : null;
        const approval = keyApproval({ trustedOrigin, current, next });
        if (approval.required) {
          if (!(await confirmAgentKey(next.organization, approval.organizationChanged))) {
            cancel();
            return { error: ERRORS.cancelled, code: "cancelled" };
          }
          if (origin !== activeOrigin || activeUrl() !== url) return { error: ERRORS.cancelled, code: "cancelled" };
          approval.confirmed = true;
        }
        return storeApiKey(apiKey, approval) ? { error: null } : { error: ERRORS.cancelled, code: "cancelled" };
      },
      { busy: { error: ERRORS.busy, code: "busy" }, cooldown: { error: ERRORS.cooldown, code: "cooldown" } },
    );
  });
  ipcMain.handle("runelay:setup-agents", async (event) => {
    if (!isFromMainWindow(event)) throw new Error("forbidden");
    const sender = event.sender;
    const emit = (payload) => {
      if (!sender.isDestroyed()) sender.send("runelay:setup-progress", payload);
    };
    const origin = activeOrigin;
    return setupGate.run(
      async (cancel) => {
        const connection = skillConnection();
        const checked = connection ? await keyStatus(connection.url, connection.apiKey) : null;
        if (!checked || checked.status === "invalid") return { error: ERRORS.missingKey, code: "missing_key" };
        if (checked.status !== "valid") return { error: ERRORS.unreachable, code: "unreachable" };
        if (!(await confirmSetup(checked.organization))) {
          cancel();
          return { error: ERRORS.cancelled, code: "cancelled" };
        }
        const current = skillConnection();
        if (origin !== activeOrigin || current?.url !== connection.url || current?.apiKey !== connection.apiKey) {
          return { error: ERRORS.cancelled, code: "cancelled" };
        }
        return setupAgents(emit, connection);
      },
      { cooldown: { error: ERRORS.cooldown, code: "cooldown" } },
    );
  });
  ipcMain.handle(
    "runelay:doctor",
    guard(async () => {
      const connection = await agentConnection();
      if (!connection) return { error: ERRORS.missingKey, code: "missing_key", agents: [], checks: [] };
      return { ...(await runDoctorReport(connection)), code: null };
    }),
  );
  ipcMain.handle(
    "runelay:skills-sync-status",
    guard(() => skillSyncSnapshot()),
  );
  ipcMain.handle(
    "runelay:set-skills-sync",
    localGuard((enabled) => {
      if (typeof enabled !== "boolean") return { error: ERRORS.invalidRequest, ...skillSyncSnapshot() };
      setSkillSync(enabled);
      return { error: null, ...skillSyncSnapshot() };
    }),
  );
  ipcMain.handle(
    "runelay:open-path",
    guard(async (path) => {
      if (typeof path !== "string" || !openablePaths.has(path)) return { error: ERRORS.invalidRequest };
      const failure = await shell.openPath(path);
      return { error: failure || null };
    }),
  );
  ipcMain.handle(
    "runelay:update-status",
    guard(() => updateStatus()),
  );
  ipcMain.handle(
    "runelay:install-update",
    localGuard(() => updateFromPanel()),
  );
  ipcMain.handle(
    "runelay:set-startup",
    guard((enabled) => {
      if (typeof enabled !== "boolean") return { error: ERRORS.invalidRequest, openAtLogin: readOpenAtLogin() };
      try {
        writeOpenAtLogin(enabled);
      } catch {
        return { error: ERRORS.startupFailed, openAtLogin: readOpenAtLogin() };
      }
      return { error: null, openAtLogin: readOpenAtLogin() };
    }),
  );
};

const createChooserWindow = () => {
  const created = new BrowserWindow({
    width: 560,
    height: 720,
    center: true,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    title: "runelay",
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default",
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#0c0d0e" : "#fdfdfd",
    show: false,
    icon: windowIcon(),
    webPreferences: securePreferences(appFile("chooser", "preload.cjs")),
  });
  created.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  created.webContents.on("will-navigate", (event) => event.preventDefault());
  return created;
};

const registerChooserBridge = () => {
  ipcMain.handle("chooser:context", (event) => {
    if (!isFromWindow(event, chooser)) throw new Error("forbidden");
    const { mode, focus } = chooserContext;
    return {
      mode,
      focus,
      options: chooserOptions(mode),
      servers: chooserOptions(mode).servers && config ? listedServers(config.servers, config.active) : [],
    };
  });
  ipcMain.handle("chooser:cancel", (event) => {
    if (!isFromWindow(event, chooser)) throw new Error("forbidden");
    if (chooserOptions(chooserContext.mode).cancel) chooser.destroy();
  });
};

const chosenResult = (entry) => ({ error: null, kind: entry.kind, host: entry.kind === "remote" ? hostOf(entry.url) : null });

const openServerChooser = (mode, focus = null) => {
  if (!config) return;
  if (chooser && !chooser.isDestroyed()) {
    if (handoff) return;
    if (chooser.isMinimized()) chooser.restore();
    chooser.show();
    chooser.focus();
    return;
  }
  const startActive = config.active;
  let target = null;
  let pending = false;
  const own = createChooserWindow();
  chooser = own;
  chooserContext = { mode, focus: chooserFocus(focus) };
  ipcMain.removeHandler("chooser:choose");
  ipcMain.removeHandler("chooser:done");
  ipcMain.handle("chooser:choose", async (event, input) => {
    if (!isFromWindow(event, own) || chooser !== own) throw new Error("forbidden");
    if (target || pending) return { error: ERRORS.busy };
    const plan = planChoice(input, { mode, servers: config.servers, parse: parseServerUrl, errors: ERRORS });
    if (plan.error) return { error: plan.error };
    if (plan.kind === "switch") {
      target = findServer(plan.id);
      if (target.id !== config.active) saveConfig({ ...config, active: target.id });
      return chosenResult(target);
    }
    pending = true;
    const reachable = await isRunelayServer(plan.url);
    pending = false;
    if (!reachable) return { error: ERRORS.unreachable };
    if (own.isDestroyed()) return { error: ERRORS.cancelled };
    const existing = findByUrl(plan.url);
    target = existing ?? { id: randomUUID(), name: defaultName(plan.url), kind: "remote", url: plan.url };
    saveConfig({ ...config, servers: existing ? config.servers : [...config.servers, target], active: target.id });
    return chosenResult(target);
  });
  ipcMain.handle("chooser:done", (event) => {
    if (!isFromWindow(event, own)) throw new Error("forbidden");
    own.destroy();
  });
  own.once("ready-to-show", () => own.show());
  own.on("closed", () => {
    if (chooser === own) {
      chooser = null;
      ipcMain.removeHandler("chooser:choose");
      ipcMain.removeHandler("chooser:done");
    }
    if (!target) return;
    if (target.id !== startActive) return relaunch();
    reconnectAttempt = 0;
    cancelReconnect();
    if (window && !window.isDestroyed() && home) loadRemotePage(home);
  });
  own.loadFile(appFile("chooser", "index.html"));
};

const chooseServer = () =>
  new Promise((resolve) => {
    let chosen = false;
    chooserContext = { mode: "setup", focus: null };
    chooser = createChooserWindow();
    ipcMain.handle("chooser:choose", async (event, input) => {
      if (!isFromWindow(event, chooser)) throw new Error("forbidden");
      const result = await resolveChoice(input);
      if (result.error) return { error: result.error };
      if (chosen) return { error: ERRORS.invalidRequest };
      chosen = true;
      writeConfig(result.config);
      ipcMain.removeHandler("chooser:choose");
      handoff = { ready: deferred(), done: deferred() };
      resolve(result.config);
      await handoff.ready.promise;
      const active = activeServer();
      return { error: null, kind: active.kind, host: active.kind === "remote" ? new URL(active.url).host : null };
    });
    ipcMain.handle("chooser:done", (event) => {
      if (!isFromWindow(event, chooser)) throw new Error("forbidden");
      handoff?.done.resolve();
    });
    chooser.once("ready-to-show", () => chooser?.show());
    chooser.on("closed", () => {
      chooser = null;
      ipcMain.removeHandler("chooser:done");
      handoff?.ready.resolve();
      handoff?.done.resolve();
      if (!chosen) app.quit();
    });
    chooser.loadFile(appFile("chooser", "index.html"));
  });

const generateSecrets = () => ({
  secret: randomBytes(32).toString("hex"),
  setupToken: randomBytes(18).toString("hex"),
});

const askPlaintextSecrets = async () => {
  if (plaintextAllowed()) return true;
  const { response } = await dialog.showMessageBox({
    type: "warning",
    buttons: [text().plaintext.quit, text().plaintext.store],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
    message: text().plaintext.message,
    detail: text().plaintext.detail,
  });
  if (response !== 1) return false;
  writePrefs({ allowPlaintextSecrets: true });
  return true;
};

const loadSecrets = async () => {
  const dir = app.getPath("userData");
  mkdirSync(dir, { recursive: true });
  const sealed = join(dir, "secrets.bin");
  const plain = join(dir, "secrets.json");
  if (existsSync(sealed)) return JSON.parse(safeStorage.decryptString(readFileSync(sealed)));
  const secrets = existsSync(plain) ? JSON.parse(readFileSync(plain, "utf8")) : generateSecrets();
  if (!encryptionAvailable()) {
    if (!(await askPlaintextSecrets())) return null;
    writeFileSync(plain, JSON.stringify(secrets, null, 2), { mode: 0o600 });
    return secrets;
  }
  writeFileSync(sealed, safeStorage.encryptString(JSON.stringify(secrets)), { mode: 0o600 });
  rmSync(plain, { force: true });
  return secrets;
};

const portAnswers = (port) =>
  new Promise((resolve) => {
    const socket = createConnection({ port, host: "127.0.0.1" });
    const done = (answered) => {
      socket.destroy();
      resolve(answered);
    };
    socket.setTimeout(PORT_PROBE_MS, () => done(false));
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
  });

const portBindable = (port) =>
  new Promise((resolve) => {
    const probe = createServer();
    probe.once("error", () => resolve(false));
    probe.listen({ port, host: "127.0.0.1", exclusive: true }, () => probe.close(() => resolve(true)));
  });

const portFree = async (port) => !(await portAnswers(port)) && (await portBindable(port));

const pickLocalPort = async () => {
  const remembered = Number(readPrefs().localPort);
  const range = Array.from({ length: PORT_ATTEMPTS }, (_, index) => PREFERRED_PORT + index);
  const candidates = [...new Set([...(Number.isInteger(remembered) && remembered > 0 ? [remembered] : []), ...range])];
  for (const port of candidates) if (await portFree(port)) return port;
  return null;
};

const discoveryPath = () => join(userHome(), ".runelay", "desktop.json");

const publishLocalUrl = () => {
  try {
    mkdirSync(dirname(discoveryPath()), { recursive: true });
    writeFileSync(discoveryPath(), JSON.stringify({ url: localOrigin, pid: process.pid }, null, 2), { mode: 0o600 });
  } catch (error) {
    log(`não consegui gravar ${discoveryPath()}: ${error instanceof Error ? error.message : error}`);
  }
};

const unpublishLocalUrl = () => {
  try {
    const stored = JSON.parse(readFileSync(discoveryPath(), "utf8"));
    if (stored?.pid === process.pid) rmSync(discoveryPath(), { force: true });
  } catch {}
};

const healthy = () =>
  fetch(`${localOrigin}/health`, { signal: AbortSignal.timeout(1000) })
    .then((response) => response.ok)
    .catch(() => false);

const waitForServer = async () => {
  const deadline = Date.now() + HEALTH_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (await healthy()) return true;
    if (server?.exitCode !== null) return false;
    await wait(25);
  }
  return false;
};

const startServer = (secrets) => {
  const userData = app.getPath("userData");
  const log = createWriteStream(join(userData, "server.log"), { flags: "a", mode: 0o600 });
  server = spawn(resource(SERVER), [], {
    env: {
      HOME: process.env.HOME,
      USERPROFILE: process.env.USERPROFILE,
      SYSTEMROOT: process.env.SYSTEMROOT,
      PATH: process.env.PATH,
      RUNELAY_SECRET: secrets.secret,
      RUNELAY_SETUP_TOKEN: secrets.setupToken,
      RUNELAY_DATA: join(userData, "data"),
      RUNELAY_DESKTOP: "true",
      RUNELAY_ENABLE_STDIO: "true",
      WEB_DIST: webDist(),
      PUBLIC_URL: localOrigin,
      HOST: "127.0.0.1",
      PORT: String(localPort),
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  server.stdout.pipe(log);
  server.stderr.pipe(log);
};

const firstScreen = async (secrets) => {
  const setup = await fetch(`${localOrigin}/v1/setup`)
    .then((response) => response.json())
    .catch(() => null);
  return setup?.data?.needsSetup ? `${localOrigin}/login?mode=signup&token=${secrets.setupToken}` : localOrigin;
};

const isWebUrl = (url) => {
  try {
    return WEB_PROTOCOLS.has(new URL(url).protocol);
  } catch {
    return false;
  }
};

const openExternalSafely = (url) => {
  try {
    const parsed = new URL(url);
    if (!EXTERNAL_PROTOCOLS.has(parsed.protocol) || parsed.username || parsed.password) {
      log(`link externo bloqueado: ${parsed.protocol}`);
      return;
    }
    shell.openExternal(parsed.href).catch(() => null);
  } catch {}
};

const hardenChildWindow = (child) => {
  child.webContents.setWindowOpenHandler(({ url: target }) => {
    openExternalSafely(target);
    return { action: "deny" };
  });
  const keepOnWeb = (event, target) => {
    if (!isWebUrl(target)) event.preventDefault();
  };
  child.webContents.on("will-navigate", keepOnWeb);
  child.webContents.on("will-redirect", keepOnWeb);
};

const isInternal = (url) => {
  if (url === "about:blank") return true;
  try {
    return new URL(url).origin === activeOrigin;
  } catch {
    return false;
  }
};

const retryTarget = (failedUrl) => (isInternal(failedUrl) ? failedUrl : home);

const cancelReconnect = () => {
  clearTimeout(reconnectTimer);
  reconnectTimer = null;
  reconnectProbe?.abort();
  reconnectProbe = null;
  probeLoading = false;
};

const loadRemotePage = async (url) => {
  clearTimeout(loadTimer);
  const timer = setTimeout(() => {
    if (!window || window.isDestroyed()) return;
    window.webContents.stop();
    promptRemoteFailure(null, LOAD_TIMED_OUT, "", url, true);
  }, LOAD_LIMIT_MS);
  loadTimer = timer;
  await window.loadURL(url).catch(() => null);
  clearTimeout(timer);
};

const loadWhenHealthy = async (target, signal) => {
  if (!(await waitForHealth(home, signal))) return;
  if (!window || window.isDestroyed() || window.webContents.isLoadingMainFrame()) return;
  probeLoading = true;
  await loadRemotePage(target);
  probeLoading = false;
};

const scheduleReconnect = (failedUrl) => {
  const delay = reconnectDelay(reconnectAttempt);
  if (delay === null) return false;
  reconnectAttempt += 1;
  cancelReconnect();
  reconnectProbe = new AbortController();
  reconnectTimer = setTimeout(() => {
    cancelReconnect();
    if (window && !window.isDestroyed()) loadRemotePage(retryTarget(failedUrl));
  }, delay);
  loadWhenHealthy(retryTarget(failedUrl), reconnectProbe.signal);
  return true;
};

const promptRemoteFailure = async (_event, code, _description, failedUrl, isMainFrame) => {
  if (!isMainFrame || code === -3 || failurePromptOpen || !window) return;
  if (probeLoading && reconnectTimer) return;
  if (scheduleReconnect(failedUrl)) {
    log(`servidor remoto não respondeu (${code}); nova tentativa ${reconnectAttempt}`);
    return;
  }
  failurePromptOpen = true;
  dropHandoff();
  window.show();
  const { response } = await dialog.showMessageBox(window, {
    type: "warning",
    buttons: [text().unreachable.retry, text().unreachable.switch, text().unreachable.quit],
    defaultId: 0,
    cancelId: 2,
    noLink: true,
    message: text().unreachable.message,
    detail: text().unreachable.detail(activeServer().name, home),
  });
  failurePromptOpen = false;
  if (response === 0) return window ? loadRemotePage(retryTarget(failedUrl)) : undefined;
  if (response === 1) return openServerChooser("switch");
  app.quit();
};

const createWindow = async (url) => {
  window = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 600,
    title: "runelay",
    ...(process.platform === "darwin" && { titleBarStyle: "hiddenInset", trafficLightPosition: { x: 14, y: 14 } }),
    backgroundColor: "#0c0d0f",
    show: false,
    icon: windowIcon(),
    webPreferences: securePreferences(appFile("preload.cjs")),
  });
  window.webContents.setWindowOpenHandler(({ url: target }) => {
    if (isOAuthHandoff(target, activeOrigin)) {
      openExternalSafely(target);
      return { action: "deny" };
    }
    if (isInternal(target)) return { action: "allow", overrideBrowserWindowOptions: { width: 560, height: 720 } };
    openExternalSafely(target);
    return { action: "deny" };
  });
  window.webContents.on("did-create-window", hardenChildWindow);
  const keepInside = (event, target) => {
    if (isInternal(target)) return;
    event.preventDefault();
    openExternalSafely(target);
  };
  window.webContents.on("will-navigate", keepInside);
  window.webContents.on("will-redirect", keepInside);
  let revealed = false;
  let revealTimer = null;
  const reveal = () => {
    if (revealed) return;
    revealed = true;
    window?.show();
    focusApp();
  };
  window.once("ready-to-show", () => {
    if (handoff) return handoff.ready.resolve();
    reveal();
  });
  window.on("show", applyDock);
  window.on("hide", applyDock);
  window.on("closed", () => {
    window = null;
    clearTimeout(revealTimer);
    clearTimeout(loadTimer);
    cancelReconnect();
    applyDock();
    const others = BrowserWindow.getAllWindows().filter((entry) => entry !== panel && !entry.isDestroyed() && entry.isVisible());
    if (panel && others.length === 0) notifyBackground();
  });
  if (activeServer().kind !== "remote") return window.loadURL(url);
  window.webContents.on("did-fail-load", promptRemoteFailure);
  window.webContents.on("did-navigate", (_event, _url, httpResponseCode) => {
    clearTimeout(loadTimer);
    if (httpResponseCode <= 0 || (probeLoading && httpResponseCode >= 500)) return;
    reconnectAttempt = 0;
    cancelReconnect();
  });
  revealTimer = setTimeout(() => {
    if (!handoff) reveal();
  }, REVEAL_AFTER_MS);
  await loadRemotePage(url);
};

const dropHandoff = () => {
  if (!handoff) return;
  handoff.ready.resolve();
  handoff = null;
  chooser?.destroy();
};

const completeHandoff = async () => {
  if (!handoff) return;
  const current = handoff;
  await current.ready.promise;
  await Promise.race([current.done.promise, wait(HANDOFF_TIMEOUT_MS)]);
  if (handoff !== current) return;
  handoff = null;
  if (window && !window.isDestroyed()) {
    window.setOpacity(0);
    window.show();
    focusApp();
  }
  await Promise.all([fade(chooser, 1, 0), fade(window, 0, 1)]);
  window?.setOpacity(1);
  chooser?.destroy();
};

const showWindow = async () => {
  if (window && !window.isDestroyed()) {
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
    focusApp();
    return;
  }
  if (!home) return;
  const entry = pendingEntry ?? home;
  pendingEntry = null;
  await createWindow(entry);
};

// macOS draws a template image in the menu bar's own colour, so the mark is
// as big as the other icons there and follows light and dark bars.
const trayIcon = () =>
  process.platform === "darwin"
    ? nativeImage.createFromPath(appFile("build", "trayTemplate.png"))
    : nativeImage.createFromPath(appFile("build", "icon.png")).resize({
        width: TRAY_ICON_SIZE[process.platform] ?? 22,
        height: TRAY_ICON_SIZE[process.platform] ?? 22,
      });

const formatTime = (date) => text().time(date);

const skillSyncState = () => {
  if (!config?.syncSkills) return "off";
  if (skillStatus?.missingKey) return "missing_key";
  if (skillStatus?.ok) return "synced";
  if (skillStatus) return "failed";
  return skillSync?.watching() ? "watching" : "no_folders";
};

const skillSyncSnapshot = () => ({
  enabled: Boolean(config?.syncSkills),
  state: skillSyncState(),
  label: skillStatusLabel(),
  at: skillStatus?.at instanceof Date ? skillStatus.at.toISOString() : null,
  count: skillStatus?.ok ? skillStatus.count : null,
  message: skillStatus && !skillStatus.ok && !skillStatus.missingKey ? (skillStatus.message ?? null) : null,
});

const skillMenuItems = () => [
  {
    label: text().menu.syncSkills,
    type: "checkbox",
    checked: Boolean(config?.syncSkills),
    click: (item) => setSkillSync(item.checked),
  },
  { label: skillStatusLabel(), enabled: false },
];

const skillStatusLabel = () => {
  const copy = text().skills;
  if (!config?.syncSkills) return copy.off;
  if (skillStatus?.missingKey) return copy.missingKey;
  if (skillStatus?.ok) return copy.synced(formatTime(skillStatus.at));
  if (skillStatus) return copy.failed(formatTime(skillStatus.at));
  return skillSync?.watching() ? copy.watching : copy.noFolders;
};

const prefersHiddenDock = () => process.platform === "darwin" && Boolean(tray) && readPrefs().hideDock === true;

const windowShown = () => Boolean(window) && !window.isDestroyed() && window.isVisible();

const dockHidden = () => prefersHiddenDock() && !windowShown();

const applyDock = () => {
  if (process.platform !== "darwin" || !app.dock) return;
  if (dockHidden()) return app.dock.hide();
  app.dock.show().catch(() => {});
};

const focusApp = () => {
  if (prefersHiddenDock()) app.focus({ steal: true });
};

const keepOutOfDock = () => {
  if (!dockHidden() || !app.dock.isVisible()) return;
  app.dock.hide();
  focusApp();
};

const setDockVisible = (visible) => {
  writePrefs({ hideDock: !visible });
  applyDock();
  refreshTrayMenu();
};

const dockMenuItems = () =>
  process.platform === "darwin"
    ? [
        {
          label: text().menu.showInDock,
          type: "checkbox",
          checked: !prefersHiddenDock(),
          click: (item) => setDockVisible(item.checked),
        },
        { type: "separator" },
      ]
    : [];

const trayMenu = () =>
  Menu.buildFromTemplate([
    { label: text().menu.openApp, click: () => showWindow() },
    { label: text().menu.checkUpdates, click: () => checkForUpdates(true) },
    ...restartItems(),
    { type: "separator" },
    ...skillMenuItems(),
    { type: "separator" },
    ...dockMenuItems(),
    { label: text().menu.quit, click: () => app.quit() },
  ]);

const refreshTrayMenu = () => {
  if (tray) {
    if (process.platform !== "darwin") tray.setContextMenu(trayMenu());
    return;
  }
  if (process.platform === "darwin" && config) Menu.setApplicationMenu(buildMenu());
};

const mcpEndpoint = () => `${activeOrigin}/v1/mcp`;

const panelBounds = () => {
  const anchor = tray.getBounds();
  const center = { x: Math.round(anchor.x + anchor.width / 2), y: Math.round(anchor.y + anchor.height / 2) };
  const { bounds, workArea } = screen.getDisplayNearestPoint(center);
  const below = center.y < bounds.y + bounds.height / 2;
  const minX = workArea.x + PANEL_GAP;
  const maxX = workArea.x + workArea.width - PANEL_WIDTH - PANEL_GAP;
  const x = Math.min(Math.max(center.x - Math.round(PANEL_WIDTH / 2), minX), maxX);
  const height = Math.min(panelHeight, workArea.height - PANEL_GAP * 2);
  const y = below
    ? Math.max(anchor.y + anchor.height + PANEL_GAP, workArea.y)
    : Math.min(anchor.y - height - PANEL_GAP, workArea.y + workArea.height - height - PANEL_GAP);
  panelPlacement = below ? "below" : "above";
  return { x, y, width: PANEL_WIDTH, height };
};

const placePanel = () => {
  if (!panel || panel.isDestroyed() || !tray) return;
  const bounds = panelBounds();
  panel.setBounds(bounds);
  if (panel.getBounds().height !== bounds.height) {
    panel.setResizable(true);
    panel.setBounds(bounds);
    panel.setResizable(false);
  }
  if (process.platform === "darwin") panel.invalidateShadow();
};

const hidePanel = () => {
  if (!panel || panel.isDestroyed() || !panel.isVisible()) return;
  panelHiddenAt = Date.now();
  panel.hide();
};

const createPanel = () => {
  panel = new BrowserWindow({
    width: PANEL_WIDTH,
    height: panelHeight,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    hasShadow: process.platform === "darwin",
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    title: "runelay",
    webPreferences: { ...securePreferences(appFile("tray", "preload.cjs")), backgroundThrottling: false },
  });
  if (process.platform === "darwin") panel.setVisibleOnAllWorkspaces(true, { skipTransformProcessType: true });
  panel.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  panel.webContents.on("will-navigate", (event) => event.preventDefault());
  panel.on("blur", hidePanel);
  panel.on("hide", () => panel?.webContents.send("tray:hidden"));
  panel.on("closed", () => {
    panel = null;
  });
  panel.loadFile(appFile("tray", "index.html"));
  return panel;
};

const revealPanel = () => {
  if (!panel || panel.isDestroyed()) return;
  placePanel();
  panel.webContents.send("tray:shown", {
    placement: panelPlacement,
    server: { name: activeServer().name, endpoint: mcpEndpoint() },
    locale: knownLocale(),
  });
  panel.show();
  panel.focus();
  if (process.platform === "darwin") setTimeout(() => panel?.invalidateShadow(), PANEL_SHADOW_MS);
};

const showPanel = () => {
  const anchor = tray.getBounds();
  if (!anchor.width && !anchor.height) return showWindow();
  if (panel && !panel.isDestroyed()) return revealPanel();
  createPanel().once("ready-to-show", revealPanel);
};

const togglePanel = () => {
  if (panel && !panel.isDestroyed() && panel.isVisible()) return hidePanel();
  if (Date.now() - panelHiddenAt < PANEL_REOPEN_MS) return;
  showPanel();
};

const panelRequest = async (path, { method = "GET", body, signal } = {}) => {
  try {
    const response = await session.defaultSession.fetch(`${activeOrigin}${path}`, {
      method,
      credentials: "include",
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(PANEL_FETCH_MS)]) : AbortSignal.timeout(PANEL_FETCH_MS),
    });
    const payload = await response.json().catch(() => null);
    return { status: response.status, data: payload?.data ?? null };
  } catch {
    return { status: 0, data: null };
  }
};

const systemLocale = () => {
  const language = (app.getPreferredSystemLanguages()[0] ?? app.getLocale()).toLowerCase();
  return language.startsWith("pt") ? "pt-BR" : language.startsWith("zh") ? "zh-CN" : "en";
};

const knownLocale = () => readPrefs().panelLocale ?? systemLocale();

const text = () => nativeText(knownLocale());

const storedLocale = async () => {
  if (!window || window.isDestroyed() || !isInternal(window.webContents.getURL())) return null;
  try {
    const value = await Promise.race([
      window.webContents.executeJavaScript('localStorage.getItem("runelay-locale")'),
      wait(PANEL_LOCALE_MS).then(() => null),
    ]);
    return PANEL_LOCALES.includes(value) ? value : null;
  } catch {
    return null;
  }
};

const panelLocale = async () => {
  const stored = await storedLocale();
  if (stored && stored !== readPrefs().panelLocale) writePrefs({ panelLocale: stored });
  return stored ?? knownLocale();
};

const plainText = (value) =>
  String(value ?? "")
    .replace(/\*\*/g, "")
    .replace(/[`#>]/g, "")
    .replace(/\s+/g, " ")
    .trim();

const cancelPanelSearch = () => {
  panelSearch?.abort();
  panelSearch = null;
};

const searchPanel = async (query) => {
  cancelPanelSearch();
  const controller = new AbortController();
  panelSearch = controller;
  const { status, data } = await panelRequest(
    `/v1/context/search?${new URLSearchParams({ query, limit: String(PANEL_SEARCH_LIMIT) })}`,
    { signal: controller.signal },
  );
  if (panelSearch === controller) panelSearch = null;
  if (controller.signal.aborted) return { error: "aborted", results: [] };
  if (!Array.isArray(data)) return { error: status === 401 ? "unauthorized" : "failed", results: [] };
  return {
    error: null,
    results: data
      .filter(({ kind, slug }) => Object.hasOwn(PANEL_ITEMS, kind) && typeof slug === "string")
      .map(({ kind, slug, name, description, snippet }) => {
        const title = plainText(name) || slug;
        const same = (value) => [title, slug].some((other) => other.trim().toLowerCase() === value.trim().toLowerCase());
        const text = [plainText(snippet), plainText(description)].find((value) => value && !same(value)) ?? "";
        return { kind, slug, name: title, text };
      }),
  };
};

const noteSlug = (text) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean)
    .slice(0, NOTE_SLUG_WORDS)
    .join("-")
    .slice(0, NOTE_SLUG_LENGTH)
    .replace(/-+$/, "") || "nota";

const noteName = (text) => {
  const line = text.trim().split("\n")[0].trim();
  return line.length > NOTE_NAME_LENGTH ? `${line.slice(0, NOTE_NAME_LENGTH).trimEnd()}…` : line;
};

const captureNote = async (text) => {
  const base = noteSlug(text);
  const slugs = [base, ...Array.from({ length: NOTE_ATTEMPTS - 1 }, () => `${base}-${100 + Math.floor(Math.random() * 900)}`)];
  for (const slug of slugs) {
    const { status } = await panelRequest("/v1/memories", {
      method: "POST",
      body: { slug, name: noteName(text), description: "", type: "project", body: text },
    });
    if (status === 409) continue;
    if (status === 200 || status === 201) return { error: null, slug };
    return { error: status === 401 ? "unauthorized" : status === 0 ? "offline" : "failed", slug: null };
  }
  return { error: "failed", slug: null };
};

const countOf = (value) => (Number.isFinite(value) ? value : null);

const iconOf = (icon) => {
  if (typeof icon !== "string" || !icon) return null;
  if (icon.endsWith(".png")) return { url: new URL(icon, activeOrigin).href, tint: false, bleed: true };
  if (icon.startsWith("/")) return { url: new URL(icon, activeOrigin).href, tint: true, bleed: false };
  return { url: `${SIMPLE_ICONS_URL}/${encodeURIComponent(icon)}/e4e4e7`, tint: false, bleed: false };
};

const panelSnapshot = async () => {
  const { name } = activeServer();
  const [health, memories, skills, sources, activity, calls, catalog] = await Promise.all([
    panelRequest("/health"),
    panelRequest("/v1/memories?limit=1"),
    panelRequest("/v1/skills?limit=1"),
    panelRequest("/v1/sources"),
    panelRequest("/v1/activity/summary?days=7"),
    panelRequest(`/v1/activity/calls?limit=${PANEL_RECENT_CALLS}`),
    panelRequest("/v1/catalog"),
  ]);
  const accounts = Array.isArray(sources.data)
    ? sources.data.map(({ name: source, icon, status }) => ({ name: source, icon: iconOf(icon), needsAuth: status === "needs_auth" }))
    : null;
  const iconFor = (source) => accounts?.find((account) => account.name === source)?.icon ?? null;
  const week = Array.isArray(activity.data?.daily)
    ? activity.data.daily.map(({ day, calls: count, errors }) => ({ day, calls: count, errors }))
    : null;
  const connectors = Array.isArray(catalog.data?.sections)
    ? catalog.data.sections.flatMap(({ items }) => (Array.isArray(items) ? items : [])).filter(({ installed }) => !installed)
    : null;
  return {
    server: { name, endpoint: mcpEndpoint(), online: health.status === 200 },
    signedIn: ![memories, skills, sources, activity, calls, catalog].some(({ status }) => status === 401),
    memories: countOf(memories.data?.total),
    skills: countOf(skills.data?.total),
    accounts,
    week,
    recent: Array.isArray(calls.data?.items)
      ? calls.data.items.map(({ id, source, tool, ok, createdAt }) => ({
          id,
          source,
          tool,
          ok,
          at: createdAt,
          runelay: RESERVED_SOURCES.has(source),
          icon: iconFor(source),
        }))
      : null,
    catalog: connectors
      ? {
          available: connectors.length,
          icons: connectors
            .map(({ name: connector, icon }) => ({ name: connector, icon: iconOf(icon) }))
            .filter(({ icon }) => icon)
            .slice(0, PANEL_CATALOG_ICONS),
        }
      : null,
    skillSync: { state: skillSyncState() },
    locale: await panelLocale(),
  };
};

const openPage = async (path) => {
  const page = new URL(path, activeOrigin).href;
  if (!window || window.isDestroyed()) {
    pendingEntry ??= page;
    return showWindow();
  }
  await showWindow();
  const current = window.webContents.getURL();
  if (current && new URL(current).pathname !== path) await window.loadURL(page).catch(() => null);
};

const panelGuard = (handler) => (event, ...args) => {
  if (!isFromWindow(event, panel)) throw new Error("forbidden");
  return handler(...args);
};

const registerPanelBridge = () => {
  ipcMain.handle(
    "tray:snapshot",
    panelGuard(() => panelSnapshot()),
  );
  ipcMain.handle(
    "tray:open",
    panelGuard(async (target, slug) => {
      const item = Object.hasOwn(PANEL_ITEMS, target) ? PANEL_ITEMS[target] : null;
      const validItem = item && typeof slug === "string" && slug.length <= MAX_SLUG_LENGTH && item.pattern.test(slug);
      if (!validItem && (slug !== undefined || !Object.hasOwn(PANEL_PAGES, target))) return { error: ERRORS.invalidRequest };
      hidePanel();
      if (validItem) await openPage(`${item.path}${slug}`);
      else if (target === "home") await showWindow();
      else await openPage(PANEL_PAGES[target]);
      return { error: null };
    }),
  );
  ipcMain.handle(
    "tray:search",
    panelGuard((query) => {
      if (typeof query !== "string" || query.trim().length < 2 || query.length > MAX_QUERY_LENGTH) {
        return { error: "invalid", results: [] };
      }
      return searchPanel(query.trim());
    }),
  );
  ipcMain.handle(
    "tray:cancel-search",
    panelGuard(() => cancelPanelSearch()),
  );
  ipcMain.handle(
    "tray:capture",
    panelGuard((text) => {
      if (typeof text !== "string" || !text.trim() || text.length > MAX_NOTE_LENGTH) return { error: "invalid", slug: null };
      return captureNote(text.trim());
    }),
  );
  ipcMain.handle(
    "tray:copy-endpoint",
    panelGuard(() => {
      clipboard.writeText(mcpEndpoint());
      return { error: null };
    }),
  );
  ipcMain.handle(
    "tray:quit",
    panelGuard(() => app.quit()),
  );
  ipcMain.handle(
    "tray:hide",
    panelGuard(() => hidePanel()),
  );
  ipcMain.handle(
    "tray:resize",
    panelGuard((height) => {
      if (!Number.isFinite(height)) return;
      const next = Math.min(Math.max(Math.ceil(height), PANEL_MIN_HEIGHT), PANEL_MAX_HEIGHT);
      if (next === panelHeight && panel.getBounds().height === panelBounds().height) return;
      panelHeight = next;
      placePanel();
    }),
  );
};

const popTrayMenu = () => tray.popUpContextMenu(trayMenu());

const createTray = () => {
  if (tray) return;
  tray = new Tray(trayIcon());
  tray.setToolTip("runelay");
  if (process.platform === "darwin") tray.on("right-click", popTrayMenu);
  else tray.setContextMenu(trayMenu());
  tray.on("click", (event) => (process.platform === "darwin" && event.ctrlKey ? popTrayMenu() : togglePanel()));
  Menu.setApplicationMenu(buildMenu());
  applyDock();
};

const startSkillSync = () => {
  skillSync?.stop();
  skillSync = null;
  if (!config?.syncSkills) return refreshTrayMenu();
  const connection = skillConnection();
  if (!connection) {
    if (!skillStatus?.missingKey) log(`skills: sem chave de API para ${activeServer().name}; sincronização parada até Conectar meus agentes.`);
    skillStatus = { missingKey: true };
    return refreshTrayMenu();
  }
  if (skillStatus?.missingKey) skillStatus = null;
  skillSync = createSkillSync({
    directories: skillDirectories(userHome(), process.env.RUNELAY_SKILLS_DIR),
    connection,
    log,
    onStatus: (status) => {
      skillStatus = status;
      refreshTrayMenu();
    },
  });
  skillSync.start();
  refreshTrayMenu();
};

const setSkillSync = (enabled) => {
  saveConfig({ ...config, syncSkills: enabled });
  startSkillSync();
};

const notifyBackground = () => {
  if (readPrefs().backgroundNoticeShown || !Notification.isSupported()) return;
  writePrefs({ backgroundNoticeShown: true });
  const copy = text();
  const place = copy.trayPlace[TRAY_PLACE];
  const body = isLocalActive() ? copy.background.local(place) : copy.background.remote(place);
  new Notification({ title: "runelay", body }).show();
};

const messageBox = (options) =>
  window && !window.isDestroyed() ? dialog.showMessageBox(window, options) : dialog.showMessageBox(options);

const RELEASES_PAGE = "https://github.com/runelay/runelay/releases/latest";

const openReleasePage = async (update, reason) => {
  const copy = text();
  const { response } = await messageBox({
    type: "warning",
    message: copy.releasePage.message,
    detail: copy.releasePage.detail(copy.updateErrors[reason] ?? reason, update.version),
    buttons: [copy.releasePage.open, copy.releasePage.notNow],
    defaultId: 0,
    cancelId: 1,
  });
  if (response === 0) openExternalSafely(update.pageUrl ?? RELEASES_PAGE);
};

const verifyInstaller = async (file, hash) => {
  if ((await sha256File(file)) === hash) return;
  rmSync(file, { force: true });
  throw new Error(text().updateErrors.mismatch);
};

const downloadInstaller = async ({ fileName, url }) => {
  const target = join(app.getPath("downloads"), fileName);
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(text().downloadFailed(response.status));
  const total = Number(response.headers.get("content-length")) || 0;
  let received = 0;
  rmSync(target, { force: true });
  const progress = async function* (source) {
    for await (const chunk of source) {
      received += chunk.length;
      if (total && window && !window.isDestroyed()) window.setProgressBar(received / total);
      yield chunk;
    }
  };
  try {
    await pipeline(Readable.fromWeb(response.body), progress, createWriteStream(target));
  } catch (error) {
    rmSync(target, { force: true });
    throw error;
  } finally {
    if (window && !window.isDestroyed()) window.setProgressBar(-1);
  }
  return target;
};

const installInPlace = async (file, version) => {
  try {
    await installMacUpdate({ dmg: file, bundle: macBundlePath(), version, trash: (path) => shell.trashItem(path) });
  } catch (error) {
    log(`atualização no lugar falhou: ${error instanceof Error ? error.message : String(error)}`);
    return false;
  }
  rmSync(file, { force: true });
  app.relaunch();
  app.quit();
  return true;
};

const openInstaller = async (file, version) => {
  if (process.platform === "darwin" && app.isPackaged && (await installInPlace(file, version))) return;
  if (process.platform === "linux") {
    chmodSync(file, 0o755);
    shell.showItemInFolder(file);
    await messageBox({
      type: "info",
      message: text().downloaded.message,
      detail: text().downloaded.detail(file),
    });
    return;
  }
  const failure = await shell.openPath(file);
  if (failure) throw new Error(failure);
  if (process.platform === "win32") return app.quit();
  const { response } = await messageBox({
    type: "info",
    message: text().installerOpened.message,
    detail: text().installerOpened.detail,
    buttons: [text().installerOpened.close, text().installerOpened.later],
    defaultId: 0,
    cancelId: 1,
  });
  if (response === 0) app.quit();
};

const checkForUpdate = async (manual = false, note = "") => {
  if (updateBusy || (!manual && !app.isPackaged)) return;
  updateBusy = true;
  let downloading = false;
  try {
    const update = await findUpdate({ current: app.getVersion(), platform: process.platform, arch: process.arch });
    if (!update) {
      if (manual) await messageBox({ type: "info", message: text().latest(app.getVersion()) });
      return;
    }
    if (!manual && readPrefs().skippedUpdate === update.version) return;
    const { response } = await messageBox({
      type: "info",
      message: text().available.message(update.version),
      detail: `${note ? `${note} ` : ""}${(process.platform === "darwin" ? text().available.detailMac : text().available.detail)(app.getVersion())}`,
      buttons: [text().available.download, text().available.notNow, text().available.skip],
      defaultId: 0,
      cancelId: 1,
    });
    if (response === 2) writePrefs({ skippedUpdate: update.version });
    if (response !== 0) return;
    const expected = await fetchExpectedHash(update).catch((error) => ({
      error: error instanceof Error ? error.message : String(error),
    }));
    if (expected.error) return openReleasePage(update, expected.error);
    downloading = true;
    installerVersion = update.version;
    if ((!window || window.isDestroyed()) && Notification.isSupported()) {
      new Notification({ title: text().downloading.title(update.version), body: text().downloading.body }).show();
    }
    const file = await downloadInstaller(update);
    await verifyInstaller(file, expected.hash);
    await openInstaller(file, update.version);
  } catch (error) {
    if (manual || downloading) dialog.showErrorBox(text().updateFailed, error instanceof Error ? error.message : String(error));
  } finally {
    updateBusy = false;
    installerVersion = null;
  }
};

const restartItems = () => {
  const version = autoUpdate?.readyVersion();
  if (!version) return [];
  return [{ label: updateText(knownLocale()).restart(version), click: () => installUpdate() }];
};

const refreshUpdateMenus = () => {
  if (config) Menu.setApplicationMenu(buildMenu());
  refreshTrayMenu();
};

const installUpdate = async () => {
  if (!(await autoUpdate?.install())) refreshUpdateMenus();
};

const announceUpdate = async (version, manual) => {
  const text = updateText(knownLocale());
  refreshUpdateMenus();
  if (manual) {
    const { response } = await messageBox({
      type: "info",
      message: text.readyTitle(version),
      detail: text.readyBody,
      buttons: [text.restartNow, text.later],
      defaultId: 0,
      cancelId: 1,
    });
    if (response === 0) await installUpdate();
    return;
  }
  if (!Notification.isSupported()) return;
  const notice = new Notification({ title: text.readyTitle(version), body: text.readyBody });
  notice.on("click", () => installUpdate());
  notice.show();
};

const announceDownload = (version) => {
  const text = updateText(knownLocale());
  return messageBox({ type: "info", message: text.downloading(version), detail: text.downloadingDetail });
};

const announceLatest = () =>
  messageBox({ type: "info", message: updateText(knownLocale()).latest(app.getVersion()) });

const fallBackFromAutoUpdate = async ({ version, reason, release }) => {
  refreshUpdateMenus();
  const text = updateText(knownLocale());
  const why = text.reasons[reason] ?? reason;
  if (process.platform === "darwin") return checkForUpdate(true, why);
  const { response } = await messageBox({
    type: "warning",
    message: text.fallbackTitle,
    detail: `${why} ${text.fallbackDetail(version)}`,
    buttons: [text.openReleases, text.notNow],
    defaultId: 0,
    cancelId: 1,
  });
  if (response === 0) openExternalSafely(release?.pageUrl ?? RELEASES_PAGE);
};

const macBundlePath = () => join(dirname(app.getPath("exe")), "..", "..");

const startAutoUpdate = async () => {
  const developerId = process.platform === "darwin" && app.isPackaged ? await hasDeveloperId(macBundlePath()) : false;
  if (!canUpdateInPlace({ packaged: app.isPackaged, publicKey: UPDATE_PUBLIC_KEY, platform: process.platform, developerId })) {
    return null;
  }
  autoUpdate = createAutoUpdate({
    updater: electronUpdater.autoUpdater,
    platform: process.platform,
    arch: process.arch,
    onDownloading: announceDownload,
    onReady: announceUpdate,
    onLatest: announceLatest,
    onFallback: fallBackFromAutoUpdate,
    onCheckFailed: (manual) => checkForUpdate(manual),
  });
  return autoUpdate;
};

const checkForUpdates = async (manual = false) => {
  autoUpdatePromise ??= startAutoUpdate().catch(() => null);
  const updater = await autoUpdatePromise;
  if (updater && (await updater.check(manual))) return;
  return checkForUpdate(manual);
};

const updateStatus = () => {
  if (installerVersion) return { state: "downloading", version: installerVersion };
  return autoUpdate?.status() ?? { state: "idle", version: null };
};

const updateFromPanel = () => {
  if (autoUpdate?.readyVersion()) installUpdate();
  else checkForUpdates(true);
  return { error: null };
};

const scheduleUpdateChecks = () => {
  setTimeout(() => checkForUpdates(), UPDATE_FIRST_CHECK_MS);
  setInterval(() => checkForUpdates(), UPDATE_CHECK_INTERVAL_MS);
};

const fail = (message) => {
  dialog.showErrorBox(text().startFailed, message);
  app.quit();
};

const openRemote = async (hidden) => {
  home = activeServer().url;
  activeOrigin = new URL(home).origin;
  createTray();
  startSkillSync();
  if (hidden && tray) return;
  await createWindow(home);
  await completeHandoff();
};

const openLocal = async (hidden) => {
  const port = await pickLocalPort();
  if (!port) {
    return fail(text().portsBusy(PREFERRED_PORT, PREFERRED_PORT + PORT_ATTEMPTS - 1));
  }
  if (port !== PREFERRED_PORT) log(`porta ${PREFERRED_PORT} ocupada; servidor local em ${port}`);
  localPort = port;
  localOrigin = originFor(port);
  let secrets;
  try {
    secrets = await loadSecrets();
  } catch {
    return fail(text().keychainFailed);
  }
  if (!secrets) return app.quit();
  startServer(secrets);
  if (!(await waitForServer())) {
    return fail(text().serverDown(join(app.getPath("userData"), "server.log")));
  }
  writePrefs({ localPort });
  publishLocalUrl();
  home = localOrigin;
  activeOrigin = localOrigin;
  createTray();
  startSkillSync();
  const entry = await firstScreen(secrets);
  if (hidden) {
    pendingEntry = entry;
    return;
  }
  await createWindow(entry);
  await completeHandoff();
};

const protocolUrlIn = (argv) => argv.find((arg) => arg.startsWith(`${PROTOCOL}://`)) ?? null;

const confirmConnect = (url) =>
  confirmAction({
    message: text().connect.message(hostOf(url)),
    detail: text().connect.detail(url),
    confirmLabel: text().connect.confirm,
  });

const showConnectError = (error) => {
  const copy = text();
  const key = Object.keys(ERRORS).find((name) => ERRORS[name] === error);
  return messageBox({ type: "error", message: copy.connectFailed, detail: copy.connectErrors[key] ?? error });
};

const remoteFromLink = async (url) => {
  const result = await resolveRemoteUrl(url);
  if (result.error) {
    await showConnectError(result.error);
    return null;
  }
  if (!(await confirmConnect(result.url))) return null;
  return { id: randomUUID(), name: defaultName(result.url), kind: "remote", url: result.url };
};

const configFromLink = async () => {
  const url = pendingConnect;
  pendingConnect = null;
  const remote = url ? await remoteFromLink(url) : null;
  if (!remote) return null;
  const next = buildConfig([remote], remote.id);
  writeConfig(next);
  return next;
};

const connectServer = async (url) => {
  if (!launched || !config) {
    pendingConnect = url;
    return;
  }
  const existing = findByUrl(url);
  if (existing?.id === config.active) return showWindow();
  if (existing) {
    if (await confirmConnect(existing.url)) await activateServer(existing.id);
    return;
  }
  const remote = await remoteFromLink(url);
  if (!remote) return;
  saveConfig({ ...config, servers: [...config.servers, remote] });
  await activateServer(remote.id);
};

const handleProtocolUrl = (url) => {
  const server = readConnectLink(url, PROTOCOL);
  if (server) return connectServer(server);
  if (launched && isOpenLink(url, PROTOCOL)) return showWindow();
};

if (!app.requestSingleInstanceLock()) app.quit();

if (app.isPackaged) app.setAsDefaultProtocolClient(PROTOCOL);
else app.setAsDefaultProtocolClient(PROTOCOL, process.execPath, [app.getAppPath()]);

pendingConnect = readConnectLink(protocolUrlIn(process.argv), PROTOCOL);

app.on("open-url", (event, url) => {
  event.preventDefault();
  handleProtocolUrl(url);
});

app.on("second-instance", (_event, argv) => {
  const connect = readConnectLink(protocolUrlIn(argv), PROTOCOL);
  if (connect) return connectServer(connect);
  if (!window && !chooser && runsInBackground()) return showWindow();
  const target = window ?? (chooser?.isVisible() ? chooser : null);
  if (target?.isMinimized()) target.restore();
  target?.focus();
});

const denyPermissions = (target) => {
  target.setPermissionRequestHandler((_webContents, permission, callback) => callback(ALLOWED_PERMISSIONS.has(permission)));
  target.setPermissionCheckHandler((_webContents, permission) => ALLOWED_PERMISSIONS.has(permission));
  target.setDevicePermissionHandler(() => false);
};

app.on("web-contents-created", (_event, contents) => {
  contents.on("will-attach-webview", (event) => event.preventDefault());
});

app.whenReady().then(async () => {
  denyPermissions(session.defaultSession);
  if (!app.isPackaged && process.platform === "darwin") {
    app.dock?.setIcon(devIcon());
    app.setLoginItemSettings({ openAtLogin: false });
  }
  Menu.setApplicationMenu(buildMenu());
  registerBridge();
  registerPanelBridge();
  registerChooserBridge();
  const stored = readConfig();
  config = stored ?? (await configFromLink()) ?? (await chooseServer());
  Menu.setApplicationMenu(buildMenu());
  scheduleUpdateChecks();
  if (app.isPackaged) refreshAutostart();
  const hidden = Boolean(stored) && openedHidden();
  await (activeServer().kind === "remote" ? openRemote(hidden) : openLocal(hidden));
  launched = true;
  const link = pendingConnect;
  pendingConnect = null;
  if (link) await connectServer(link);
});

app.on("did-become-active", keepOutOfDock);

app.on("activate", async () => {
  keepOutOfDock();
  if (!window && home) await showWindow();
});

app.on("window-all-closed", () => {
  if (runsInBackground()) return notifyBackground();
  if (process.platform !== "darwin") app.quit();
});

app.on("before-quit", () => {
  skillSync?.stop();
  unpublishLocalUrl();
  if (server) server.kill();
});
