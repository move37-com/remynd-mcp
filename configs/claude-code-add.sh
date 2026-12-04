#!/usr/bin/env bash
# Add ReMynd's bundled MCP helper to Claude Code (Mac).
# Usage: ./claude-code-add.sh                 # uses the active ReMynd profile
#        ./claude-code-add.sh "<profile>"     # pin a profile from list_profiles
set -euo pipefail
helper="/Applications/ReMynd.app/Contents/Helpers/remynd-mcp"
[[ -x "$helper" ]] || { echo "ReMynd helper not found at $helper. Install ReMynd from https://remyndai.com/" >&2; exit 1; }
if [[ $# -ge 1 ]]; then
  claude mcp add --transport stdio remynd -- "$helper" --profile "$1"
else
  claude mcp add --transport stdio remynd -- "$helper"
fi
echo "Added. Open Claude Code and run /mcp to confirm remynd is listed."
