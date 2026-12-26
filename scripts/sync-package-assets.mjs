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
const DEFAULT_PROFILE_ID = 'jp-100v-30a';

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

function loadCanonicalProfiles() {
  const profilesRoot = path.join(REPO_ROOT, 'profiles');
  if (!fs.existsSync(profilesRoot)) {
    throw new Error(`Missing canonical profiles directory: ${profilesRoot}`);
  }

  const dirs = fs
    .readdirSync(profilesRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort((a, b) => {
      if (a === DEFAULT_PROFILE_ID) return -1;
      if (b === DEFAULT_PROFILE_ID) return 1;
      return a.localeCompare(b);
    });

  const profiles = [];
  for (const dirName of dirs) {
    const profilePath = path.join(profilesRoot, dirName, 'profile.json');
    if (!fs.existsSync(profilePath)) continue;
    const parsed = JSON.parse(fs.readFileSync(profilePath, 'utf8'));
    profiles.push(parsed);
  }

  if (profiles.length === 0) {
    throw new Error(`No profile.json files found under ${profilesRoot}`);
  }
  if (!profiles.some((p) => p.profile_id === DEFAULT_PROFILE_ID)) {
    throw new Error(`Missing default canonical profile: ${DEFAULT_PROFILE_ID}`);
  }

  return profiles;
}

function syncApplianceSdkBuildAssets() {
  const profiles = loadCanonicalProfiles();
  const defaultProfile = profiles.find((p) => p.profile_id === DEFAULT_PROFILE_ID);

  const outDir = path.join(REPO_ROOT, 'packages', 'appliance-sdk', 'src', 'generated');
  fs.mkdirSync(outDir, { recursive: true });

  // Clean up legacy single-profile generated file if present
  const legacyPath = path.join(outDir, 'defaultProfile.ts');
  if (fs.existsSync(legacyPath)) {
    fs.unlinkSync(legacyPath);
  }

  const outPath = path.join(outDir, 'profiles.ts');
  const content = [
    '// SPDX-FileCopyrightText: 2026 The Atrium Authors',
    '// SPDX-License-Identifier: Apache-2.0',
    '',
    '// AUTO-GENERATED from profiles/*/profile.json — DO NOT EDIT MANUALLY.',
    "import type { ReferenceProfile } from '@atrium-protocol/protocol';",
    '',
    `export const BUILTIN_REFERENCE_PROFILES: readonly ReferenceProfile[] = ${JSON.stringify(profiles, null, 2)} as const satisfies readonly ReferenceProfile[];`,
    '',
    `export const DEFAULT_REFERENCE_PROFILE: ReferenceProfile = ${JSON.stringify(defaultProfile, null, 2)} as const satisfies ReferenceProfile;`,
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
  if (
    pkgName !== 'protocol' &&
    pkgName !== 'appliance-sdk' &&
    pkgName !== 'conformance' &&
    pkgName !== 'mcp-server'
  ) {
    console.error(
      'Usage: node scripts/sync-package-assets.mjs <protocol|appliance-sdk|conformance|mcp-server> [--pack|--clean-pack]'
    );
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
  } else if (pkgName === 'appliance-sdk') {
    syncApplianceSdkBuildAssets();
  }
}

main();
