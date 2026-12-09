# ZeroBias Custom Login

White-label login pages for the ZeroBias platform. Each company gets a package in this repo, built on the Dana Login
SDK and deployed as a static site to S3 + CloudFront.

## Getting started

A new login starts on the **`dev`** branch, the default branch. `dev` holds the starter
(`package/login-starter`) and the script that copies it. The `uat`, `qa` and `main` branches do not have them.

```bash
git clone git@github.com:zerobias-org/login.git
cd login                       # on dev
export ZB_TOKEN="..."          # see Prerequisites
node scripts/create-login.mjs yourcompany --name "Your Company"
```

The script:

1. Reads `package/login-starter`.
2. Makes the branch `login/yourcompany` from `origin/uat` (`upstream/uat` in a fork).
3. Writes `package/yourcompany/`, with the package name `@zerobias-org/login-yourcompany` and the company name in
   `src/assets/metadata.json` and the translations.
4. Runs `npm install`.

Then work through the checklist in `package/yourcompany/README.md`. With Claude Code, the `create-zerobias-login`
skill runs the script and walks the checklist.

An existing clone made before `dev` became the default branch: run `git remote set-head origin -a`.

### Working from a fork

A fork copies only `dev`, so it has no `uat`, `qa` or `main`. The script and the promotion commands need those
branches. Add zerobias-org/login as the remote `upstream`:

```bash
git remote add upstream https://github.com/zerobias-org/login.git
git fetch upstream
```

The script then makes the branch from `upstream/uat`. In the promotion commands, use `upstream/qa` and
`upstream/main` in place of `origin/qa` and `origin/main`. Open each PR against the zerobias-org/login branch.

### Prerequisites

- **Node 22.21.1 or newer**: the SDK's `engines` floor.
- A **`ZB_TOKEN`**: generate an API key at [zerobias.com](https://zerobias.com): user menu (upper right) ->
  *Create New API Key*. Then `export ZB_TOKEN="..."` in your `~/.zshrc` or `~/.bashrc`.

Each package has its own `.npmrc` that points the `@zerobias-com` and `@zerobias-org` scopes at `pkg.zerobias.org`,
authenticated with `ZB_TOKEN`. **Keep that file.** Without it, `npm install` looks for the SDK on the public npm
registry and fails with a 404.

## Repository layout

```
login/
├── package/               # one folder per company (each branch has its own set)
│   └── login-starter/     # copy-me template, dev only (private, never published or deployed)
├── scripts/
│   └── create-login.mjs   # dev only: starts a new login
├── .claude/skills/        # dev only: the create-zerobias-login skill
├── .github/
│   ├── workflows/         # dispatch, deploy, validate
│   └── scripts/           # validate-logins.mjs and the starter translation keys
├── lerna.json
└── README.md
```

The folder name becomes the deployed app name, so it must match `^[a-zA-Z0-9_-]+$`.

**Customer packages are the only content that differs between `main`, `uat`, `qa` and `dev`**, plus the starter, the
create script and the skill, which are on `dev` only. Every other file is the same on all four branches.

## Environments

Merging a package to a branch deploys it to that branch's environment:

- **`uat`**: first stop, test here
- **`qa`**: QA
- **`main`**: production
- **`dev`**: the default branch, where new logins start

Open the first PR from `login/<company>` to `uat`. **A PR targets `dev` by default, so change the base branch to
`uat`.** On merge, `Dispatch Deploys` finds the changed package and runs `Deploy App` for it.

**The branches are independent. Nothing promotes automatically.** To move a login up, copy only its folder onto a
branch from the next environment, and open one PR each:

```bash
git switch -c login/yourcompany-qa origin/qa && git checkout login/yourcompany -- package/yourcompany
# PR with base qa
git switch -c login/yourcompany-main origin/main && git checkout login/yourcompany -- package/yourcompany
# PR with base main
```

Never open a PR from a `dev`-based branch to `uat`, `qa` or `main`. It carries the starter, the script and the skill
into that branch.

### The PR check

`Validate Login Packages` runs on each pull request to `uat`, `qa` and `main`. It fails when a changed package:

- lacks one of the six views, or `head.hbs` or `scripts.hbs`
- lacks a translation key that the starter has (the page would show `Missing translation:`)
- lacks `.npmrc`
- has a folder name and a package name that do not agree (`package/acme` must be `@zerobias-org/login-acme`)
- still has a footer link to `yourcompany.com`
- commits a ZeroBias brand image

It also fails when the PR changes more than one package folder. Run the same check locally:

```bash
node .github/scripts/validate-logins.mjs package/yourcompany
```

## Local development

From inside your package:

```bash
npm install
npm run dev     # then open http://localhost:8080/en_us/login.html
```

`npm run dev` serves your built page and proxies `/dana/api/*` to a real ZeroBias environment
(`api.uat.zerobias.com` by default; `npm run dev:qa` and `npm run dev:prod` switch targets).

Completing a sign-in does **not** work locally. That needs session context the platform only provides on a deployed
origin, so expect `401`s. Local development is for layout, styling, and copy. Deploy to `uat` to test the real
sign-in.

## How customization works

Your package supplies templates that slot into the SDK's layout. They do not replace it.

- **`src/views/*.hbs`**: one per page: `login`, `access_denied`, `eula`, `request_access`, `session_expired`,
  `shared_session`. The SDK ships **no** views, so all six must exist in your package.
- **`src/partials/head.hbs`**: rendered at the end of the SDK's `<head>`, so your tags come after the SDK's and win.
- **`src/partials/scripts.hbs`**: rendered at the end of the body. Must exist; may be empty.
- **`src/assets/translations/*.json`**: every user-visible string. One file per locale; the build emits
  `dist/<locale>/` for each. **Read verbatim, with no fallback to SDK defaults.** A missing key renders the literal
  text `Missing translation: some.key` on the page. Change values; don't delete keys.
- **`src/assets/metadata.json`**: `org.name` drives the page title and is available to every template.
- **`src/assets/custom.css`** and **`src/assets/visuals/`**: your styling and images.

### ZeroBias brand chrome

The ZeroBias favicon and the "Powered by ZeroBias" footer lockup are served from `cdn.zerobias.com` and supplied by
the SDK, so you inherit them without committing any images. To use your own favicon, set it in
`src/assets/metadata.json`. No template edit is needed:

```json
{ "org": { "name": "Your Company", "favicon": "/assets/visuals/your-favicon.png" } }
```

## Building

```bash
npm run build     # from inside your package
```

Output is static HTML/CSS/JS in `dist/`, one directory per locale. That is what gets uploaded to S3 and served
through CloudFront. Nothing runs server-side in production. The `server.js` in a package is a local development tool
only.

Handlebars reference: <https://handlebarsjs.com/>
