#!/usr/bin/env node
// ReMynd MCP launcher.
// The MCP server ships inside the ReMynd desktop app. This launcher finds it
// and hands stdio straight through. It adds no tools and sends nothing anywhere.
"use strict";
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

function candidates() {
  const list = [];
  if (process.env.REMYND_MCP) list.push(process.env.REMYND_MCP);
  if (process.platform === "darwin") {
    list.push("/Applications/ReMynd.app/Contents/Helpers/remynd-mcp");
    list.push(path.join(os.homedir(), "Applications/ReMynd.app/Contents/Helpers/remynd-mcp"));
  } else if (process.platform === "win32") {
    const local = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
    list.push(path.join(local, "ReMynd", "current", "bin", "remynd-mcp.exe"));
  }
  return list;
}

const helper = candidates().find((p) => {
  try { fs.accessSync(p, fs.constants.X_OK); return true; } catch { return false; }
});

if (!helper) {
  process.stderr.write(
    "ReMynd MCP: the ReMynd app is not installed, so its MCP helper was not found.\n" +
    "Install ReMynd from https://remyndai.com (Mac or Windows 11), let it record, then restart this client.\n" +
    "Looked in: " + candidates().join(", ") + "\n" +
    "Set REMYND_MCP to the helper path if ReMynd is installed somewhere else.\n"
  );
  process.exit(1);
}

const args = [];
const profile = (process.env.REMYND_PROFILE || "").trim();
if (profile && !profile.startsWith("${")) args.push("--profile", profile);

const child = spawn(helper, args.concat(process.argv.slice(2)), { stdio: "inherit", windowsHide: true });
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(sig, () => { try { child.kill(sig); } catch {} });
}
child.on("error", (err) => {
  process.stderr.write("ReMynd MCP: could not start " + helper + ": " + err.message + "\n");
  process.exit(1);
});
child.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
