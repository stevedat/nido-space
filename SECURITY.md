# Security Policy

## Scope

`@nido/space` provides filesystem containment, symlink-safe realpath resolution, relative POSIX path validation, SHA-256 source lineage verification, and code-enforced write-boundary authorization for `.nido/` Local Spaces.

Security issues in scope include:

- Path traversal or symlink escape bypassing `isInsideRoot`, `resolveTargetWithRealAncestor`, or `evaluateSpaceWriteBoundary` / `assertSpaceWriteAllowed`
- Unintended writes allowed into `source`, `archive`, `.nido/` metadata, or read-only `template` paths
- Denial-of-service or unsafe parsing in `.nido/*.json` or `.nido/guide.md` readers

## Supported Versions

| Version | Supported |
| :--- | :---: |
| `0.1.x` | Yes |

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for suspected security vulnerabilities.

Instead, report vulnerabilities privately through one of these channels:

1. **GitHub Private Vulnerability Reporting:** Use the **Report a vulnerability** button under the **Security** tab of `https://github.com/stevedat/nido-space/security`.
2. **Email:** Send details (reproduction steps, affected version, and impact) to `support@nido-holdings.com` with subject `[SECURITY] @nido/space`.

We aim to acknowledge reports within 72 hours and coordinate a fix and advisory before public disclosure.
