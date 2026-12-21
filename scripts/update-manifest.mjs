// Writes latest.json, the file the app reads to find updates, from the signed bundles of every system.
// Usage: node scripts/update-manifest.mjs <folder with the bundles> <owner/repo>
// It stops the release when something would leave installed apps unable to update.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

const [folder, repository] = process.argv.slice(2);
if (!folder || !repository) {
  throw new Error("Usage: node scripts/update-manifest.mjs <bundles folder> <owner/repo>");
}

const config = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));
const { version } = config;

// The app asks for "<system>-<arch>-<installer>" first, then for "<system>-<arch>".
const PACKAGES = [
  { ending: ".app.tar.gz", targets: ["darwin-aarch64"], required: true },
  { ending: "_x64-setup.exe", targets: ["windows-x86_64", "windows-x86_64-nsis"], required: true },
  { ending: ".msi", targets: ["windows-x86_64-msi"], required: true },
  { ending: ".AppImage", targets: ["linux-x86_64", "linux-x86_64-appimage"], required: true },
  { ending: ".deb", targets: ["linux-x86_64-deb"], required: false },
  { ending: ".rpm", targets: ["linux-x86_64-rpm"], required: false },
];

/** Second line of a minisign file: two bytes of algorithm, then the eight of the key's id. */
function keyId(encoded) {
  const line = Buffer.from(encoded, "base64").toString("utf8").split("\n")[1] ?? "";
  return Buffer.from(line, "base64").subarray(2, 10).toString("hex");
}

const publicKeyId = keyId(config.plugins.updater.pubkey);
if (!publicKeyId) {
  throw new Error("plugins.updater.pubkey is missing in src-tauri/tauri.conf.json");
}

const files = readdirSync(folder, { recursive: true }).map(String);
const platforms = {};
for (const { ending, targets, required } of PACKAGES) {
  const signatures = files.filter((file) => file.endsWith(`${ending}.sig`));
  if (signatures.length > 1) {
    throw new Error(`More than one signed ${ending}: ${signatures.join(", ")}`);
  }
  if (!signatures.length) {
    if (required) throw new Error(`No signed ${ending} found: is TAURI_SIGNING_PRIVATE_KEY set?`);
    console.warn(`No signed ${ending}: those installs will not update by themselves`);
    continue;
  }
  const signature = readFileSync(join(folder, signatures[0]), "utf8").trim();
  if (keyId(signature) !== publicKeyId) {
    throw new Error(`${signatures[0]} was signed with a different key from the one in tauri.conf.json`);
  }
  const url = `https://github.com/${repository}/releases/download/v${version}/${basename(signatures[0], ".sig")}`;
  for (const target of targets) {
    platforms[target] = { signature, url };
  }
}

const manifest = { version, notes: readFileSync("RELEASE_NOTES.md", "utf8").trim(), pub_date: new Date().toISOString(), platforms };
writeFileSync(join(folder, "latest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`latest.json for ${version}: ${Object.keys(platforms).join(", ")}`);
