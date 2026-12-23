import { execFile } from "node:child_process";
import { releaseFor, sha256File, verifyDownload } from "./update.js";

const CODESIGN_TIMEOUT_MS = 5_000;

export const UPDATE_TEXT = {
  en: {
    restart: (version) => `Restart to update (v${version})`,
    readyTitle: (version) => `runelay ${version} is ready`,
    readyBody: "Restart runelay to finish updating.",
    restartNow: "Restart now",
    later: "Later",
    downloading: (version) => `Downloading runelay ${version}`,
    downloadingDetail: "It downloads in the background. You'll get a notice when it's ready to install.",
    latest: (version) => `You're on the latest version (${version}).`,
    fallbackTitle: "This update can't be installed automatically",
    fallbackDetail: (version) => `Download version ${version} from the official releases page.`,
    openReleases: "Open the releases page",
    notNow: "Not now",
    reasons: {
      unsigned: "This build of runelay has no key to verify updates.",
      missing_manifest: "The new version has no signed manifest.",
      bad_signature: "The signature on the new version's manifest doesn't match.",
      missing_hash: "The signed manifest doesn't list the update for this platform.",
      mismatch: "The downloaded update doesn't match the signed manifest.",
      manifest_unreachable: "Couldn't fetch the signed manifest of the new version.",
      updater_failed: "The automatic update failed.",
      mac_signature: "The automatic update failed. In-place updates on macOS need a Developer ID signed app.",
    },
  },
  "pt-BR": {
    restart: (version) => `Reiniciar para atualizar (v${version})`,
    readyTitle: (version) => `runelay ${version} está pronto`,
    readyBody: "Reinicie o runelay para terminar a atualização.",
    restartNow: "Reiniciar agora",
    later: "Depois",
    downloading: (version) => `Baixando o runelay ${version}`,
    downloadingDetail: "O download acontece em segundo plano. Você recebe um aviso quando der para instalar.",
    latest: (version) => `Você já está na versão mais recente (${version}).`,
    fallbackTitle: "Não dá para instalar esta atualização automaticamente",
    fallbackDetail: (version) => `Baixe a versão ${version} pela página oficial de releases.`,
    openReleases: "Abrir a página de releases",
    notNow: "Agora não",
    reasons: {
      unsigned: "Esta versão do runelay não tem a chave para conferir atualizações.",
      missing_manifest: "A versão nova não tem o manifesto assinado.",
      bad_signature: "A assinatura do manifesto da versão nova não confere.",
      missing_hash: "O manifesto assinado não cita a atualização desta plataforma.",
      mismatch: "A atualização baixada não confere com o manifesto assinado.",
      manifest_unreachable: "Não consegui baixar o manifesto assinado da versão nova.",
      updater_failed: "A atualização automática falhou.",
      mac_signature: "A atualização automática falhou. No macOS ela só funciona com o app assinado com Developer ID.",
    },
  },
  "zh-CN": {
    restart: (version) => `重启以更新（v${version}）`,
    readyTitle: (version) => `runelay ${version} 已就绪`,
    readyBody: "重启 runelay 以完成更新。",
    restartNow: "立即重启",
    later: "稍后",
    downloading: (version) => `正在下载 runelay ${version}`,
    downloadingDetail: "将在后台下载，可以安装时会通知你。",
    latest: (version) => `已是最新版本（${version}）。`,
    fallbackTitle: "此更新无法自动安装",
    fallbackDetail: (version) => `请前往官方发布页面下载 ${version} 版本。`,
    openReleases: "打开发布页面",
    notNow: "暂不",
    reasons: {
      unsigned: "此版本的 runelay 没有用于验证更新的密钥。",
      missing_manifest: "新版本缺少签名清单。",
      bad_signature: "新版本清单的签名不匹配。",
      missing_hash: "签名清单中没有此平台的更新。",
      mismatch: "下载的更新与签名清单不匹配。",
      manifest_unreachable: "无法获取新版本的签名清单。",
      updater_failed: "自动更新失败。",
      mac_signature: "自动更新失败。在 macOS 上原地更新需要使用 Developer ID 签名的应用。",
    },
  },
};

export const updateText = (locale) => UPDATE_TEXT[locale] ?? UPDATE_TEXT.en;

export const isDeveloperIdSigned = (codesignOutput) =>
  /^Authority=Developer ID Application: /m.test(String(codesignOutput ?? ""));

const runCodesign = (bundlePath) =>
  new Promise((resolve) => {
    execFile(
      "/usr/bin/codesign",
      ["-dv", "--verbose=2", bundlePath],
      { timeout: CODESIGN_TIMEOUT_MS, encoding: "utf8" },
      (_error, stdout, stderr) => resolve(`${stdout ?? ""}${stderr ?? ""}`),
    );
  });

export const hasDeveloperId = async (bundlePath, run = runCodesign) =>
  isDeveloperIdSigned(await run(bundlePath).catch(() => ""));

export const canUpdateInPlace = ({ packaged, publicKey, platform, developerId }) =>
  Boolean(packaged && publicKey && (platform !== "darwin" || developerId));

export const createAutoUpdate = ({
  updater,
  platform,
  arch,
  verify = verifyDownload,
  hashFile = sha256File,
  onDownloading = () => {},
  onReady = () => {},
  onLatest = () => {},
  onFallback = () => {},
  onCheckFailed = () => {},
}) => {
  let ready = null;
  let pending = null;
  let manual = false;
  const failed = new Set();

  updater.autoDownload = false;
  updater.autoInstallOnAppQuit = false;
  updater.allowPrerelease = false;
  updater.allowDowngrade = false;

  const fail = (version, reason, wasManual = false) => {
    failed.add(version);
    pending = null;
    ready = null;
    onFallback({ version, reason, release: releaseFor(version, platform, arch), manual: wasManual });
  };

  updater.on("update-available", (info) => {
    const wasManual = manual;
    manual = false;
    if (failed.has(info.version)) {
      if (wasManual) {
        onFallback({ version: info.version, reason: "updater_failed", release: releaseFor(info.version, platform, arch), manual: true });
      }
      return;
    }
    pending = info.version;
    if (wasManual) onDownloading(info.version);
    Promise.resolve(updater.downloadUpdate()).catch(() => {});
  });

  updater.on("update-not-available", () => {
    if (manual) onLatest();
    manual = false;
  });

  updater.on("update-downloaded", async (event) => {
    const release = releaseFor(event.version, platform, arch);
    if (!release) return fail(event.version, "missing_hash");
    const result = await verify({ file: event.downloadedFile, release }).catch(() => ({ error: "mismatch" }));
    if (result.error) return fail(release.version, result.error);
    pending = null;
    ready = { version: release.version, file: event.downloadedFile, hash: result.hash };
    onReady(ready.version, false);
  });

  updater.on("error", () => {
    const wasManual = manual;
    manual = false;
    const version = ready?.version ?? pending;
    if (version) return fail(version, platform === "darwin" ? "mac_signature" : "updater_failed", wasManual);
    onCheckFailed(wasManual);
  });

  const check = async (isManual = false) => {
    if (ready) {
      if (isManual) onReady(ready.version, true);
      return true;
    }
    if (pending) {
      if (isManual) onDownloading(pending);
      return true;
    }
    manual = isManual;
    let result;
    try {
      result = await updater.checkForUpdates();
    } catch {
      return true;
    }
    if (result == null) {
      manual = false;
      return false;
    }
    return true;
  };

  const install = async () => {
    if (!ready) return false;
    const { version, file, hash } = ready;
    const current = await hashFile(file).catch(() => null);
    if (current !== hash) {
      fail(version, "mismatch", true);
      return false;
    }
    updater.quitAndInstall(true, true);
    return true;
  };

  return {
    check,
    install,
    readyVersion: () => ready?.version ?? null,
    status: () => {
      if (ready) return { state: "ready", version: ready.version };
      if (pending) return { state: "downloading", version: pending };
      return { state: "idle", version: null };
    },
  };
};
