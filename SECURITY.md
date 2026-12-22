# Security policy

## Supported versions

Security fixes land on the latest `main` and the next release. Older releases are kept as history only.

## Reporting a vulnerability

Do not post credentials, WhatsApp sessions, phone numbers or conversation content in a public issue.

Use **Report a vulnerability** in the repository's **Security** tab. Include the impact, minimal steps to reproduce and the affected version.

## What CI checks

| Check       | Where                          | Fails on                                                                                |
| ----------- | ------------------------------ | --------------------------------------------------------------------------------------- |
| `npm audit` | `ci.yml` › quality             | any advisory in production dependencies                                                 |
| Trivy       | `ci.yml` › docker, release.yml | fixable high or critical CVEs in the image (OS packages, Chromium included)             |
| CodeQL      | `security.yml`                 | `security-extended` findings in the TypeScript code                                     |
| Gitleaks    | `security.yml`                 | secrets in the commits of a push or pull request, and in the whole history every Monday |
| Dependabot  | `.github/dependabot.yml`       | opens update PRs for npm, Docker base images, Compose services and GitHub Actions       |

The security workflow also runs every Monday, so new advisories show up on unchanged code: it repeats the production `npm audit` and scans the published `latest` image with Trivy. It can be started by hand for a full-history secret scan. The release workflow runs the full CI first, then builds, scans and smoke-tests both architectures (amd64 and arm64) and pushes nothing if any step fails. Every action, first-party ones included, is pinned to a commit, checkouts keep no credentials, and base and service images are pinned by digest.

## Container hardening

The image runs as UID 1000 (`node`), with `tini` as PID 1 so Chromium's helper processes are reaped. The Compose file drops every Linux capability, sets `no-new-privileges` and caps memory (1 GB) and processes (512) for the bot, and publishes port 3000 on localhost only.

## Dependencies

`whatsapp-web.js` 1.34 pins Puppeteer 24, whose dependency tree carried known advisories (`extract-zip`, `proxy-agent` and `basic-ftp`). `package.json` overrides it to Puppeteer 26, which no longer depends on them, and moves `unzipper` and `glob` to fixed versions, so `npm audit --omit=dev` reports nothing. Puppeteer 26 dropped `browser.isConnected()`, which whatsapp-web.js still calls to close Chromium; `src/messaging/puppeteerCompat.ts` restores it on the copy of Puppeteer that whatsapp-web.js loads. Puppeteer is only used to drive Chromium for the `wwebjs` channel; the Docker image uses the Debian Chromium and never downloads a browser. `.gitleaksignore` lists one historical false positive, documented in the file.

## Personal data

Leads are personal data. Before commercial use, add encryption at rest, access control, retention and deletion, consent and support for data subject rights as required by the applicable law (LGPD in Brazil). The NDJSON lead store is for demonstrations only.
