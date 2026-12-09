---
name: create-zerobias-login
description: Create a new custom login page in this repo from package/login-starter with scripts/create-login.mjs, then walk the starter checklist and open the PR to uat. Use when someone asks to create, start, scaffold or set up a login page for a company or org here.
---

# Create a ZeroBias custom login

`scripts/create-login.mjs` copies `package/login-starter` to `package/<org>/` and fills in the names. The starter,
the script and this skill are on the `dev` branch only. The script makes the branch `login/<org>` from `origin/uat`
(`upstream/uat` in a fork), so the pull request to `uat` changes only `package/<org>/`.

## 1. Ask, don't guess

Ask the user for these, in one question, before you run anything:

- **Org**: the package folder and the deployed app name, e.g. `goshenhealth`. Letters, digits, hyphens and
  underscores only (`^[a-zA-Z0-9_-]+$`). Use lowercase.
- **Company name**: what the page shows, e.g. `Goshen Health`.

Say back the folder (`package/<org>/`), the package name (`@zerobias-org/login-<org>`) and the branch
(`login/<org>`).

## Working from a fork

A fork copies only `dev`. Check the remotes with `git remote -v`. If `origin` is not zerobias-org/login and there is
no `upstream`, add it before you run the script:

```bash
git remote add upstream https://github.com/zerobias-org/login.git
git fetch upstream
```

The script uses `upstream` when that remote exists, else `origin`. In a fork, use `upstream/qa` and `upstream/main`
in the promotion commands, and open each PR against the zerobias-org/login branch.

## 2. Run it

On `dev`, with a clean working tree, from the repo root:

```bash
git switch dev && git pull
node scripts/create-login.mjs <org> --name "<Company Name>" --json
```

- `--json` prints `{ org, name, packageName, dir, branch, installed, warnings }`.
- Exit code 1 with a `create-login: …` message means nothing was created. The folder exists on a branch, the name
  is malformed, or the working tree has changes. Tell the user why.
- `npm install` runs at the end and needs `ZB_TOKEN` (a ZeroBias API key) in the environment. If `installed` is
  false, ask the user to `export ZB_TOKEN=...` and run `npm install` in the package folder. Never print the token,
  and never ask the user to paste it into chat.
- Pass on every entry in `warnings`.

## 3. Walk the checklist

Open `package/<org>/README.md`, section "4. Change these", and go through it with the user, item by item:

- `src/assets/visuals/logo.svg`: their logo.
- `src/assets/translations/en_US.json`: every string users read. Change the values. Never delete a key: a missing key
  shows `Missing translation: <key>` on the page.
- The footer links (`footer.privacy_policy_url`, `footer.terms_of_use_url`, `footer.help_url`, `footer.company_url`)
  ship pointing at `yourcompany.com`. Ask for the real URLs.
- The support email in `err.unknown` and `access_denied.content`.
- `src/assets/custom.css`: brand colors in `:root`.
- Optional: a favicon of their own (`org.favicon` in `src/assets/metadata.json`), and the post-login destination
  (`src/partials/scripts.hbs`).

Do not commit ZeroBias images (the favicon or the "Powered by ZeroBias" lockup). The SDK serves them from
`cdn.zerobias.com`.

## 4. Check it

In `package/<org>/`:

```bash
npm run build
```

From the repo root:

```bash
node .github/scripts/validate-logins.mjs package/<org>
```

Both must pass. The validator is the same check that runs on the pull request. Do not start a dev server unless
the user asks. If they ask: `npm run dev`, then `http://localhost:8080/en_us/login.html`. Sign-in returns `401`
locally. That is expected.

## 5. Open the PR to uat

- Commit only `package/<org>/`. Push `login/<org>`.
- Open the PR with base `uat`. A PR targets `dev` by default, so change the base. The merge deploys the login to
  `uat`.
- Do not merge it unless the user tells you to.

## 6. Promote

After the login works on `uat`, copy only the folder onto a branch from each next environment, and open one PR each:

```bash
git switch -c login/<org>-qa origin/qa && git checkout login/<org> -- package/<org>
# commit, push, PR with base qa

git switch -c login/<org>-main origin/main && git checkout login/<org> -- package/<org>
# commit, push, PR with base main (production)
```

## Rules

- Make a login only with the script. Never edit `package/login-starter` to make one login.
- One login per PR. The validator fails a PR to `uat`, `qa` or `main` that changes more than one package folder.
- Never change another company's package.
- Never open a PR from a `dev`-based branch to `uat`, `qa` or `main`. It carries the starter, the script and this
  skill into that branch.
