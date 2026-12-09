#!/usr/bin/env node
/**
 * create-login — start a new custom login page from package/login-starter.
 *
 *   node scripts/create-login.mjs <org> [options]
 *
 * Run it on dev, where package/login-starter is. It reads the starter, makes the branch login/<org> from <remote>/uat,
 * and writes package/<org> on that branch. So the pull request to uat changes only package/<org>: no starter, no
 * script, no skill, no other package. In the copy it sets the package name to @zerobias-org/login-<org>, removes
 * "private": true, and sets org.name in src/assets/metadata.json and in every translation file. Then it runs
 * `npm install`, which needs ZB_TOKEN (a ZeroBias API key).
 *
 * <remote> is `upstream` when the clone has that remote (a fork), else `origin`. A fork copies only dev, so a fork
 * needs zerobias-org/login as `upstream`:
 *   git remote add upstream https://github.com/zerobias-org/login.git && git fetch upstream
 *
 * To promote the login, copy only its folder onto a branch from qa, then from main:
 *   git switch -c login/<org>-qa <remote>/qa && git checkout login/<org> -- package/<org>
 *
 *   --name "Acme Health"   the company name the page shows (default: <org>, title-cased)
 *   --no-branch            stay on the current branch and write package/<org> there
 *   --no-install           skip `npm install`
 *   --dest <dir>           write <dir>/package/<org> and make no branch (for tests)
 *   --json                 print the result as JSON (for scripts and AI agents)
 *
 * <org> is the package folder and the deployed app name. It must match ^[a-zA-Z0-9_-]+$. The script fails when
 * package/<org> exists here or on the remote's main, qa, uat or dev branch.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STARTER = 'login-starter';
const BRANCHES = ['main', 'qa', 'uat', 'dev'];
/** The first environment branch a new login goes to. */
const BASE = 'uat';
const FOLDER_NAME = /^[a-zA-Z0-9_-]+$/;
/** Never copied from the starter. */
const SKIP = new Set(['node_modules', 'dist']);

function fail(message) {
  console.error(`create-login: ${message}`);
  process.exit(1);
}

function parseArgs(argv) {
  const out = { branch: true, install: true };
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => {
      if (i + 1 >= argv.length) fail(`${a} needs a value`);
      return argv[++i];
    };
    if (a === '--name') out.name = value();
    else if (a === '--dest') out.dest = value();
    else if (a === '--no-branch') out.branch = false;
    else if (a === '--no-install') out.install = false;
    else if (a === '--json') out.json = true;
    else if (a === '--help' || a === '-h') out.help = true;
    else if (a.startsWith('-')) fail(`unknown option ${a}`);
    else positional.push(a);
  }
  if (positional.length > 1) fail(`one org at a time, got: ${positional.join(' ')}`);
  out.org = positional[0];
  return out;
}

const titleCase = (s) => s.split(/[-_]/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');

function git(...args) {
  return execFileSync('git', ['-C', REPO, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

/** The remote with the environment branches: `upstream` in a fork, else `origin`. */
function envRemote() {
  return git('remote').split('\n').includes('upstream') ? 'upstream' : 'origin';
}

function hasRef(ref) {
  try {
    git('rev-parse', '--verify', '--quiet', ref);
    return true;
  } catch {
    return false;
  }
}

/** The env branch that already has package/<org>, if one does. */
function onBranch(remote, org) {
  for (const branch of BRANCHES) {
    try {
      git('cat-file', '-e', `${remote}/${branch}:package/${org}/package.json`);
      return branch;
    } catch {
      /* not on that branch, or the branch is not fetched */
    }
  }
  return null;
}

/** Every starter file, as relative path -> contents. Read before the branch switch removes the starter. */
function readStarter(dir, rel = '', files = new Map()) {
  for (const entry of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const child = path.join(rel, entry.name);
    if (entry.isDirectory()) readStarter(dir, child, files);
    else files.set(child, fs.readFileSync(path.join(dir, child)));
  }
  return files;
}

function writeFiles(files, to) {
  for (const [rel, contents] of files) {
    fs.mkdirSync(path.dirname(path.join(to, rel)), { recursive: true });
    fs.writeFileSync(path.join(to, rel), contents);
  }
}

function updateJson(file, change) {
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  change(data);
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
}

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').match(/\/\*\*([\s\S]*?)\*\//)[1]
    .split('\n').map((l) => l.replace(/^ \* ?/, '')).join('\n').trim());
  process.exit(0);
}

const org = (args.org ?? '').trim();
if (!org) fail('name the org: node scripts/create-login.mjs <org>');
if (!FOLDER_NAME.test(org)) fail(`"${org}" must match ${FOLDER_NAME}: letters, digits, hyphens and underscores`);
if (org === STARTER) fail(`"${org}" is the starter's own folder`);
const displayName = (args.name ?? titleCase(org)).trim();
if (!displayName) fail('--name cannot be empty');

const root = args.dest ? path.resolve(args.dest) : REPO;
const makeBranch = args.branch && !args.dest;
const branchName = `login/${org}`;
const remote = args.dest ? 'origin' : envRemote();

if (!args.dest) {
  try {
    git('fetch', '--quiet', remote);
  } catch {
    console.warn(`create-login: warning: git fetch ${remote} failed; the branch checks use what this clone already has`);
  }
  if (makeBranch && !hasRef(`${remote}/${BASE}`)) {
    fail(
      `${remote}/${BASE} does not exist. A fork has only dev. Add zerobias-org/login as upstream, then run this again:\n` +
        '  git remote add upstream https://github.com/zerobias-org/login.git\n' +
        '  git fetch upstream',
    );
  }
  const found = onBranch(remote, org);
  if (found) fail(`package/${org} already exists on ${remote}/${found}`);
}

const starter = path.join(REPO, 'package', STARTER);
if (!fs.existsSync(starter)) fail(`package/${STARTER} is not on this branch. Run the script on dev: git switch dev`);
const starterFiles = readStarter(starter);

if (makeBranch) {
  if (git('status', '--porcelain')) fail('the working tree has changes: commit or stash them, or use --no-branch');
  try {
    git('rev-parse', '--verify', '--quiet', `refs/heads/${branchName}`);
    fail(`branch ${branchName} already exists`);
  } catch (error) {
    if (error?.status !== 1) throw error;
  }
  git('switch', '--quiet', '--no-track', '-c', branchName, `${remote}/${BASE}`);
}

const dest = path.join(root, 'package', org);
if (fs.existsSync(dest)) fail(`package/${org} already exists`);

writeFiles(starterFiles, dest);

const packageName = `@zerobias-org/login-${org}`;
updateJson(path.join(dest, 'package.json'), (pkg) => {
  pkg.name = packageName;
  delete pkg.private;
  pkg.description = `Custom ZeroBias login page for ${displayName}.`;
  if (pkg.repository?.directory) pkg.repository.directory = `package/${org}/`;
});
const lockFile = path.join(dest, 'package-lock.json');
if (fs.existsSync(lockFile)) {
  updateJson(lockFile, (lock) => {
    lock.name = packageName;
    if (lock.packages?.['']) {
      lock.packages[''].name = packageName;
      delete lock.packages[''].private;
    }
  });
}
updateJson(path.join(dest, 'src/assets/metadata.json'), (meta) => {
  meta.org = { ...meta.org, name: displayName };
});
const translationsDir = path.join(dest, 'src/assets/translations');
for (const file of fs.readdirSync(translationsDir).filter((f) => f.endsWith('.json'))) {
  updateJson(path.join(translationsDir, file), (t) => {
    if (t.org) t.org.name = displayName;
  });
}

const rel = path.relative(process.cwd(), dest) || '.';
const log = args.json ? () => {} : (m) => console.log(m);
log(`create-login: created ${rel} (${packageName}, "${displayName}")${makeBranch ? ` on branch ${branchName}, from ${remote}/${BASE}` : ''}`);

const warnings = [];
let installed = false;
if (args.install) {
  log('create-login: npm install...');
  // On Windows npm is npm.cmd, which only a shell finds.
  const r = spawnSync('npm', ['install'], { cwd: dest, stdio: args.json ? 'ignore' : 'inherit', shell: process.platform === 'win32' });
  installed = r.status === 0;
  if (!installed) warnings.push('npm install failed: set ZB_TOKEN (a ZeroBias API key) and run it again in the package folder');
}

if (args.json) {
  console.log(JSON.stringify({ org, name: displayName, packageName, dir: dest, branch: makeBranch ? branchName : null, installed, warnings }, null, 2));
  process.exit(0);
}
for (const w of warnings) console.warn(`create-login: warning: ${w}`);
console.log(`
Next:
  cd ${rel}
  npm run dev     # http://localhost:8080/en_us/login.html
  Work through the checklist in ${rel}/README.md.
  Check it: node .github/scripts/validate-logins.mjs package/${org}
  Open the PR to uat: a PR targets dev by default, so change the base branch to uat.
  Then promote: git switch -c ${branchName}-qa ${remote}/qa && git checkout ${branchName} -- package/${org}  (PR to qa)
                git switch -c ${branchName}-main ${remote}/main && git checkout ${branchName} -- package/${org}  (PR to main)
`);
