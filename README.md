# ReMynd MCP server

Give Claude, Codex and any MCP client a memory of your screen and your calls.

[ReMynd](https://remyndai.com) records your screen and your calls on Mac and Windows. This MCP server lets your agent read that history. It can search what you saw, rebuild a day, pull a call transcript, or show the actual frames from a moment.

So when you say "fix the error I had this morning" or "what did Sam say about pricing on Tuesday's call", your agent looks it up instead of asking you.

- The server ships inside the ReMynd desktop app and speaks MCP over stdio. No network port, no API key.
- History access is read-only. No tool deletes or changes what ReMynd recorded.
- Your history is stored on your computer by default. ReMynd is local first, not local only.

## Requirements

- ReMynd for Mac (macOS 15+, Apple Silicon) or Windows 11. Free at [remyndai.com](https://remyndai.com).
- Screen recording turned on, and some history recorded. ReMynd captures from the moment you install it. It can't recover earlier work.

## Install

### Easiest: let ReMynd set it up

In ReMynd, open **Settings → Integrations** and turn on **Claude** or **Codex & ChatGPT**. Restart the agent. Done.

| Switch | What it sets up |
| --- | --- |
| Claude | Claude Code (Mac and Windows) gets the `remynd` command and a skill. On Mac it also registers the MCP server for Claude Desktop. |
| Codex & ChatGPT | Codex on Mac and Windows. The ChatGPT desktop app shares that config. |

### Claude Desktop: one-click bundle

Download [`remynd.mcpb`](https://github.com/move37-com/remynd-mcp/releases/latest/download/remynd.mcpb) and open it. Claude Desktop installs it as an extension. The bundle is a small launcher that finds the helper inside the ReMynd app and runs it. It adds no tools of its own.

### Claude Code

```bash
claude mcp add --transport stdio remynd -- /Applications/ReMynd.app/Contents/Helpers/remynd-mcp
```

Then run `/mcp` in Claude Code and check that `remynd` is listed. Script version: [`configs/claude-code-add.sh`](configs/claude-code-add.sh).

### Any client that takes `mcpServers` JSON

Mac ([`configs/mcp-servers-mac.json`](configs/mcp-servers-mac.json)):

```json
{
  "mcpServers": {
    "remynd": {
      "command": "/Applications/ReMynd.app/Contents/Helpers/remynd-mcp"
    }
  }
}
```

Windows 11 ([`configs/mcp-servers-windows.json`](configs/mcp-servers-windows.json)): the helper is at `%LOCALAPPDATA%\ReMynd\current\bin\remynd-mcp.exe`.

### Codex

ReMynd writes this block to `~/.codex/config.toml` when the Codex & ChatGPT switch is on ([`configs/codex-config.toml`](configs/codex-config.toml)). To add it by hand:

```toml
[mcp_servers.remynd]
command = "/Applications/ReMynd.app/Contents/Helpers/remynd-mcp"
startup_timeout_sec = 30
tool_timeout_sec = 120
```

### Profiles

With no arguments the server reads your active ReMynd profile. If you have more than one, `list_profiles` shows them, and `--profile <name or path>` pins one.

## Tools

| Tool | What it does |
| --- | --- |
| `search_screen_history` | Full-text search of everything you've seen on screen |
| `reconstruct_day` | What you worked on during one day, ranked by time spent |
| `recent_activity` | What you're doing now and did in the last couple of hours |
| `current_activity` | The app and window in front of you right now |
| `screen_text_in_range` | The exact text on your screen between two times |
| `moment_text` | One moment in context: the window in focus and the text around it |
| `snippet_moments` | The distinct pieces of text that appeared on screen in a time range |
| `show_moment` | The real frames from a moment, returned as images |
| `time_by_activity` | How much time went to each app over the last N days |
| `list_calls` | Calls and meetings ReMynd recorded and transcribed |
| `call_transcript` | What was said on a call, with speakers and timestamps |
| `search_calls` | Full-text search across every call transcript |
| `create_snippet` | Opens a time range in ReMynd as a snippet. Nothing is published until you press Share |
| `list_clips` / `share_clip` | Recent agent answers that used ReMynd. `share_clip` publishes one as a link, only when you ask |
| `list_profiles` / `sync_status` | Which profiles exist, what's recorded and how fresh it is |
| `custom_apps`, `create_custom_app`, `custom_app_files`, `read_custom_app_file`, `write_custom_app_file`, `remove_custom_app_file` | Build small local web apps that run inside ReMynd and use your history |

## Privacy

- Password managers are excluded by default. You can pause recording, delete frames, and block apps or sites in ReMynd.
- Turn off **Let agents see screen frames** in ReMynd if you want agents to get text only.
- Two tools can publish a link, and only when you ask: `share_clip` uploads a clip, and `create_snippet` waits for you to press Share in ReMynd.
- The custom app tools write only inside that app's own folder.

## Try it

- "What was the error in my terminal about an hour ago?"
- "Rebuild what I worked on yesterday."
- "What did we decide on my last call?"
- "Find the pricing page I was looking at last week and show me the frame."

## Glama

[![move37-com/remynd-mcp MCP server](https://glama.ai/mcp/servers/move37-com/remynd-mcp/badges/card.svg)](https://glama.ai/mcp/servers/move37-com/remynd-mcp)

ReMynd is listed on [Glama](https://glama.ai/mcp/servers/move37-com/remynd-mcp), where you can browse the server's tools and check its quality score.

## mcpservers.org

[![Listed on mcpservers.org](https://mcpservers.org/badge.svg)](https://mcpservers.org/servers/move37-com/remynd-mcp)

ReMynd is also listed on [mcpservers.org](https://mcpservers.org/servers/move37-com/remynd-mcp).

## More

- Docs: [remyndai.com/cli](https://remyndai.com/cli/) · Agent prompt: [remyndai.com/cli/llms.txt](https://remyndai.com/cli/llms.txt)
- [ReMynd CLI examples](https://github.com/move37-com/remynd-cli-examples) · [Daily work log script](https://github.com/move37-com/remynd-daily-work-log) · [Claude Code helpers for developers](https://github.com/move37-com/screen-memory-for-software-developers)

The files in this repo are MIT licensed. The ReMynd app itself is free to download and is not open source.

Made by M37 Inc. Questions: founders@remyndai.com or [open an issue](https://github.com/move37-com/remynd-mcp/issues).
