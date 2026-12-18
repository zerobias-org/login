# CLAUDE.md

This file gives guidance to Claude Code (claude.ai/code) when working with code in this repository.
Read `AGENTS.md` first. It has the rules. This file adds the background.

## Project overview

The **ZeroBias custom login repository** holds white-label login pages for the ZeroBias platform.
Each company gets one package under `package/`. A package is Handlebars templates, translations and
assets that the Dana Login SDK builds into a static site. The deploy copies that site to S3 and
serves it through CloudFront.

## Repository structure

```
login/
├── package/                  # one folder per company; each branch has its own set
│   └── login-starter/        # copy-me template, dev only (private, never published or deployed)
│       ├── src/
│       │   ├── assets/       # custom.css, metadata.json, translations/, visuals/
│       │   ├── partials/     # head.hbs + scripts.hbs (both required)
│       │   └── views/        # all six page templates (required)
│       ├── .npmrc            # registry auth, required for npm install
│       ├── server.js         # local dev proxy server
│       └── package.json
├── scripts/create-login.mjs  # dev only: starts a new login
├── .claude/skills/           # dev only: create-zerobias-login
├── .github/
│   ├── workflows/            # dispatch.yml, deploy.yml, validate.yml
│   └── scripts/              # validate-logins.mjs, starter-translation-keys.json
├── lerna.json
├── AGENTS.md                 # instructions for AI assistants
└── README.md                 # repository overview
```

## Branches and environments

| Branch | Environment | Notes |
|---|---|---|
| `dev` | dev | The default branch. The only branch with the starter, the create script and the skill. |
| `uat` | demo (`uat.zerobias.com`) | First stop for a new login. |
| `qa` | qa | |
| `main` | production | |

- Customer packages are the only content that differs between the branches. Every other file is the
  same on all four.
- A push to any of the four runs `Dispatch Deploys` (`dispatch.yml`). It finds the changed package
  folders, skips `package/login-starter`, and runs `Deploy App` (`deploy.yml`) for each one.
- `Validate Login Packages` (`validate.yml`) runs on each PR to `uat`, `qa` and `main`.

## Creating a new custom login

Use the script, or the `create-zerobias-login` skill. Both are on `dev`.

```bash
export ZB_TOKEN="your-api-key"      # a ZeroBias API key
git switch dev && git pull
node scripts/create-login.mjs acme --name "Acme Health"
```

The script makes the branch `login/acme` from `origin/uat` and writes `package/acme/` there. Then:

```bash
cd package/acme
npm run dev                          # http://localhost:8080/en_us/login.html
# work through the checklist in package/acme/README.md
npm run build
cd ../..
node .github/scripts/validate-logins.mjs package/acme
```

Open the PR from `login/acme` to `uat`. A PR targets `dev` by default, so change the base branch.
To promote, copy only the folder:

```bash
git switch -c login/acme-qa origin/qa && git checkout login/acme -- package/acme      # PR to qa
git switch -c login/acme-main origin/main && git checkout login/acme -- package/acme  # PR to main
```

## Dana Login SDK

`@zerobias-com/dana-login-sdk`, published to `pkg.zerobias.org`. Its source is in `zerobias-com/dana`
under `login-sdk/`. It provides:

- The page layout and the framing partials (`__head`, `__header`, `__footer`, `__scripts`)
- The Metalsmith build (`metalsmith.js`)
- Default styles and flag assets
- The ZeroBias brand chrome, served from `cdn.zerobias.com`
- A bare scaffold, `npx dana-login-init`. The create script is the supported way to start a login.
- The calls to Dana for sign-in

The older `@auditmation/dana-login-sdk` scope is deprecated. Some old packages still use it. Do not
copy them.

### Pages

The SDK ships no views. Each package supplies all six:

| View | Page |
|---|---|
| `login.hbs` | Sign-in: email, then the identity provider |
| `access_denied.hbs` | The user may not sign in |
| `eula.hbs` | The end-user license agreement to accept |
| `request_access.hbs` | No account for the email; request access |
| `session_expired.hbs` | The session ended; sign in again |
| `shared_session.hbs` | Sign in with a shared session key |

### How a package fills the SDK layout

- `src/views/*.hbs`: the body of each page.
- `src/partials/head.hbs`: rendered at the end of the SDK's `__head.hbs` by `{{> head}}`. It is a
  fragment, not a whole `<head>`. Must exist; may be empty.
- `src/partials/scripts.hbs`: rendered at the end of the body. Must exist; may be empty.
- `src/assets/translations/*.json`: one file per locale. Read verbatim, with no fallback to SDK
  defaults. A missing key renders `Missing translation: some.key`.
- `src/assets/metadata.json`: `org.name`, `org.favicon`, and anything else, available to every
  template.

To add a stylesheet or a font, put the tags in `src/partials/head.hbs`:

```handlebars
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600&display=swap" rel="stylesheet">
<link rel="stylesheet" type="text/css" href="/assets/custom.css" />
```

Do not add a `<link rel="icon">`. To use your own favicon, set `org.favicon` in
`src/assets/metadata.json`.

## Commands

In a package folder:

```bash
npm install         # needs ZB_TOKEN and the package's .npmrc
npm run dev         # build, then serve on :8080 with the API proxied to api.uat.zerobias.com
npm run dev:qa      # proxy to api.qa.zerobias.com
npm run dev:prod    # proxy to api.app.zerobias.com
npm run build       # static site in dist/<locale>/
```

`PROXY_TARGET=https://api.example.zerobias.com npm run dev` proxies anywhere else. Sign-in returns
`401` locally. That is expected.

From the repo root:

```bash
node .github/scripts/validate-logins.mjs package/<company>   # one package
node .github/scripts/validate-logins.mjs --all               # every package on this branch
```

## Deployment

The deploy builds from source. `deploy.yml` runs the `static-s3-app-release` action from
`zerobias-org/devops`: `npm ci` and `npm run build` in `package/<company>`, then a sync of `dist/` to
the environment's S3 bucket and a CloudFront invalidation. Vault (`operations-kv/data/github/zb-org/login/<env>`)
supplies the bucket, the account and the distribution. The `uat` branch deploys to the `demo`
environment.

How Dana maps a hostname such as `acme.zerobias.com` to a login package is not described in this
repo. The Dana org record has `hostname` and the Dana app record has `customLogin`. Ask the platform
team before you promise a customer a domain.

## Troubleshooting

**`npm install` fails with a 404 for `@zerobias-com/dana-login-sdk`.** `ZB_TOKEN` is not set, or the
package has no `.npmrc`.

**The build fails with `No translations found!`.** `src/assets/translations/` needs at least one
`.json` file.

**A page shows `Missing translation: ...`.** That key is missing from the translation file. Add it
back with your own value. The validator lists every missing key.

**Handlebars error about a missing partial.** `src/partials/head.hbs` and `src/partials/scripts.hbs`
must both exist, even if empty.

**The build fails on an old Node.** Use Node 22.21.1 or newer (`.nvmrc`).

**The logo does not appear.** The views point at `/assets/visuals/logo.svg`. Keep that file name, or
update all six views.

**Sign-in fails after deployment.** Check the network tab in the browser. Then ask the platform team
to check the hostname mapping in Dana.

## Related documentation

- [AGENTS.md](AGENTS.md): the rules for AI assistants in this repo
- [README.md](README.md): the repository overview
- `package/login-starter/README.md` on `dev`: the starter and its customization checklist
