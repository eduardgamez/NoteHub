# Claude through the owner's computer

NoteHub can answer with the owner's Claude subscription by asking Claude Code on the owner's computer, a Mac or a Windows PC. It works whenever one of the connected computers is awake and online. Choose **Claude (con tu ordenador)** in Settings → AI provider. Codex is independent and does not need any computer.

## How it works

1. `scripts/claude-bridge.ts` runs on each computer from the moment the user signs in. It dials out to the NoteHub broker over HTTPS and waits for requests. The computer opens no port and needs no tunnel.
2. The web or iPhone app sends the request to the broker with the NoteHub session. Only the verified emails in `NOTEHUB_CLAUDE_REMOTE_EMAILS` (falls back to `NOTEHUB_CODEX_REMOTE_EMAILS`) are accepted.
3. One available computer runs the installed, unmodified `claude` CLI once per request in print mode (`server/claudeCode.ts`) and posts the answer back. If it does not react within 8 seconds, the broker tries the next one.

Without a connected computer, the same provider works from the computer that runs the server, as in local development.

## Limits

- Sign-in happens only in Claude Code. NoteHub has no Claude login and never reads, copies or stores its tokens. API keys and tokens in the environment are removed before starting `claude`.
- All tools are disabled (`--tools ""`), so Claude cannot read files or run commands. `WebSearch` alone is enabled when the request allows web access. User settings, MCP servers, skills and session history are not loaded, and each request runs in a temporary directory that holds only its system prompt. These arguments are fixed on the computer; the broker cannot change them.
- The pairing token stays on the computer (`~/.config/notehub/claude-bridge.json`). The broker stores only its SHA-256.
- Pairing codes come from the owner's signed-in app, work once and expire after 10 minutes or 10 wrong attempts.
- If no computer is available, NoteHub says so within a few seconds.
- The subscription's usage limits apply, and it cannot be shared with other users. Anthropic's terms do not describe this personal setup explicitly; see https://code.claude.com/docs/en/legal-and-compliance.

## Mac

With Claude Code installed and signed in (`claude auth login`):

    npm run claude:bridge -- https://your-broker

Set the printed `NOTEHUB_CLAUDE_BRIDGE_TOKEN_SHA256` on the broker and restart it. Several values can be separated with commas. Run the same command again to update the bridge; the token does not change. The installed copy lives outside the checkout and finds Node.js again each time it starts, so updating the checkout or Node.js does not stop it.

To remove it: `launchctl bootout gui/$(id -u)/com.notehub.claude-bridge`, then delete `~/Library/LaunchAgents/com.notehub.claude-bridge.plist`.

## Windows

In NoteHub, Settings → **Conectar un ordenador con Windows** shows a code and the link to the installer, `conectar-claude.cmd`. Opening it needs no administrator rights. It installs Claude Code with its official installer if it is missing, opens Claude's own sign-in if needed, asks for the code and starts the bridge. Running it again updates it.

Files stay in `%LOCALAPPDATA%\NoteHub`, with a private copy of Node.js and `claude-bridge.log`. It starts at sign-in through the `NoteHubClaude` value in `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`. To remove it, delete that value and restart, then delete the folder.

`.github/workflows/windows.yml` runs the installer on a clean Windows machine with an invented Claude Code. It does not cover a real Claude answer, the SmartScreen notice or a real sign-out and sign-in.

Optional on the computer: `NOTEHUB_CLAUDE_BIN` (path to the executable), `NOTEHUB_CLAUDE_IDLE_TIMEOUT_MS` (default 300000).
