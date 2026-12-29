# Claude through the owner's Mac

NoteHub can answer with the owner's Claude subscription by asking Claude Code on the owner's Mac. It works only while that Mac is awake and online. Choose **Claude (con tu Mac)** in Settings → AI provider. Codex is independent and does not need the Mac.

## How it works

1. `scripts/claude-bridge.ts` runs on the Mac as a login item. It dials out to the NoteHub broker over HTTPS and waits for requests. The Mac opens no port and needs no tunnel.
2. The web or iPhone app sends the request to the broker with the NoteHub session. Only the verified emails in `NOTEHUB_CLAUDE_REMOTE_EMAILS` (falls back to `NOTEHUB_CODEX_REMOTE_EMAILS`) are accepted.
3. The Mac runs the installed, unmodified `claude` CLI once per request in print mode (`server/claudeCode.ts`) and posts the answer back.

Without a paired Mac, the same provider works from the computer that runs the server, as in local development.

## Limits

- Sign-in happens only in Claude Code. NoteHub has no Claude login and never reads, copies or stores its tokens. API keys and tokens in the environment are removed before starting `claude`.
- All tools are disabled (`--tools ""`), so Claude cannot read files or run commands. `WebSearch` alone is enabled when the request allows web access. User settings, MCP servers, skills and session history are not loaded, and each request runs in an empty temporary directory. These arguments are fixed on the Mac; the broker cannot change them.
- The pairing token stays on the Mac (`~/.config/notehub/claude-bridge.json`, mode 0600). The broker stores only its SHA-256.
- If the Mac is off or asleep, NoteHub says so within a few seconds.
- The subscription's usage limits apply, and it cannot be shared with other users. Anthropic's terms do not describe this personal setup explicitly; see https://code.claude.com/docs/en/legal-and-compliance.

## Setup

On the Mac, with Claude Code installed and signed in (`claude auth login`):

    npm run claude:bridge -- https://your-broker

Set the printed `NOTEHUB_CLAUDE_BRIDGE_TOKEN_SHA256` on the broker and restart it. Run the same command again to update the bridge.

To remove it: `launchctl bootout gui/$(id -u)/com.notehub.claude-bridge`, then delete `~/Library/LaunchAgents/com.notehub.claude-bridge.plist`.

Optional on the Mac: `NOTEHUB_CLAUDE_BIN` (path to the executable), `NOTEHUB_CLAUDE_IDLE_TIMEOUT_MS` (default 300000).
