import { expect, test } from "bun:test";
import { EventEmitter } from "node:events";
import { canUpdateInPlace, createAutoUpdate, hasDeveloperId, isDeveloperIdSigned, updateText } from "../auto-update.js";

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

const fakeUpdater = ({ checkResult = { isUpdateAvailable: true } } = {}) => {
  const updater = new EventEmitter();
  updater.calls = { check: 0, download: 0, install: [] };
  updater.checkForUpdates = async () => {
    updater.calls.check += 1;
    return checkResult;
  };
  updater.downloadUpdate = async () => {
    updater.calls.download += 1;
    return [];
  };
  updater.quitAndInstall = (...args) => updater.calls.install.push(args);
  return updater;
};

const setup = ({ platform = "linux", arch = "x64", verify, hash = "h", hashFile, checkResult } = {}) => {
  const updater = fakeUpdater({ checkResult });
  const events = [];
  const autoUpdate = createAutoUpdate({
    updater,
    platform,
    arch,
    verify: verify ?? (async () => ({ hash })),
    hashFile: hashFile ?? (async () => hash),
    onDownloading: (version) => events.push(["downloading", version]),
    onReady: (version, manual) => events.push(["ready", version, manual]),
    onLatest: () => events.push(["latest"]),
    onFallback: ({ version, reason, release, manual }) => events.push(["fallback", version, reason, release?.pageUrl, manual]),
    onCheckFailed: (manual) => events.push(["checkFailed", manual]),
  });
  return { updater, events, autoUpdate };
};

const download = async (updater, version = "9.0.0") => {
  updater.emit("update-available", { version });
  updater.emit("update-downloaded", { version, downloadedFile: "/cache/update" });
  await flush();
};

test("the updater never installs on quit, never takes prereleases nor downgrades", () => {
  const { updater } = setup();
  expect(updater.autoDownload).toBe(false);
  expect(updater.autoInstallOnAppQuit).toBe(false);
  expect(updater.allowPrerelease).toBe(false);
  expect(updater.allowDowngrade).toBe(false);
});

test("a verified download offers Restart to update and installs in place", async () => {
  const verified = [];
  const { updater, events, autoUpdate } = setup({
    verify: async ({ file, release }) => {
      verified.push([file, release.fileName, release.manifestUrl]);
      return { hash: "h" };
    },
  });
  await download(updater);
  expect(updater.calls.download).toBe(1);
  expect(verified).toEqual([
    [
      "/cache/update",
      "runelay-linux-x86_64.AppImage",
      "https://github.com/runelay/runelay/releases/download/v9.0.0/SHA256SUMS",
    ],
  ]);
  expect(events).toEqual([["ready", "9.0.0", false]]);
  expect(autoUpdate.readyVersion()).toBe("9.0.0");
  expect(await autoUpdate.install()).toBe(true);
  expect(updater.calls.install).toEqual([[true, true]]);
});

test("the status follows the download, the verified file and a failure", async () => {
  let result = { hash: "h" };
  const { updater, autoUpdate } = setup({ verify: async () => result });
  expect(autoUpdate.status()).toEqual({ state: "idle", version: null });
  updater.emit("update-available", { version: "9.0.0" });
  expect(autoUpdate.status()).toEqual({ state: "downloading", version: "9.0.0" });
  updater.emit("update-downloaded", { version: "9.0.0", downloadedFile: "/cache/update" });
  expect(autoUpdate.status()).toEqual({ state: "downloading", version: "9.0.0" });
  await flush();
  expect(autoUpdate.status()).toEqual({ state: "ready", version: "9.0.0" });
  result = { error: "mismatch" };
  await download(updater, "9.0.1");
  expect(autoUpdate.status()).toEqual({ state: "idle", version: null });
});

test("a download that fails the signed manifest is never installed", async () => {
  const { updater, events, autoUpdate } = setup({ verify: async () => ({ error: "mismatch" }) });
  await download(updater);
  expect(events).toEqual([
    ["fallback", "9.0.0", "mismatch", "https://github.com/runelay/runelay/releases/tag/v9.0.0", false],
  ]);
  expect(autoUpdate.readyVersion()).toBeNull();
  expect(await autoUpdate.install()).toBe(false);
  expect(updater.calls.install).toEqual([]);
});

test("without the embedded key the download is refused", async () => {
  const { updater, events } = setup({ verify: async () => ({ error: "unsigned" }) });
  await download(updater);
  expect(events[0].slice(0, 3)).toEqual(["fallback", "9.0.0", "unsigned"]);
  expect(updater.calls.install).toEqual([]);
});

test("a file changed after verification is not installed", async () => {
  let current = "h";
  const { updater, events, autoUpdate } = setup({ hashFile: async () => current });
  await download(updater);
  current = "changed";
  expect(await autoUpdate.install()).toBe(false);
  expect(updater.calls.install).toEqual([]);
  expect(events.at(-1).slice(0, 3)).toEqual(["fallback", "9.0.0", "mismatch"]);
});

test("on macOS a Squirrel error after Restart to update falls back with the Developer ID message", async () => {
  const { updater, events, autoUpdate } = setup({ platform: "darwin", arch: "arm64" });
  await download(updater);
  await autoUpdate.install();
  updater.emit("error", new Error("Code signature did not pass validation"));
  expect(events.at(-1)).toEqual([
    "fallback",
    "9.0.0",
    "mac_signature",
    "https://github.com/runelay/runelay/releases/tag/v9.0.0",
    false,
  ]);
  expect(autoUpdate.readyVersion()).toBeNull();
});

test("a failed version is not downloaded again in the background", async () => {
  const { updater, events } = setup({ verify: async () => ({ error: "bad_signature" }) });
  await download(updater);
  updater.emit("update-available", { version: "9.0.0" });
  expect(updater.calls.download).toBe(1);
  expect(events).toHaveLength(1);
});

test("a manual check reports progress, readiness and the latest version", async () => {
  const { updater, events, autoUpdate } = setup();
  const checking = autoUpdate.check(true);
  updater.emit("update-not-available", { version: "1.0.0" });
  expect(await checking).toBe(true);
  expect(events).toEqual([["latest"]]);
  const again = autoUpdate.check(true);
  updater.emit("update-available", { version: "9.0.0" });
  await again;
  expect(events.at(-1)).toEqual(["downloading", "9.0.0"]);
  await autoUpdate.check(true);
  expect(events.at(-1)).toEqual(["downloading", "9.0.0"]);
  updater.emit("update-downloaded", { version: "9.0.0", downloadedFile: "/cache/update" });
  await flush();
  await autoUpdate.check(true);
  expect(events.at(-1)).toEqual(["ready", "9.0.0", true]);
});

test("an inactive updater hands the check to the old flow", async () => {
  const { autoUpdate } = setup({ checkResult: null });
  expect(await autoUpdate.check(true)).toBe(false);
});

test("a check error before any download hands over to the old flow", async () => {
  const { updater, events, autoUpdate } = setup();
  updater.checkForUpdates = async () => {
    updater.emit("error", new Error("404 latest-linux.yml"));
    throw new Error("404 latest-linux.yml");
  };
  expect(await autoUpdate.check(true)).toBe(true);
  expect(events).toEqual([["checkFailed", true]]);
});

test("in-place updates run only packaged, with a key, and on macOS only with Developer ID", () => {
  const base = { packaged: true, publicKey: "key", platform: "linux", developerId: false };
  expect(canUpdateInPlace(base)).toBe(true);
  expect(canUpdateInPlace({ ...base, platform: "win32" })).toBe(true);
  expect(canUpdateInPlace({ ...base, packaged: false })).toBe(false);
  expect(canUpdateInPlace({ ...base, publicKey: "" })).toBe(false);
  expect(canUpdateInPlace({ ...base, platform: "darwin" })).toBe(false);
  expect(canUpdateInPlace({ ...base, platform: "darwin", developerId: true })).toBe(true);
});

test("Developer ID is read from the codesign authority chain", async () => {
  const signedOutput = "Executable=/x\nAuthority=Developer ID Application: Example (ABCDE12345)\nAuthority=Apple Root CA\n";
  expect(isDeveloperIdSigned(signedOutput)).toBe(true);
  expect(isDeveloperIdSigned("Executable=/x\nSignature=adhoc\nTeamIdentifier=not set\n")).toBe(false);
  expect(await hasDeveloperId("/Applications/runelay.app", async () => signedOutput)).toBe(true);
  expect(
    await hasDeveloperId("/Applications/runelay.app", async () => {
      throw new Error("codesign missing");
    }),
  ).toBe(false);
});

test("update texts exist in English and Brazilian Portuguese", () => {
  expect(updateText("en").restart("9.0.0")).toBe("Restart to update (v9.0.0)");
  expect(updateText("pt-BR").restart("9.0.0")).toBe("Reiniciar para atualizar (v9.0.0)");
  expect(updateText("zh-CN").restart("9.0.0")).toBe("重启以更新（v9.0.0）");
  expect(updateText("fr").restart("9.0.0")).toBe("Restart to update (v9.0.0)");
  expect(Object.keys(updateText("pt-BR").reasons)).toEqual(Object.keys(updateText("en").reasons));
  expect(Object.keys(updateText("zh-CN").reasons)).toEqual(Object.keys(updateText("en").reasons));
});
