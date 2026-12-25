// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');

const SCHEMA_FILES = [
  'manifest.schema.json',
  'packet.schema.json',
  'profile.schema.json',
];

const PACK_LEGAL_FILES = ['LICENSE', 'NOTICE'];

function syncProtocolBuildAssets() {
  const srcDir = path.join(REPO_ROOT, 'spec', 'v0.1');
  const destDir = path.join(REPO_ROOT, 'packages', 'protocol', 'dist', 'schemas');
  fs.mkdirSync(destDir, { recursive: true });

  for (const filename of SCHEMA_FILES) {
    const src = path.join(srcDir, filename);
    if (!fs.existsSync(src)) {
      throw new Error(`Missing canonical schema file: ${src}`);
    }
    fs.copyFileSync(src, path.join(destDir, filename));
  }
}

function syncApplianceSdkBuildAssets() {
  const profileSrc = path.join(REPO_ROOT, 'profiles', 'jp-100v-30a', 'profile.json');
  if (!fs.existsSync(profileSrc)) {
    throw new Error(`Missing canonical profile file: ${profileSrc}`);
  }
  const profileJson = JSON.parse(fs.readFileSync(profileSrc, 'utf8'));

  const outDir = path.join(REPO_ROOT, 'packages', 'appliance-sdk', 'src', 'generated');
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'defaultProfile.ts');

  const content = [
    '// SPDX-FileCopyrightText: 2026 The Atrium Authors',
    '// SPDX-License-Identifier: Apache-2.0',
    '',
    '// AUTO-GENERATED from profiles/jp-100v-30a/profile.json — DO NOT EDIT MANUALLY.',
    "import type { ReferenceProfile } from '@atrium-protocol/protocol';",
    '',
    `export const DEFAULT_REFERENCE_PROFILE: ReferenceProfile = ${JSON.stringify(profileJson, null, 2)} as const satisfies ReferenceProfile;`,
    '',
  ].join('\n');

  if (!fs.existsSync(outPath) || fs.readFileSync(outPath, 'utf8') !== content) {
    fs.writeFileSync(outPath, content, 'utf8');
  }
}

function copyPackLegalFiles(pkgName) {
  const pkgDir = path.join(REPO_ROOT, 'packages', pkgName);
  for (const filename of PACK_LEGAL_FILES) {
    const src = path.join(REPO_ROOT, filename);
    if (!fs.existsSync(src)) {
      throw new Error(`Missing canonical legal file: ${src}`);
    }
    fs.copyFileSync(src, path.join(pkgDir, filename));
  }
}

function cleanPackLegalFiles(pkgName) {
  const pkgDir = path.join(REPO_ROOT, 'packages', pkgName);
  for (const filename of PACK_LEGAL_FILES) {
    const target = path.join(pkgDir, filename);
    if (fs.existsSync(target)) {
      fs.unlinkSync(target);
    }
  }
}

function main() {
  const [pkgName, mode] = process.argv.slice(2);
  if (pkgName !== 'protocol' && pkgName !== 'appliance-sdk') {
    console.error('Usage: node scripts/sync-package-assets.mjs <protocol|appliance-sdk> [--pack|--clean-pack]');
    process.exit(1);
  }

  if (mode === '--pack') {
    copyPackLegalFiles(pkgName);
    return;
  }
  if (mode === '--clean-pack') {
    cleanPackLegalFiles(pkgName);
    return;
  }

  if (pkgName === 'protocol') {
    syncProtocolBuildAssets();
  } else {
    syncApplianceSdkBuildAssets();
  }
}

main();
