# Claude subscription through Claude Code

NoteHub can answer with the owner's Claude subscription instead of an Anthropic API key, the same way it uses ChatGPT through Codex. Choose **Claude Code** in Settings → AI provider.

## How it works

- `server/claudeCode.ts` starts the installed `claude` CLI once per request in print mode (`claude -p --input-format stream-json --output-format stream-json`) and reads the result from its output. The CLI authenticates with the login stored on the computer; NoteHub never sees the credentials.
- `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN` and `ANTHROPIC_BASE_URL` are removed from the child environment. With any of them present Claude Code would bill the API instead of the subscription.
- NoteHub's own system prompt replaces the coding one (`--system-prompt`). All tools are disabled (`--tools ""`); `WebSearch` alone is enabled when the request allows web access. User settings, MCP servers, skills and session history are not loaded, and each request runs in an empty temporary directory.
- The model still returns NoteHub's JSON envelope, so reading files and proposing changes work exactly as with the other providers.
- Subscription usage limits apply. Requests share the Codex concurrency limit (`NOTEHUB_CODEX_MAX_CONCURRENT`).

## Setup

On your own computer: install Claude Code, then run `claude auth login` (or press **Conectar Claude** in Settings, which runs the same command and opens the browser).

On a personal server without a browser: run `claude setup-token` on your computer and set the resulting value as `CLAUDE_CODE_OAUTH_TOKEN` in the server environment. Remote use is limited to the verified emails in `NOTEHUB_CLAUDE_REMOTE_EMAILS` (falls back to `NOTEHUB_CODEX_REMOTE_EMAILS`); with neither set, Claude Code is available only from the computer running the server.

Optional: `NOTEHUB_CLAUDE_BIN` (path to the executable), `NOTEHUB_CLAUDE_IDLE_TIMEOUT_MS` (default 300000).

This is for a personal, self-hosted instance. A subscription cannot be shared with other users of a hosted service.
