import { afterEach, beforeEach, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { verifyRelease } from "../scripts/verify-release.js";

const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const publicPem = publicKey.export({ type: "spki", format: "pem" });
const tag = "v1.2.3";
const metadata = {
  "latest-mac.yml": ["runelay-mac-arm64.zip", "runelay-mac-x64.zip"],
  "latest-linux.yml": ["runelay-linux-x86_64.AppImage"],
  "latest-linux-arm64.yml": ["runelay-linux-arm64.AppImage"],
  "latest.yml": ["runelay-win-x64.exe"],
};
let directory;

const write = (name, data) => writeFileSync(join(directory, name), data);
const writeMetadata = (name, assets, version = "1.2.3") =>
  write(name, `version: ${version}\nfiles:\n${assets.map((asset) => `  - url: ${asset}\n`).join("")}`);

const sign = () =>
  execFileSync("node", [join(import.meta.dirname, "../scripts/sign-update-manifest.js"), directory], {
    env: { PATH: process.env.PATH, RUNELAY_UPDATE_SIGNING_KEY: privateKey.export({ type: "pkcs8", format: "pem" }) },
  });

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "runelay-release-"));
  for (const [name, assets] of Object.entries(metadata)) {
    writeMetadata(name, assets);
    for (const asset of assets) write(asset, asset);
  }
  write("runelay-mac-arm64.dmg", "arm64");
  write("runelay-mac-x64.dmg", "x64");
});

afterEach(() => rmSync(directory, { recursive: true, force: true }));

test("accepts the signed release for all supported platforms", async () => {
  sign();
  await verifyRelease(directory, tag, publicPem);
});

test.each(["arm64", "x64"])("requires the %s DMG in the signed manifest", async (arch) => {
  const name = `runelay-mac-${arch}.dmg`;
  rmSync(join(directory, name));
  sign();
  await expect(verifyRelease(directory, tag, publicPem)).rejects.toThrow(name);
});

test("requires both architectures in the macOS update metadata", async () => {
  sign();
  writeMetadata("latest-mac.yml", ["runelay-mac-arm64.zip"]);
  await expect(verifyRelease(directory, tag, publicPem)).rejects.toThrow("runelay-mac-x64.zip");
});

test.each(Object.keys(metadata))("requires the exact tag version in %s", async (name) => {
  sign();
  writeMetadata(name, metadata[name], "1.2.30");
  await expect(verifyRelease(directory, tag, publicPem)).rejects.toThrow(name);
});

test("rejects a modified installer and an invalid manifest signature", async () => {
  sign();
  write("runelay-mac-arm64.dmg", "changed");
  await expect(verifyRelease(directory, tag, publicPem)).rejects.toThrow("Invalid installer");
  write("SHA256SUMS.sig", "invalid");
  await expect(verifyRelease(directory, tag, publicPem)).rejects.toThrow("Invalid update manifest");
});
