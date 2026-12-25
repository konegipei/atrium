// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');
const LOCKFILE_PATH = path.join(REPO_ROOT, 'package-lock.json');
const ROOT_NODE_MODULES_DIR = path.join(REPO_ROOT, 'node_modules');

// Apache-2.0-compatible permissive licenses plus narrow build-time allowances.
// - MPL-2.0: used by `lightningcss*` (file-level weak copyleft build-time CSS compiler).
// - CC-BY-4.0 / CC-BY-3.0: `caniuse-lite` is a browser-compatibility dataset used as a
//   build-time devDependency by Tailwind CSS / LightningCSS / Browserslist, not Atrium
//   runtime source code. Allowing it avoids false positives while still catching strong
//   copyleft (GPL/AGPL/SSPL), source-available (BUSL), non-commercial (*-NC*), and
//   unlicensed/unknown packages.
const ALLOWED_LICENSES = new Set([
  'MIT',
  'MIT-0',
  'Apache-2.0',
  'ISC',
  '0BSD',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'BSD-3-Clause-Clear',
  'Unlicense',
  'CC0-1.0',
  'BlueOak-1.0.0',
  'Zlib',
  'WTFPL',
  'Python-2.0',
  'MPL-2.0',
  'CC-BY-3.0',
  'CC-BY-4.0',
]);

// Explicitly denied strong copyleft, source-available, non-commercial, and unknown IDs.
// Note: BUSL* targets Business Source License and intentionally does not match Boost BSL-1.0.
const DENIED_ID_PATTERNS = [
  /^GPL(?:-|\+|$)/i,
  /^AGPL(?:-|\+|$)/i,
  /^SSPL(?:-|\+|$)/i,
  /^BUSL(?:-|\+|$)/i,
  /^CC-BY-NC/i,
  /-NC(?:-|$)/i,
  /^UNLICENSED$/i,
  /^UNKNOWN$/i,
  /^PROPRIETARY$/i,
  /^NONE$/i,
];

function classifySingleLicense(rawId) {
  const id = rawId.trim();
  const baseId = id.replace(/\+$/, '');

  for (const pattern of DENIED_ID_PATTERNS) {
    if (pattern.test(id) || pattern.test(baseId)) {
      return {
        ok: false,
        category: 'DENIED',
        reason: `Denied license: ${id}`,
      };
    }
  }

  if (ALLOWED_LICENSES.has(id) || ALLOWED_LICENSES.has(baseId)) {
    return {
      ok: true,
      category: 'ALLOWED',
      reason: `Allowed license: ${id}`,
      matched: id,
    };
  }

  return {
    ok: false,
    category: 'UNREVIEWED',
    reason: `Unreviewed license requires manual check: ${id}`,
  };
}

function tokenizeSpdx(expr) {
  const tokens = [];
  let i = 0;

  while (i < expr.length) {
    const ch = expr[i];

    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    if (ch === '(' || ch === ')') {
      tokens.push({ type: ch, value: ch });
      i++;
      continue;
    }

    let start = i;
    while (i < expr.length && !/[\s()]/.test(expr[i])) {
      i++;
    }
    const word = expr.slice(start, i);
    const upper = word.toUpperCase();

    if (upper === 'OR' || upper === 'AND' || upper === 'WITH') {
      tokens.push({ type: upper, value: word });
    } else {
      tokens.push({ type: 'ID', value: word });
    }
  }

  return tokens;
}

/**
 * Evaluates an SPDX license expression using recursive descent.
 * Precedence: WITH > AND > OR.
 * - `A OR B` passes if either side is allowed (prevents false positives on dual licenses).
 * - `A AND B` passes only if both sides are allowed.
 * - `A WITH exc` evaluates the base license `A`.
 */
export function evaluateLicenseExpression(expr) {
  if (typeof expr !== 'string' || expr.trim() === '') {
    return {
      ok: false,
      category: 'DENIED',
      reason: 'Missing or empty license field',
    };
  }

  const trimmed = expr.trim();

  if (/^SEE\s+LICENSE\s+IN\b/i.test(trimmed)) {
    return {
      ok: false,
      category: 'DENIED',
      reason: `Unverified external license reference: ${trimmed}`,
    };
  }

  const tokens = tokenizeSpdx(trimmed);
  let pos = 0;

  function peek() {
    return tokens[pos] ?? null;
  }

  function consume() {
    return tokens[pos++] ?? null;
  }

  function parseOr() {
    let left = parseAnd();
    while (peek()?.type === 'OR') {
      consume();
      const right = parseAnd();
      if (left.ok) {
        continue;
      }
      if (right.ok) {
        left = right;
      } else {
        const category =
          left.category === 'UNREVIEWED' || right.category === 'UNREVIEWED'
            ? 'UNREVIEWED'
            : 'DENIED';
        left = {
          ok: false,
          category,
          reason: `None of OR alternatives allowed (${left.reason}; ${right.reason})`,
        };
      }
    }
    return left;
  }

  function parseAnd() {
    let left = parseUnary();
    while (peek()?.type === 'AND') {
      consume();
      const right = parseUnary();
      if (left.ok && right.ok) {
        left = {
          ok: true,
          category: 'ALLOWED',
          reason: `${left.matched} AND ${right.matched}`,
          matched: `${left.matched} AND ${right.matched}`,
        };
      } else if (!left.ok && !right.ok) {
        const category =
          left.category === 'DENIED' || right.category === 'DENIED'
            ? 'DENIED'
            : 'UNREVIEWED';
        left = {
          ok: false,
          category,
          reason: `AND requirements failed (${left.reason}; ${right.reason})`,
        };
      } else {
        left = left.ok ? right : left;
      }
    }
    return left;
  }

  function parseUnary() {
    const token = peek();
    if (!token) {
      return {
        ok: false,
        category: 'DENIED',
        reason: `Unexpected end of license expression: ${trimmed}`,
      };
    }

    if (token.type === '(') {
      consume();
      const inner = parseOr();
      if (peek()?.type !== ')') {
        return {
          ok: false,
          category: 'UNREVIEWED',
          reason: `Unclosed parenthesis in license expression: ${trimmed}`,
        };
      }
      consume();
      return inner;
    }

    if (token.type !== 'ID') {
      return {
        ok: false,
        category: 'UNREVIEWED',
        reason: `Unexpected token "${token.value}" in license expression: ${trimmed}`,
      };
    }

    consume();
    const baseResult = classifySingleLicense(token.value);

    if (peek()?.type === 'WITH') {
      consume();
      const exception = consume();
      if (!exception || exception.type !== 'ID') {
        return {
          ok: false,
          category: 'UNREVIEWED',
          reason: `Missing exception after WITH in license expression: ${trimmed}`,
        };
      }
      return baseResult.ok
        ? {
            ...baseResult,
            matched: `${token.value} WITH ${exception.value}`,
            reason: `Allowed license with exception: ${token.value} WITH ${exception.value}`,
          }
        : baseResult;
    }

    return baseResult;
  }

  const result = parseOr();
  if (pos < tokens.length) {
    return {
      ok: false,
      category: 'UNREVIEWED',
      reason: `Trailing unexpected token "${tokens[pos].value}" in license expression: ${trimmed}`,
    };
  }
  return result;
}

function readPackageJsonLicense(pkgJsonPath) {
  const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
  const name = pkg.name ?? null;
  const version = pkg.version ?? null;

  if (typeof pkg.license === 'string') {
    return { name, version, license: pkg.license };
  }
  if (pkg.license && typeof pkg.license === 'object' && typeof pkg.license.type === 'string') {
    return { name, version, license: pkg.license.type };
  }
  if (Array.isArray(pkg.licenses) && pkg.licenses.length > 0) {
    const types = pkg.licenses
      .map((item) => (typeof item === 'string' ? item : item?.type))
      .filter((t) => typeof t === 'string' && t.trim() !== '');
    if (types.length === 1) {
      return { name, version, license: types[0] };
    }
    if (types.length > 1) {
      return { name, version, license: `(${types.join(' OR ')})` };
    }
  }
  return { name, version, license: null };
}

function inferNameFromLockPath(lockPath) {
  const marker = 'node_modules/';
  const idx = lockPath.lastIndexOf(marker);
  return idx >= 0 ? lockPath.slice(idx + marker.length) : lockPath;
}

function walkNodeModules(baseDir, relPrefix, visited, workspaceRealPaths) {
  if (!fs.existsSync(baseDir)) return;

  for (const dirent of fs.readdirSync(baseDir, { withFileTypes: true })) {
    if (dirent.name.startsWith('.')) continue;
    if (!dirent.isDirectory() && !dirent.isSymbolicLink()) continue;

    const fullPath = path.join(baseDir, dirent.name);
    const relPath = relPrefix ? `${relPrefix}/${dirent.name}` : `node_modules/${dirent.name}`;

    if (dirent.isSymbolicLink()) {
      try {
        const real = fs.realpathSync(fullPath);
        if (workspaceRealPaths.has(real)) {
          continue;
        }
      } catch {
        // Broken symlink; ignore here and let install/lockfile checks handle it.
        continue;
      }
    }

    if (dirent.name.startsWith('@')) {
      walkNodeModules(fullPath, relPath, visited, workspaceRealPaths);
      continue;
    }

    const pkgJsonPath = path.join(fullPath, 'package.json');
    if (fs.existsSync(pkgJsonPath)) {
      visited.set(relPath, pkgJsonPath);
    }

    const nestedNm = path.join(fullPath, 'node_modules');
    if (fs.existsSync(nestedNm)) {
      walkNodeModules(nestedNm, `${relPath}/node_modules`, visited, workspaceRealPaths);
    }
  }
}

function isWorkspaceEntryPath(lockPath) {
  return !lockPath.startsWith('node_modules/') && !lockPath.includes('/node_modules/');
}

function main() {
  if (!fs.existsSync(LOCKFILE_PATH)) {
    console.error(`Error: lockfile not found at ${LOCKFILE_PATH}`);
    process.exit(1);
  }

  const lock = JSON.parse(fs.readFileSync(LOCKFILE_PATH, 'utf8'));
  const packages = lock.packages ?? {};

  const licenseCounts = new Map();
  const violations = [];
  const lockPaths = new Set();
  const workspaceDirs = new Set();
  const workspaceRealPaths = new Set();

  let lockfileCount = 0;
  let workspaceLinkCount = 0;
  let nodeModulesVerified = 0;

  for (const [lockPath, meta] of Object.entries(packages)) {
    if (lockPath === '') continue;
    if (meta && meta.link === true) {
      workspaceLinkCount++;
      continue;
    }

    if (isWorkspaceEntryPath(lockPath)) {
      workspaceDirs.add(lockPath);
      const absWsPath = path.join(REPO_ROOT, lockPath);
      if (fs.existsSync(absWsPath)) {
        try {
          workspaceRealPaths.add(fs.realpathSync(absWsPath));
        } catch {
          workspaceRealPaths.add(absWsPath);
        }
      }
    }

    lockfileCount++;
    lockPaths.add(lockPath);

    const pkgName = meta.name || inferNameFromLockPath(lockPath);
    const pkgVersion = meta.version || 'unknown';
    let license = typeof meta.license === 'string' ? meta.license : null;

    const nmPkgJsonPath = path.join(REPO_ROOT, lockPath, 'package.json');
    let nmInfo = null;
    if (fs.existsSync(nmPkgJsonPath)) {
      nodeModulesVerified++;
      nmInfo = readPackageJsonLicense(nmPkgJsonPath);

      if (!license && nmInfo.license) {
        license = nmInfo.license;
      } else if (license && nmInfo.license && nmInfo.license !== license) {
        const nmCheck = evaluateLicenseExpression(nmInfo.license);
        if (!nmCheck.ok) {
          violations.push({
            name: nmInfo.name || pkgName,
            version: nmInfo.version || pkgVersion,
            path: lockPath,
            license: nmInfo.license,
            category: nmCheck.category,
            reason: `Mismatch with lockfile ("${license}") and installed package.json fails check: ${nmCheck.reason}`,
          });
        }
      }
    }

    const label = license ?? '<missing>';
    licenseCounts.set(label, (licenseCounts.get(label) || 0) + 1);

    const result = evaluateLicenseExpression(license);
    if (!result.ok) {
      violations.push({
        name: pkgName,
        version: pkgVersion,
        path: lockPath,
        license: label,
        category: result.category,
        reason: result.reason,
      });
    }
  }

  // Catch any installed packages in root or workspace node_modules missing from package-lock.json.
  const installed = new Map();
  walkNodeModules(ROOT_NODE_MODULES_DIR, 'node_modules', installed, workspaceRealPaths);
  for (const wsDir of workspaceDirs) {
    walkNodeModules(
      path.join(REPO_ROOT, wsDir, 'node_modules'),
      `${wsDir}/node_modules`,
      installed,
      workspaceRealPaths
    );
  }
  let extraInstalledCount = 0;

  for (const [relPath, pkgJsonPath] of installed.entries()) {
    if (lockPaths.has(relPath)) continue;
    extraInstalledCount++;
    const info = readPackageJsonLicense(pkgJsonPath);
    const label = info.license ?? '<missing>';
    licenseCounts.set(label, (licenseCounts.get(label) || 0) + 1);

    const result = evaluateLicenseExpression(info.license);
    if (!result.ok) {
      violations.push({
        name: info.name || inferNameFromLockPath(relPath),
        version: info.version || 'unknown',
        path: relPath,
        license: label,
        category: result.category,
        reason: `Extra package not in lockfile: ${result.reason}`,
      });
    }
  }

  const totalChecked = lockfileCount + extraInstalledCount;
  console.log('=== Atrium Dependency License Check ===');
  console.log(`Lockfile packages checked:    ${lockfileCount}`);
  console.log(`Workspace entries checked:    ${workspaceDirs.size}`);
  if (workspaceLinkCount > 0) {
    console.log(`Workspace links skipped:      ${workspaceLinkCount}`);
  }
  console.log(`node_modules cross-checked:   ${nodeModulesVerified}`);
  if (extraInstalledCount > 0) {
    console.log(`Extra node_modules packages:  ${extraInstalledCount}`);
  }
  console.log(`Total packages inspected:     ${totalChecked}`);
  console.log('Detected licenses:');
  for (const [lic, count] of [...licenseCounts.entries()].sort((a, b) =>
    a[0].localeCompare(b[0])
  )) {
    console.log(`  - ${lic}: ${count}`);
  }
  console.log(`Violations: ${violations.length}`);

  if (violations.length > 0) {
    console.error('\nLicense check FAILED. Disallowed or unreviewed packages:');
    for (const v of violations) {
      console.error(
        `  [${v.category}] ${v.name}@${v.version} (${v.path}) -> ${v.license} | ${v.reason}`
      );
    }
    process.exit(1);
  }

  console.log('License check PASSED (0 violations).');
}

const isDirectRun =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  main();
}
