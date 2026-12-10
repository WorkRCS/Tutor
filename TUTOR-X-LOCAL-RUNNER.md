# Tutor X local runner

Tutor X runs in a browser, so the browser cannot directly open your device terminal or discover an absolute disk path. This optional loopback-only runner provides a terminal-backed test workspace and live preview.

## Start it

From a local clone of this Tutor repository:

    npm install
    npm run tutorx:bridge

Keep the terminal open, then choose **Connect device terminal** in Tutor X. The runner binds only to 127.0.0.1. By default, it permits the local Tutor development origins http://localhost:3000 and http://127.0.0.1:3000.

For a hosted Tutor URL, allow that exact origin when starting the runner:

    TUTORX_ALLOWED_ORIGIN=https://your-tutor-domain.example npm run tutorx:bridge

On PowerShell:

    $env:TUTORX_ALLOWED_ORIGIN="https://your-tutor-domain.example"
    npm run tutorx:bridge

Multiple exact origins may be comma-separated. Do not use a wildcard.

## Safety and behavior

- The browser sends a selected text-file snapshot to a temporary directory under the OS temp folder. It does not send the actual absolute folder path.
- The runner excludes secrets, .env files, private keys, Git metadata, dependencies and generated folders. It caps snapshots at 1,500 files / 5 MB and individual files at 240 KB.
- Dependency installation uses npm ci --ignore-scripts (or npm install --ignore-scripts) in that temporary copy.
- Test actions run only scripts already declared in the copied package.json, such as typecheck, lint, test and build. Project scripts execute project code, so connect only for a project you trust.
- Preview runs the project's npm run dev in the temporary copy and injects a small helper for synthetic form auto-fill and browser error reporting.
- Auto-fill uses synthetic values, skips passwords and file fields, and never submits forms automatically.
- Generated changes remain staged in Tutor X. Use Apply to folder to write them to the originally selected folder.
- Closing the runner removes its temporary sessions. This is a development companion, not an unrestricted shell.
