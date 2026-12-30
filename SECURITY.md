# Security Policy

## Privacy & Local-First Architecture

Cadence is designed to run **100% locally** on your machine:

- **No telemetry, analytics, or external Cadence servers** — your listening history, playlists, and settings stay in local storage on your device.
- **No bundled API secrets** — official public releases never bundle developer OAuth client secrets. Any optional account sign-in or session credentials are stored encrypted on your local disk (`userData`) using machine-bound encryption.
- **Localhost-only sensitive endpoints** — private auth and session management endpoints are restricted to loopback (`127.0.0.1` / `::1`).
- **Unsigned installer transparency** — community Windows builds are currently unsigned; verify the SHA-256 checksum published on each GitHub Release page before installing.

## Supported Versions

| Version | Supported |
| --- | --- |
| `2.1.x` | Yes |
| `< 2.1.0` | No — please upgrade to the latest release |

## Reporting a Vulnerability

If you discover a security issue, please **do not** open a public issue with exploit details. Instead, use GitHub's **Private Vulnerability Reporting** (Security tab → Advisories) or contact the repository maintainer directly. We will acknowledge reports promptly and release a fix once verified.
