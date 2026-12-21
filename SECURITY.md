# Security policy

## Supported versions

Security fixes land on the latest `main` and the next release. Older releases are kept as history only.

## Reporting a vulnerability

Do not post credentials, WhatsApp sessions, phone numbers or conversation content in a public issue.

Use **Report a vulnerability** in the repository's **Security** tab. Include the impact, minimal steps to reproduce and the affected version.

## What CI checks

| Check             | Where                    | Fails on                                                                    |
| ----------------- | ------------------------ | --------------------------------------------------------------------------- |
| `npm audit`       | `ci.yml` › quality       | high or critical advisories in production dependencies                      |
| Trivy             | `ci.yml` › docker        | fixable high or critical CVEs in the image (OS packages, Chromium included) |
| CodeQL            | `security.yml`           | `security-extended` findings in the TypeScript code                         |
| Gitleaks          | `security.yml`           | secrets anywhere in the git history                                         |
| Dependency review | `security.yml` (on PRs)  | new dependencies with high advisories or GPL/AGPL licenses                  |
| Dependabot        | `.github/dependabot.yml` | opens weekly update PRs for npm and monthly ones for GitHub Actions         |

The security workflow also runs every Monday, so new advisories show up on unchanged code. Third-party actions are pinned to a commit.

## Dependencies

`whatsapp-web.js` 1.34 pins Puppeteer 24, whose dependency tree carried known high advisories (`extract-zip`, `basic-ftp`, `zod` and others). `package.json` overrides it to Puppeteer 26, which no longer ships those packages, and moves `unzipper` and `glob` to fixed versions, so `npm audit --omit=dev` reports nothing. Puppeteer is only used to drive Chromium for the `wwebjs` channel; the Docker image uses the Debian Chromium and never downloads a browser. `.gitleaksignore` lists one historical false positive, documented in the file.

## Personal data

Leads are personal data. Before commercial use, add encryption at rest, access control, retention and deletion, consent and support for data subject rights as required by the applicable law (LGPD in Brazil). The NDJSON lead store is for demonstrations only.
