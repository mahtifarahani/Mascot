# Mascot

A local account switcher. Choose an account for **official Claude Code in the same window**, or run official Claude directly in a terminal. Codex (GPT) and Antigravity accounts get their own profile folders and run in the official `codex` / `agy` CLI. No separate editor environment or editor login is required.

Mascot is an independent companion. It has no replacement chat, model API client, subscription proxy, token importer or automatic quota rotation.

## Account safety by design

**These exclusions are intentional: Mascot keeps a narrow scope to reduce account risk and leave authentication and chat with official Claude.**

- No replacement chat, direct model API client or subscription proxy.
- No reading, copying, importing, refreshing or migrating account tokens. Official Claude handles login and credentials.
- No automatic account rotation, quota bypass or retries through another account when a limit is reached. You choose every switch.
- No automatic prompt submission or conversation migration. Handoffs contain a summary you write and optional file references, which you review and submit manually.

**Mascot cannot guarantee that your Claude account will never be restricted or banned.** These boundaries are design choices to reduce risk, not a guarantee of account safety or approval from Anthropic. Follow Anthropic's applicable terms and your organization's policies.

## Download and install

- [Open VSX](https://open-vsx.org/extension/Mascot/mascot) — install `Mascot.mascot` from a compatible editor's extension registry.
- [GitHub Releases](https://github.com/mahtifarahani/Mascot/releases/latest) — release notes, VSIX packages and checksums.
- [Download VSIX v0.2.2](https://github.com/mahtifarahani/Mascot/releases/download/v0.2.2/mascot-0.2.2.vsix) — direct download for manual installation.

For manual installation, open the editor's Command Palette, run **Extensions: Install from VSIX…** and select the downloaded file. Install the official Claude Code extension separately. This preview is validated on macOS Apple Silicon.

## Use

After installation, open Mascot and add account labels. Local builds produce `artifacts/mascot-0.2.2.vsix`.

1. Select a label and click **Use account**.
2. Stop and close existing Claude chats and background tools. Confirm **Switch and reload**.
3. The same window reloads and opens official Claude. Complete its official subscription login once for this profile.
4. Verify the actual identity in official Claude. A label or selected profile is not proof of sign-in. **Check sign-in** requests metadata explicitly; **Check usage** copies `/usage` for you to submit in Claude.
5. Select another label to switch again. **Use previous Claude profile** restores the original profile pointer.

**Open terminal** runs official Claude directly with the chosen profile. It does not change existing terminals, shell startup files or the selected chat profile. The standalone CLI also works without opening an editor.

## Codex (GPT) and Antigravity accounts

When adding a label, choose **Claude**, **Codex (GPT)** or **Antigravity**. Codex and Antigravity accounts never change Claude Code settings and need no reload:

1. Select the account and click **Sign in**. The official `codex login` or `agy login` opens in a terminal that uses only this account's folder. Choose the intended account there.
2. Click **Open Codex** / **Open Antigravity** to run the official CLI with that profile. Several accounts can run side by side in different terminals.
3. **Check sign-in** runs the official status command (`codex login status`, `agy login --status`) and uses only its exit code.

| Tool | Profile folder | Variable |
| --- | --- | --- |
| Codex | `~/.mascot/accounts/<uuid>/codex` | `CODEX_HOME` |
| Antigravity | `~/.mascot/accounts/<uuid>/antigravity` | `GEMINI_HOME` |

A new Codex profile gets a `config.toml` with ChatGPT sign-in, file credential storage inside that folder and no update check at startup. Antigravity runs with `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1` so its sign-in stays in the profile folder and does not use the shared macOS Keychain slot. Mascot never reads those files. The official tools must already be installed: `codex` (or the one bundled in the ChatGPT app) and `agy`. Mascot never installs them.

> Login separation for Antigravity depends on the installed `agy` honoring the file-storage flag. Verify it once with two accounts (see manual validation).

## What changes

Each account has a stable Claude configuration directory under `~/.mascot/accounts/<uuid>/claude`. Mascot sets its absolute path in the official extension's `claudeCode.environmentVariables`. It preserves other entries and sets `claudeCode.continueAfterReload` to false to avoid replaying an interrupted step with another identity. These are user settings: other windows sharing them can be affected. Stop old sessions first; running tools cannot be hot-swapped.

The previous config-directory pointer is saved privately, without copying environment secrets or credentials. Restoring keeps automatic continuation disabled. Mascot does not read or modify Claude Desktop, the existing `~/.claude` or `~/.claude.json`, Keychain items or account tokens. Official Claude owns login and credential storage. Old Mascot editor environments are retained but no longer opened or installed by the current UI/CLI.

This uses the documented [official extension environment setting](https://code.claude.com/docs/en/vs-code#extension-settings) and [directory-specific credential storage](https://code.claude.com/docs/en/authentication#credential-management). Real-account behavior must still be checked manually on the installed Claude version; Mascot does not guarantee immunity from account enforcement. Configured provider policies are not bypassed.

## CLI

Node.js 22+, macOS Apple Silicon for this preview:

```sh
node dist/mascot.mjs accounts add "Personal"
node dist/mascot.mjs accounts list
node dist/mascot.mjs prepare ACCOUNT_UUID
node dist/mascot.mjs run ACCOUNT_UUID /absolute/project
node dist/mascot.mjs status ACCOUNT_UUID

node dist/mascot.mjs accounts add "Work GPT" --provider codex
node dist/mascot.mjs accounts add "Personal" --provider antigravity
node dist/mascot.mjs login ACCOUNT_UUID              # official codex/agy sign-in for this profile
node dist/mascot.mjs run ACCOUNT_UUID /absolute/project
```

`--claude`, `--codex` or `--agy /absolute/executable` selects an installed official binary. Otherwise Mascot looks for an installed Claude executable. Nothing is downloaded. `--data-dir /absolute/empty/directory` chooses a private root. Removing an account deletes only its registry entry, with no logout or file cleanup.

## Handoffs

Save a task summary with optional file references, branch, commit and changed file names. Review it before sharing across personal and organizational accounts. Open it with the chosen profile and manually paste the reference into official Claude. No transcript, live tools, permissions or hidden context is migrated; no prompt is automatically submitted. Profiles share project files: stop other writers or use separate worktrees.

## Development

```sh
pnpm install
pnpm check
pnpm test:cli
pnpm package
pnpm test:extension --packaged
```

Tests use temporary roots and fake data. The packaged extension test runs the real UI and settings API in temporary editor directories with an offline fake Claude extension. It tests switch/restore and same-window command routing, without real login or model requests. No automated test installs into normal apps.

See [implementation](docs/implementation.md) and [manual validation](docs/manual-validation.md). The product uses the supplied orange raccoon identity, named Mascot; all current product identifiers use Mascot.

## Registry identity

Releases use version tags: GitHub Actions builds the VSIX and publishes stable versions to Open VSX once the publishing secret is configured. Ordinary code pushes do not release an update. See [publishing](docs/release.md).

The Open VSX publisher namespace is `Mascot`; the extension ID is `Mascot.mascot`. Disable earlier preview extensions before installing this build to avoid duplicate account managers. Existing account config paths remain unchanged; no sign-ins are copied or migrated.
