import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  fetchExpectedHash,
  findUpdate,
  parseManifest,
  releaseFor,
  sha256File,
  updaterFileName,
  verifyDownload,
  verifyManifest,
} from "../update.js";

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const publicPem = publicKey.export({ type: "spki", format: "pem" });
const other = generateKeyPairSync("ed25519").privateKey;
const hash = "a".repeat(64);
const manifest = `${hash}  runelay-mac-arm64.dmg\n${"b".repeat(64)}  runelay-win-x64.exe\n`;
const signed = (key = privateKey, text = manifest) => sign(null, Buffer.from(text), key).toString("base64");
const prefix = "https://github.com/runelay/runelay/releases/download/v9.0.0/";

const release = (names) => ({
  tag_name: "v9.0.0",
  html_url: "https://github.com/runelay/runelay/releases/tag/v9.0.0",
  assets: names.map((name) => ({ name, browser_download_url: `${prefix}${name}` })),
});

const respond = (routes) => async (url) => {
  const body = routes[url];
  if (body === undefined) return new Response("nope", { status: 404 });
  return typeof body === "string" ? new Response(body) : Response.json(body);
};

test("the release script signs only installers in filename order with a trailing newline", () => {
  const directory = mkdtempSync(join(tmpdir(), "runelay-sign-"));
  try {
    const bytes = Buffer.alloc(256 * 1024 + 1, 0xff);
    writeFileSync(join(directory, "runelay-win-x64.exe"), bytes);
    writeFileSync(join(directory, "runelay-mac-arm64.zip"), "zip");
    writeFileSync(join(directory, "runelay-win-x64.exe.blockmap"), "ignored");
    execFileSync("node", [join(import.meta.dirname, "../scripts/sign-update-manifest.js"), directory], {
      env: { ...process.env, RUNELAY_UPDATE_SIGNING_KEY: privateKey.export({ type: "pkcs8", format: "pem" }) },
    });
    const expected =
      `${createHash("sha256").update("zip").digest("hex")}  runelay-mac-arm64.zip\n` +
      `${createHash("sha256").update(bytes).digest("hex")}  runelay-win-x64.exe\n`;
    expect(readFileSync(join(directory, "SHA256SUMS"), "utf8")).toBe(expected);
    expect(readFileSync(join(directory, "SHA256SUMS.sig"), "utf8")).toBe(`${signed(privateKey, expected)}\n`);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("a manifest signed with the embedded key yields the installer hashes", () => {
  const verified = verifyManifest({ manifest, signature: signed(), publicKey: publicPem });
  expect(verified.hashes.get("runelay-mac-arm64.dmg")).toBe(hash);
});

test("a manifest signed with another key, or edited after signing, is rejected", () => {
  expect(verifyManifest({ manifest, signature: signed(other), publicKey: publicPem }).error).toBe("bad_signature");
  const edited = manifest.replace("a".repeat(64), "c".repeat(64));
  expect(verifyManifest({ manifest: edited, signature: signed(), publicKey: publicPem }).error).toBe("bad_signature");
  expect(verifyManifest({ manifest, signature: "garbage", publicKey: publicPem }).error).toBe("bad_signature");
});

test("without an embedded public key the updater refuses to verify anything", () => {
  expect(verifyManifest({ manifest, signature: signed(), publicKey: "" }).error).toBe("unsigned");
});

test("manifest lines that are not sha256 plus a plain file name are ignored", () => {
  const hashes = parseManifest(`${hash}  ../evil.dmg\nnot a line\n${hash} *runelay-linux-arm64.AppImage\n`);
  expect([...hashes.keys()]).toEqual(["runelay-linux-arm64.AppImage"]);
});

test("the expected hash comes from the signed manifest of the same release", async () => {
  const fetchFn = respond({
    "https://api.github.com/repos/runelay/runelay/releases/latest": release([
      "runelay-mac-arm64.dmg",
      "SHA256SUMS",
      "SHA256SUMS.sig",
    ]),
    [`${prefix}SHA256SUMS`]: manifest,
    [`${prefix}SHA256SUMS.sig`]: signed(),
  });
  const update = await findUpdate({ current: "1.0.0", platform: "darwin", arch: "arm64", fetchFn });
  expect(update).toMatchObject({ version: "9.0.0", manifestUrl: `${prefix}SHA256SUMS` });
  expect(await fetchExpectedHash(update, { fetchFn, publicKey: publicPem })).toEqual({ hash });
});

test("a release without the signed manifest can't be installed automatically", async () => {
  const fetchFn = respond({
    "https://api.github.com/repos/runelay/runelay/releases/latest": release(["runelay-mac-arm64.dmg"]),
  });
  const update = await findUpdate({ current: "1.0.0", platform: "darwin", arch: "arm64", fetchFn });
  expect(await fetchExpectedHash(update, { fetchFn, publicKey: publicPem })).toEqual({ error: "missing_manifest" });
});

test("the downloaded file hash is computed over its bytes", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "runelay-update-")), "x.dmg");
  writeFileSync(file, "installer");
  expect(await sha256File(file)).toBe(createHash("sha256").update("installer").digest("hex"));
});

test("the updater file for each platform is the one electron-updater installs", () => {
  expect(updaterFileName("darwin", "arm64")).toBe("runelay-mac-arm64.zip");
  expect(updaterFileName("darwin", "x64")).toBe("runelay-mac-x64.zip");
  expect(updaterFileName("win32", "x64")).toBe("runelay-win-x64.exe");
  expect(updaterFileName("linux", "x64")).toBe("runelay-linux-x86_64.AppImage");
  expect(updaterFileName("win32", "arm64")).toBeNull();
});

test("the signed manifest is read from the release of the downloaded version", () => {
  expect(releaseFor("9.0.0", "darwin", "arm64")).toEqual({
    version: "9.0.0",
    fileName: "runelay-mac-arm64.zip",
    pageUrl: "https://github.com/runelay/runelay/releases/tag/v9.0.0",
    manifestUrl: `${prefix}SHA256SUMS`,
    signatureUrl: `${prefix}SHA256SUMS.sig`,
  });
  expect(releaseFor("9.0.0-beta.1", "darwin", "arm64")).toBeNull();
  expect(releaseFor("../../9.0.0", "darwin", "arm64")).toBeNull();
});

const downloaded = (bytes) => {
  const file = join(mkdtempSync(join(tmpdir(), "runelay-update-")), "update.zip");
  writeFileSync(file, bytes);
  return file;
};

const zipManifest = (bytes) => `${createHash("sha256").update(bytes).digest("hex")}  runelay-mac-arm64.zip\n`;

test("a download that matches the signed manifest passes the gate", async () => {
  const text = zipManifest("update");
  const fetchFn = respond({ [`${prefix}SHA256SUMS`]: text, [`${prefix}SHA256SUMS.sig`]: signed(privateKey, text) });
  const result = await verifyDownload({
    file: downloaded("update"),
    release: releaseFor("9.0.0", "darwin", "arm64"),
    fetchFn,
    publicKey: publicPem,
  });
  expect(result).toEqual({ hash: createHash("sha256").update("update").digest("hex") });
});

test("a download that differs from the signed manifest is refused", async () => {
  const text = zipManifest("update");
  const fetchFn = respond({ [`${prefix}SHA256SUMS`]: text, [`${prefix}SHA256SUMS.sig`]: signed(privateKey, text) });
  const release = releaseFor("9.0.0", "darwin", "arm64");
  expect(await verifyDownload({ file: downloaded("tampered"), release, fetchFn, publicKey: publicPem })).toEqual({
    error: "mismatch",
  });
});

test("without a key, a bad signature or an unreachable manifest the download is refused", async () => {
  const text = zipManifest("update");
  const release = releaseFor("9.0.0", "darwin", "arm64");
  const file = downloaded("update");
  const good = respond({ [`${prefix}SHA256SUMS`]: text, [`${prefix}SHA256SUMS.sig`]: signed(privateKey, text) });
  const forged = respond({ [`${prefix}SHA256SUMS`]: text, [`${prefix}SHA256SUMS.sig`]: signed(other, text) });
  const down = async () => {
    throw new Error("offline");
  };
  expect(await verifyDownload({ file, release, fetchFn: good, publicKey: "" })).toEqual({ error: "unsigned" });
  expect(await verifyDownload({ file, release, fetchFn: forged, publicKey: publicPem })).toEqual({ error: "bad_signature" });
  expect(await verifyDownload({ file, release, fetchFn: down, publicKey: publicPem })).toEqual({
    error: "manifest_unreachable",
  });
});
