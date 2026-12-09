#!/usr/bin/env node
/**
 * validate-logins — check login packages for the mistakes that break a deployed login page.
 *
 *   node .github/scripts/validate-logins.mjs <package-folder>...   check these folders, e.g. package/acme
 *   node .github/scripts/validate-logins.mjs --all                 check every folder under package/
 *   node .github/scripts/validate-logins.mjs --changed <base-ref>  check the folders changed since <base-ref>
 *
 * A package fails when:
 *   - one of the six views, or head.hbs or scripts.hbs, is missing
 *   - it has no translation file, or a translation file lacks a key that the starter has
 *   - .npmrc is missing
 *   - the folder name is not ^[a-zA-Z0-9_-]+$, or package.json `name` is not @zerobias-org/login-<folder>
 *   - a footer link still points at yourcompany.com
 *   - it commits a ZeroBias brand image (the SDK serves those from cdn.zerobias.com)
 * With --changed, the check also fails when the changes touch more than one package folder: one login per PR.
 *
 * The starter keys come from starter-translation-keys.json next to this script. When package/login-starter exists
 * (the dev branch), the script also fails if that list and the starter's own keys differ.
 *
 * Exit code 0: every package passed. 1: at least one failed. 2: bad arguments.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..');
const STARTER = 'login-starter';
const KEYS_FILE = path.join(HERE, 'starter-translation-keys.json');

const VIEWS = ['login', 'access_denied', 'eula', 'request_access', 'session_expired', 'shared_session'];
const PARTIALS = ['head', 'scripts'];
const FOLDER_NAME = /^[a-zA-Z0-9_-]+$/;
const IMAGE = /\.(svg|png|jpe?g|gif|webp|ico|avif)$/i;
/** File names of the ZeroBias favicon and "Powered by ZeroBias" lockup, which the SDK serves from cdn.zerobias.com. */
const BRAND_IMAGE = /(zero[-_]?bias|powered[-_]?by|(^|[-_])zb[-_.])/i;

function usage(message) {
  console.error(`validate-logins: ${message}`);
  console.error('usage: validate-logins.mjs <package-folder>... | --all | --changed <base-ref>');
  process.exit(2);
}

/** Dotted paths of every leaf value, e.g. footer.help_url. */
export function flattenKeys(value, prefix = '') {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return [prefix];
  return Object.entries(value).flatMap(([key, child]) => flattenKeys(child, prefix ? `${prefix}.${key}` : key));
}

function leafValues(value, prefix = '') {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return [[prefix, value]];
  return Object.entries(value).flatMap(([key, child]) => leafValues(child, prefix ? `${prefix}.${key}` : key));
}

function readJson(file, problems, label) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    problems.push(`${label} is not valid JSON: ${error.message}`);
    return null;
  }
}

function listFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'node_modules' || entry.name === 'dist' ? [] : listFiles(file);
    return [file];
  });
}

/** The problems in one package folder. An empty list means it passed. */
export function validatePackage(dir, starterKeys) {
  const problems = [];
  const folder = path.basename(dir);
  const has = (rel) => fs.existsSync(path.join(dir, rel));

  for (const view of VIEWS) {
    if (!has(`src/views/${view}.hbs`)) problems.push(`missing view src/views/${view}.hbs`);
  }
  for (const partial of PARTIALS) {
    if (!has(`src/partials/${partial}.hbs`)) problems.push(`missing partial src/partials/${partial}.hbs`);
  }

  if (!has('.npmrc')) problems.push('missing .npmrc (npm install needs it to find the SDK)');

  if (!FOLDER_NAME.test(folder)) problems.push(`folder name "${folder}" must match ${FOLDER_NAME}`);
  const pkg = has('package.json') ? readJson(path.join(dir, 'package.json'), problems, 'package.json') : null;
  if (!has('package.json')) problems.push('missing package.json');
  else if (pkg && pkg.name !== `@zerobias-org/login-${folder}`) {
    problems.push(`package.json name is "${pkg.name}"; for folder "${folder}" it must be "@zerobias-org/login-${folder}"`);
  }

  const translationsDir = path.join(dir, 'src/assets/translations');
  const translationFiles = fs.existsSync(translationsDir)
    ? fs.readdirSync(translationsDir).filter((name) => name.endsWith('.json')).sort()
    : [];
  if (translationFiles.length === 0) problems.push('no translation file in src/assets/translations/');
  for (const name of translationFiles) {
    const translations = readJson(path.join(translationsDir, name), problems, `translations/${name}`);
    if (!translations) continue;
    const present = new Set(flattenKeys(translations));
    const missing = starterKeys.filter((key) => !present.has(key));
    if (missing.length) {
      problems.push(`translations/${name} is missing ${missing.length} key(s), shown as "Missing translation:" on the page: ${missing.join(', ')}`);
    }
    for (const [key, value] of leafValues(translations)) {
      if (key.startsWith('footer.') && typeof value === 'string' && /yourcompany\.com/i.test(value)) {
        problems.push(`translations/${name} ${key} still points at yourcompany.com`);
      }
    }
  }

  for (const file of listFiles(path.join(dir, 'src'))) {
    const name = path.basename(file);
    if (IMAGE.test(name) && BRAND_IMAGE.test(name)) {
      problems.push(`${path.relative(dir, file)} looks like a ZeroBias brand image; the SDK serves those from cdn.zerobias.com`);
    }
  }

  return problems;
}

function packageDirs(root) {
  const base = path.join(root, 'package');
  if (!fs.existsSync(base)) return [];
  return fs
    .readdirSync(base, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(base, entry.name));
}

/** The package folders changed since `baseRef`, deleted ones included. */
function changedFolders(root, baseRef) {
  const out = execFileSync('git', ['-C', root, 'diff', '--name-only', `${baseRef}...HEAD`, '--', 'package/'], { encoding: 'utf8' });
  return [...new Set(out.split('\n').filter(Boolean).map((file) => file.split('/')[1]))].sort();
}

function main(argv) {
  if (argv.length === 0) usage('name the package folders to check');
  let dirs;
  let failed = false;
  if (argv[0] === '--all') dirs = packageDirs(REPO);
  else if (argv[0] === '--changed') {
    if (!argv[1]) usage('--changed needs a base ref, e.g. origin/uat');
    const folders = changedFolders(REPO, argv[1]);
    if (folders.length > 1) {
      failed = true;
      console.error(`FAIL this change touches ${folders.length} package folders: ${folders.join(', ')}. Open one PR per login.`);
    }
    // A folder the change deletes has nothing left to check.
    dirs = folders.map((name) => path.join(REPO, 'package', name)).filter((dir) => fs.existsSync(dir));
  } else dirs = argv.map((arg) => path.resolve(arg));

  const starterKeys = JSON.parse(fs.readFileSync(KEYS_FILE, 'utf8'));

  const starterFile = path.join(REPO, 'package', STARTER, 'src/assets/translations/en_US.json');
  if (fs.existsSync(starterFile)) {
    const actual = flattenKeys(JSON.parse(fs.readFileSync(starterFile, 'utf8')));
    const added = actual.filter((key) => !starterKeys.includes(key));
    const removed = starterKeys.filter((key) => !actual.includes(key));
    if (added.length || removed.length) {
      failed = true;
      console.error(`FAIL ${path.relative(REPO, KEYS_FILE)} is out of step with the starter's en_US.json`);
      if (added.length) console.error(`  in the starter, not in the list: ${added.join(', ')}`);
      if (removed.length) console.error(`  in the list, not in the starter: ${removed.join(', ')}`);
    }
  }

  const checked = dirs.filter((dir) => path.basename(dir) !== STARTER);
  if (checked.length === 0) console.log('validate-logins: no login packages to check');
  for (const dir of checked) {
    const rel = path.relative(REPO, dir) || dir;
    const problems = validatePackage(dir, starterKeys);
    if (problems.length === 0) {
      console.log(`ok   ${rel}`);
      continue;
    }
    failed = true;
    console.error(`FAIL ${rel}`);
    for (const problem of problems) console.error(`  - ${problem}`);
  }
  process.exit(failed ? 1 : 0);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2));
}
