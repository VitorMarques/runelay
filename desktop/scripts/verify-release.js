import { YAML } from "bun";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  installerName,
  MANIFEST_NAME,
  sha256File,
  SIGNATURE_NAME,
  updaterFileName,
  verifyManifest,
} from "../update.js";

const updates = {
  "latest-mac.yml": [updaterFileName("darwin", "arm64"), updaterFileName("darwin", "x64")],
  "latest-linux.yml": [updaterFileName("linux", "x64")],
  "latest-linux-arm64.yml": [updaterFileName("linux", "arm64")],
  "latest.yml": [updaterFileName("win32", "x64")],
};

const required = [installerName("darwin", "arm64"), installerName("darwin", "x64"), ...Object.values(updates).flat()];

export const verifyRelease = async (directory, tag, publicKey) => {
  if (!directory || !tag) throw new Error("Expected a release directory and tag");
  const version = tag.replace(/^v/, "");
  const read = (name) => readFileSync(join(directory, name), "utf8");
  const verified = verifyManifest({ manifest: read(MANIFEST_NAME), signature: read(SIGNATURE_NAME), publicKey });
  if (verified.error) throw new Error(`Invalid update manifest: ${verified.error}`);

  for (const [name, assets] of Object.entries(updates)) {
    const metadata = YAML.parse(read(name));
    if (metadata?.version !== version) throw new Error(`${name} does not match ${tag}`);
    for (const asset of assets) {
      if (!metadata.files?.some((file) => file.url === asset)) throw new Error(`${name} does not list ${asset}`);
    }
  }

  for (const name of required) {
    const expected = verified.hashes.get(name);
    if (!expected) throw new Error(`${MANIFEST_NAME} does not list ${name}`);
    const file = join(directory, name);
    if (!statSync(file).size || (await sha256File(file)) !== expected) throw new Error(`Invalid installer: ${name}`);
  }
};

if (import.meta.main) await verifyRelease(process.argv[2], process.argv[3]);
