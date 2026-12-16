# Contributing to `@nido/space`

Thank you for your interest in contributing to `@nido/space`!

## Development Setup

Requires **Node.js >= 22.12.0** and **npm >= 10**.

```bash
git clone https://github.com/stevedat/nido-space.git
cd nido-space
npm ci
npm run typecheck
npm run build
npm test
```

## Coding Guidelines

- **Zero runtime dependencies:** Keep `"dependencies": {}` in `package.json`. Use Node.js built-in modules (`node:fs`, `node:path`, `node:crypto`) only.
- **Standard ESM imports:** Use explicit `.js` extensions on relative imports in `src/` so compiled `dist/*.js` runs cleanly in plain Node.js ESM as well as bundlers.
- **Security-first changes:** Any change to path normalization, symlink checks, or write-boundary enforcement MUST include unit tests covering traversal, symlink escape, and non-existent target cases.
- **English only** in code, comments, commit messages, and specification docs (domain preset starter templates are the only place localized user text belongs).
- **Backward compatibility:** Preserve `.nido/` Schema v1 compatibility and graceful degradation on corrupt or sync-conflicted JSON files.

## Pull Requests

1. Keep commits focused with clear imperative subject lines (e.g., `fix: guard Windows drive-relative paths in normalizeRelPosix`).
2. Run `npm run typecheck`, `npm run build`, and `npm test` before opening a PR.
3. Describe **why** the change is needed and summarize the checks you ran.

## License (Inbound = Outbound)

There is no CLA. By submitting a contribution, you agree that your contribution is licensed under the [Apache License 2.0](./LICENSE) (per Apache-2.0 Section 5).
