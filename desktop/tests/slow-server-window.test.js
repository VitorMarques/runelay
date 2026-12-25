import { afterAll, expect, jest, mock, test } from "bun:test";
import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const userData = mkdtempSync(join(tmpdir(), "runelay-slow-server-"));
const home = "http://127.0.0.1:1";
const stored = { active: "slow", syncSkills: false, servers: [{ id: "slow", name: "slow", kind: "remote", url: home }] };
writeFileSync(join(userData, "config.json"), JSON.stringify(stored));

const windows = [];
const dialogs = [];

class BrowserWindow extends EventEmitter {
  static getAllWindows = () => windows;
  shows = 0;
  loads = [];
  stops = 0;
  webContents = Object.assign(new EventEmitter(), {
    setWindowOpenHandler: () => {},
    isLoadingMainFrame: () => true,
    stop: () => {
      this.stops += 1;
      this.reject?.(new Error("ERR_ABORTED"));
    },
  });
  constructor() {
    super();
    windows.push(this);
  }
  isDestroyed = () => false;
  isVisible = () => this.shows > 0;
  show = () => {
    this.shows += 1;
  };
  loadURL = (url) => {
    this.loads.push(url);
    return new Promise((_resolve, reject) => {
      this.reject = reject;
    });
  };
}

class Tray extends EventEmitter {
  setToolTip = () => {};
  setContextMenu = () => {};
}

const image = { resize: () => image };
const app = Object.assign(new EventEmitter(), {
  isPackaged: false,
  name: "runelay",
  getPath: () => userData,
  getAppPath: () => userData,
  getLocale: () => "en",
  getPreferredSystemLanguages: () => ["en"],
  getVersion: () => "0.0.0",
  getLoginItemSettings: () => ({}),
  setLoginItemSettings: () => {},
  setAsDefaultProtocolClient: () => true,
  requestSingleInstanceLock: () => true,
  whenReady: () => Promise.resolve(),
  focus: () => {},
  quit: () => {},
});

mock.module("electron-updater", () => ({ default: {} }));
mock.module("electron", () => ({
  app,
  BrowserWindow,
  Tray,
  clipboard: {},
  dialog: {
    showMessageBox: (_window, options) => {
      dialogs.push(options);
      return new Promise(() => {});
    },
  },
  ipcMain: { handle: () => {}, on: () => {}, removeHandler: () => {} },
  Menu: { buildFromTemplate: () => ({}), setApplicationMenu: () => {} },
  Notification: { isSupported: () => false },
  nativeImage: { createFromPath: () => image },
  nativeTheme: new EventEmitter(),
  safeStorage: { isEncryptionAvailable: () => false },
  screen: {},
  session: {
    defaultSession: { setPermissionRequestHandler: () => {}, setPermissionCheckHandler: () => {}, setDevicePermissionHandler: () => {} },
  },
  shell: {},
}));

afterAll(() => {
  jest.useRealTimers();
  mock.restore();
  rmSync(userData, { recursive: true, force: true });
});

const flush = async () => {
  for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
};

const advance = async (ms) => {
  jest.advanceTimersByTime(ms);
  await flush();
};

test("a server that never answers still shows the window and ends in the usual dialog", async () => {
  jest.useFakeTimers();
  await import("../main.js");
  await flush();
  const [window] = windows;
  expect(window.loads).toEqual([home]);

  await advance(999);
  expect(window.shows).toBe(0);
  await advance(1);
  expect(window.shows).toBe(1);
  window.emit("ready-to-show");
  expect(window.shows).toBe(1);

  await advance(14_000);
  expect(window.stops).toBe(1);
  for (const [index, delay] of [1_000, 2_000, 4_000, 8_000].entries()) {
    expect(window.loads).toHaveLength(index + 1);
    expect(dialogs).toHaveLength(0);
    await advance(delay);
    expect(window.loads).toHaveLength(index + 2);
    await advance(15_000);
  }
  expect(dialogs).toHaveLength(1);
  expect(dialogs[0].message).toBe("Couldn't reach the server");

  window.webContents.emit("did-navigate", {}, home, 200);
  await advance(60_000);
  expect(window.loads).toHaveLength(5);
  expect(window.stops).toBe(5);
});
