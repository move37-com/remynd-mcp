#!/usr/bin/env node
// Syncs a GitHub pull request to the Notion "ReMynd Tasks" database.
// Zero dependencies: Node 20+ global fetch only.
//
// Env:
//   NOTION_TOKEN              Notion integration token (skip cleanly if unset)
//   GITHUB_EVENT_PATH         pull_request event payload (set by GitHub Actions)
//   GITHUB_TOKEN              optional; used to list PR files for the points estimate
//   NOTION_TASKS_DATABASE_ID  optional override (default: ReMynd Tasks database)
//   NOTION_TASKS_DATA_SOURCE_ID optional override (default: ReMynd Tasks data source)
//   DRY_RUN=1                 log the planned action without writing to Notion

import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const DATABASE_ID = process.env.NOTION_TASKS_DATABASE_ID || "42c1caf9-11dd-4840-8045-032dfa6a8394";
export const DATA_SOURCE_ID = process.env.NOTION_TASKS_DATA_SOURCE_ID || "d2d01426-e9ac-48fb-8a86-523dd078c93d";
const NOTION_API = process.env.NOTION_API_BASE || "https://api.notion.com/v1"; // override only for local tests
const TZ = "America/New_York";

// GitHub login (lowercase) -> Notion user id
export const ASSIGNEE_BY_LOGIN = {
  "uda-eth": "40ed872b-594c-812a-92a5-0002cc817301", // Tony Udotong
  "dudemeister": "897ef138-1cae-4ae0-ab71-f80b1b5c51a4", // Ali Jelveh
  "collinhundley": "430d872b-594c-81e8-9bdb-0002a4adf8ae", // Collin Hundley
  "borkasm": "1b305702-ac9d-4467-b492-dd600c2eb694", // Boris Karulin
  "mh-rayyanamin": "427d872b-594c-81cc-94d3-000249db252a", // Rayyan Amin
  "liambmx": "3acd872b-594c-8169-95bf-000218bcf117", // Liam Adams
};

// repo name -> { prefix added to new card titles, Notion Area option }
export const REPO_CONFIG = {
  "remynd": { prefix: "", area: "Mac app" },
  "remynd-windows": { prefix: "Windows: ", area: "Windows" },
  "remynd-landing-page": { prefix: "Landing: ", area: "Landing & SEO" },
  "mission-control-dashboard": { prefix: "MC: ", area: "Growth & funnel" },
  "remynd-mcp": { prefix: "MCP: ", area: "Mac app" },
  "ai-chat-proxy": { prefix: "Chat proxy: ", area: "Mac app" },
  "remynd-teams": { prefix: "Teams: ", area: null },
};

const SKIP_LOGINS = new Set(["dependabot[bot]", "dependabot", "renovate[bot]", "github-actions[bot]"]);
const VALID_POINTS = new Set([1, 2, 3, 5, 8]);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// ---------- pure helpers ----------

export function normalizeId(id) {
  return String(id || "").replace(/-/g, "").toLowerCase();
}

// Returns the 32-char Notion page id from a "Notion: <url>" line in the PR body, or null.
// "Notion: new" (or no Notion line) returns null.
export function extractNotionPageId(body) {
  if (!body) return null;
  const re = /^[\s>*\-]*(?:\*\*|__)?\s*notion(?:\s+(?:task|card))?\s*(?:\*\*|__)?\s*:\s*(?:\*\*|__)?\s*(\S.*)$/gim;
  let m;
  while ((m = re.exec(body)) !== null) {
    const value = m[1].trim();
    const urls = value.match(/https?:\/\/[^\s)>\]]+/g) || [];
    for (const url of urls) {
      let host = "";
      try { host = new URL(url).hostname; } catch { continue; }
      if (!/(^|\.)notion\.(so|site|com)$/i.test(host)) continue;
      const id = idFromNotionUrl(url);
      if (id) return id;
    }
    // bare id without URL
    if (urls.length) continue;
    const bare = value.match(/\b([0-9a-f]{32}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\b/i);
    if (bare) return normalizeId(bare[1]);
  }
  return null;
}

export function idFromNotionUrl(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  const p = u.searchParams.get("p");
  if (p && /^(?:[0-9a-f]{32}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.test(p)) return normalizeId(p);
  const path = decodeURIComponent(u.pathname);
  const dashed = path.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
  if (dashed) return normalizeId(dashed[0]);
  const last = path.split("/").filter(Boolean).pop() || "";
  const m = last.match(/([0-9a-f]{32})$/i);
  return m ? m[1].toLowerCase() : null;
}

// "Story Points: 3" in the PR body -> 3. Accepts bold/backticks. Invalid values -> null.
export function parseStoryPoints(body) {
  if (!body) return null;
  const re = /^[\s>*\-]*(?:\[[ xX]\]\s*)?(?:\*\*|__)?\s*(?:story\s*points?|points)\s*(?:\*\*|__)?\s*:\s*(?:\*\*|__)?\s*\x60?\s*(\d{1,2})(?![\d.,\-\/]\d)/gim;
  let m;
  let found = null;
  while ((m = re.exec(body)) !== null) {
    const n = Number(m[1]);
    if (VALID_POINTS.has(n)) found = n;
  }
  return found;
}

const GENERATED_FILE = /(^|\/)(package-lock\.json|bun\.lockb?|yarn\.lock|pnpm-lock\.yaml|Cargo\.lock|Podfile\.lock|Package\.resolved|poetry\.lock|go\.sum)$|\.min\.(js|css)$|(^|\/)(dist|build|vendor|snapshots?|__snapshots__)\//i;

// Deterministic 1/2/3/5/8 estimate from the PR diff.
// files: [{ filename, additions, deletions }] or null; stats: { changed_files, additions, deletions }.
export function estimateStoryPoints(stats, files) {
  let changedFiles = Number(stats?.changed_files || 0);
  let lines = Number(stats?.additions || 0) + Number(stats?.deletions || 0);
  if (Array.isArray(files) && files.length) {
    const relevant = files.filter((f) => !GENERATED_FILE.test(f.filename || ""));
    changedFiles = relevant.length;
    lines = relevant.reduce((s, f) => s + Number(f.additions || 0) + Number(f.deletions || 0), 0);
  }
  const score = lines + 40 * Math.max(0, changedFiles - 1);
  if (changedFiles <= 1 && lines < 30) return 1;
  if (score < 150 && changedFiles <= 3) return 2;
  if (score < 600 && changedFiles <= 10) return 3;
  if (score < 2000 && changedFiles <= 30) return 5;
  return 8;
}

function etParts(date) {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", weekday: "short",
  });
  const p = Object.fromEntries(fmt.formatToParts(date).map((x) => [x.type, x.value]));
  return { y: Number(p.year), m: Number(p.month), d: Number(p.day), wd: p.weekday };
}

export function etDateString(date) {
  const { y, m, d } = etParts(date);
  return y + "-" + String(m).padStart(2, "0") + "-" + String(d).padStart(2, "0");
}

// Friday-to-Thursday week label in ET, e.g. "Dec 18-24", "Dec 25-31", "Jan 29-Feb 4".
export function weekLabel(date) {
  const { y, m, d, wd } = etParts(date);
  const idx = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[wd];
  const sinceFriday = (idx - 5 + 7) % 7;
  const start = new Date(Date.UTC(y, m - 1, d - sinceFriday));
  const end = new Date(Date.UTC(y, m - 1, d - sinceFriday + 6));
  const sm = MONTHS[start.getUTCMonth()];
  const em = MONTHS[end.getUTCMonth()];
  return sm === em
    ? sm + " " + start.getUTCDate() + "-" + end.getUTCDate()
    : sm + " " + start.getUTCDate() + "-" + em + " " + end.getUTCDate();
}

export function skipReason(pr, repoName) {
  const login = String(pr?.user?.login || "").toLowerCase();
  if (SKIP_LOGINS.has(login)) return "automated dependency PR by " + pr.user.login;
  const head = String(pr?.head?.ref || "");
  const title = String(pr?.title || "");
  if (repoName === "remynd-landing-page" && (/^content\//i.test(head) || /\bblog batch\b/i.test(title))) {
    return "automated daily blog batch PR";
  }
  if (/^friday release on\b/i.test(title.replace(/^\*+|\*+$/g, "").trim())) return "release PR";
  return null;
}

// "draft" | "open" | "merged" | "closed"
export function prState(pr) {
  if (pr.state === "closed") return pr.merged ? "merged" : "closed";
  return pr.draft ? "draft" : "open";
}

export function statusFor(state) {
  return { draft: "In progress", open: "In review", merged: "Done" }[state] || null;
}

export function cardTitle(prTitle, repoName) {
  const cfg = REPO_CONFIG[repoName] || { prefix: repoName ? repoName + ": " : "" };
  const t = String(prTitle || "").trim();
  if (!cfg.prefix) return t;
  return t.toLowerCase().startsWith(cfg.prefix.toLowerCase()) ? t : cfg.prefix + t;
}

export function samePrUrl(a, b) {
  const norm = (u) => String(u || "").trim().replace(/\/+$/, "").toLowerCase();
  return norm(a) === norm(b);
}

function propText(prop) {
  if (!prop) return "";
  const arr = prop.title || prop.rich_text || [];
  return arr.map((t) => t.plain_text ?? t.text?.content ?? "").join("");
}

export function readExisting(page) {
  const p = page?.properties || {};
  return {
    id: page?.id,
    task: propText(p["Task"]),
    status: p["Status"]?.status?.name ?? p["Status"]?.select?.name ?? null,
    points: p["Story Points"]?.number ?? null,
    week: p["Week"]?.select?.name ?? null,
    link: p["Link"]?.url ?? null,
    assignees: (p["Assignee"]?.people || []).length,
    area: p["Area"]?.select?.name ?? null,
    doneOn: p["Done on"]?.date?.start ?? null,
    parentDb: normalizeId(page?.parent?.database_id || ""),
    parentDs: normalizeId(page?.parent?.data_source_id || ""),
  };
}

export function isTasksPage(page) {
  const e = readExisting(page);
  return e.parentDb === normalizeId(DATABASE_ID) || e.parentDs === normalizeId(DATA_SOURCE_ID);
}

// Decide create/update and build the Notion properties payload.
// existing: readExisting(...) or null.
export function planSync({ pr, repoName, files, existing, now = new Date() }) {
  const state = prState(pr);
  const explicitPoints = parseStoryPoints(pr.body);
  const login = String(pr.user?.login || "").toLowerCase();
  const assignee = ASSIGNEE_BY_LOGIN[login] || null;
  const cfg = REPO_CONFIG[repoName] || {};
  const mergedAt = pr.merged_at ? new Date(pr.merged_at) : null;
  const eventDate = state === "merged" && mergedAt ? mergedAt : now;
  const week = weekLabel(eventDate);

  if (!existing) {
    if (state === "closed") return { action: "skip", reason: "PR closed without merge and no card exists" };
    const props = {
      "Task": { title: [{ text: { content: Array.from(cardTitle(pr.title, repoName)).slice(0, 2000).join("") } }] },
      "Link": { url: pr.html_url },
      "Status": { status: { name: statusFor(state) } },
      "Week": { select: { name: week } },
      "Story Points": { number: explicitPoints ?? estimateStoryPoints(pr, files) },
    };
    if (assignee) props["Assignee"] = { people: [{ id: assignee }] };
    if (cfg.area) props["Area"] = { select: { name: cfg.area } };
    if (state === "merged") props["Done on"] = { date: { start: etDateString(eventDate) } };
    return { action: "create", properties: props, state };
  }

  const props = {};
  const target = statusFor(state);
  // A card whose Link is a different pull request (e.g. one card tracked by several PRs
  // through the "Notion:" line) only gets empty fields filled; its Status/Week/Done on stay.
  const linkedElsewhere = Boolean(existing.link) && !samePrUrl(existing.link, pr.html_url);
  const frozen = existing.status === "Won't do" || linkedElsewhere;
  if (!frozen && target && existing.status !== target) {
    // Never reopen a card a human already marked Done because of a late edit event.
    if (!(existing.status === "Done" && state !== "merged")) props["Status"] = { status: { name: target } };
  }
  if (!linkedElsewhere && explicitPoints !== null) {
    if (existing.points !== explicitPoints) props["Story Points"] = { number: explicitPoints };
  } else if (existing.points === null || existing.points === undefined) {
    props["Story Points"] = { number: estimateStoryPoints(pr, files) };
  }
  if (state === "merged") {
    // Only on the transition to Done, so later edits of a merged PR don't undo manual Week changes.
    if (!frozen && existing.status !== "Done" && existing.week !== week) props["Week"] = { select: { name: week } };
    if (!frozen && !existing.doneOn) props["Done on"] = { date: { start: etDateString(eventDate) } };
  } else if (!existing.week) {
    props["Week"] = { select: { name: week } };
  }
  if (!existing.link) props["Link"] = { url: pr.html_url };
  if (!existing.assignees && assignee) props["Assignee"] = { people: [{ id: assignee }] };
  if (!existing.area && cfg.area) props["Area"] = { select: { name: cfg.area } };
  if (Object.keys(props).length === 0) return { action: "noop", reason: "card already up to date", state };
  return { action: "update", pageId: existing.id, properties: props, state };
}

// ---------- Notion REST ----------

function makeClient(token, version) {
  return async function call(method, path, body) {
    // Creating a page is not idempotent: never retry it on 5xx (the page may exist already).
    const isCreate = method === "POST" && path === "/pages";
    let last = "";
    for (let attempt = 0; attempt < 4; attempt++) {
      let res;
      try {
        res = await fetch(NOTION_API + path, {
          method,
          headers: {
            Authorization: "Bearer " + token,
            "Notion-Version": version,
            "Content-Type": "application/json",
          },
          body: body ? JSON.stringify(body) : undefined,
        });
      } catch (e) {
        last = "network error: " + e.message;
        if (isCreate) break;
        await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
        continue;
      }
      const retryable = res.status === 429 || res.status === 409 || (res.status >= 500 && !isCreate);
      if (retryable && attempt < 3) {
        last = "HTTP " + res.status;
        const wait = Number(res.headers.get("retry-after") || attempt + 1) * 1000;
        await new Promise((r) => setTimeout(r, Math.min(wait, 10000)));
        continue;
      }
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = new Error("Notion " + method + " " + path + " -> " + res.status + " " + (json.code || "") + " " + (json.message || ""));
        err.status = res.status;
        err.code = json.code;
        throw err;
      }
      return json;
    }
    throw new Error("Notion " + method + " " + path + " failed after retries (" + last + ")");
  };
}

async function detectApi(token) {
  // Prefer the data source API (2025-09-03); fall back to the database API (2022-06-28).
  const ds = makeClient(token, "2025-09-03");
  try {
    await ds("GET", "/data_sources/" + DATA_SOURCE_ID);
    return { call: ds, mode: "data_source" };
  } catch (e) {
    if (e.status !== 400 && e.status !== 404) throw e;
    console.log("Data source API unavailable (" + e.message + "); falling back to the database API.");
    const db = makeClient(token, "2022-06-28");
    await db("GET", "/databases/" + DATABASE_ID);
    return { call: db, mode: "database" };
  }
}

async function queryByLink(api, url) {
  const body = { filter: { property: "Link", url: { equals: url } }, page_size: 10 };
  const path = api.mode === "data_source"
    ? "/data_sources/" + DATA_SOURCE_ID + "/query"
    : "/databases/" + DATABASE_ID + "/query";
  const res = await api.call("POST", path, body);
  return (res.results || []).filter((p) => !p.archived && !p.in_trash);
}

async function listFiles(pr) {
  const token = process.env.GITHUB_TOKEN;
  const repo = process.env.GITHUB_REPOSITORY;
  if (!token || !repo) return null;
  try {
    const files = [];
    for (let page = 1; page <= 30; page++) {
      const res = await fetch("https://api.github.com/repos/" + repo + "/pulls/" + pr.number + "/files?per_page=100&page=" + page, {
        headers: { Authorization: "Bearer " + token, Accept: "application/vnd.github+json" },
      });
      if (!res.ok) return null;
      const batch = await res.json();
      files.push(...batch);
      if (batch.length < 100) return files;
    }
    return null; // more than 3000 files: use the PR totals instead
  } catch {
    return null;
  }
}

export async function main() {
  const token = process.env.NOTION_TOKEN;
  if (!token) {
    console.log("NOTION_TOKEN is not configured for this repository yet; skipping Notion task sync (this is not an error).");
    return;
  }
  const eventPath = process.env.GITHUB_EVENT_PATH;
  if (!eventPath) throw new Error("GITHUB_EVENT_PATH is not set");
  const event = JSON.parse(readFileSync(eventPath, "utf8"));
  const pr = event.pull_request;
  if (!pr) { console.log("No pull_request in event; nothing to do."); return; }
  const repoName = event.repository?.name || (process.env.GITHUB_REPOSITORY || "").split("/")[1];

  const skip = skipReason(pr, repoName);
  if (skip) { console.log("Skipping PR #" + pr.number + ": " + skip + "."); return; }

  const dry = process.env.DRY_RUN === "1";
  const api = await detectApi(token);
  console.log("Notion API mode: " + api.mode + "; PR #" + pr.number + " state=" + prState(pr));

  let page = null;
  const linkedId = extractNotionPageId(pr.body);
  if (linkedId) {
    try {
      const p = await api.call("GET", "/pages/" + linkedId);
      if (isTasksPage(p) && !p.archived && !p.in_trash) {
        page = p;
        console.log("Matched card from 'Notion:' link: " + p.url);
      } else {
        console.log("'Notion:' link " + linkedId + " is not a ReMynd Tasks card; falling back to Link lookup.");
      }
    } catch (e) {
      console.log("Could not read 'Notion:' linked page " + linkedId + " (" + e.message + "); falling back to Link lookup.");
    }
  }
  let matches = [];
  if (!page) {
    matches = await queryByLink(api, pr.html_url);
    if (matches.length) {
      page = matches[0];
      console.log("Matched " + matches.length + " card(s) by Link = " + pr.html_url + "; updating " + page.url);
      if (matches.length > 1) console.log("::warning::More than one ReMynd Tasks card links to " + pr.html_url + ". Please merge the duplicates in Notion.");
    }
  }

  if (!page && prState(pr) !== "closed" && process.env.NOTION_SYNC_RECHECK !== "0") {
    // Notion search can lag a few seconds behind a create from an earlier event of the same PR.
    await new Promise((r) => setTimeout(r, Number(process.env.NOTION_SYNC_RECHECK_MS || 4000)));
    const again = await queryByLink(api, pr.html_url);
    if (again.length) {
      page = again[0];
      console.log("Matched card by Link on re-check: " + page.url);
    }
  }

  const files = await listFiles(pr);
  for (const t of [page]) {
    const existing = t ? readExisting(t) : null;
    const plan = planSync({ pr, repoName, files, existing });
    console.log("Plan: " + plan.action + (plan.reason ? " (" + plan.reason + ")" : ""));
    if (plan.properties) console.log(JSON.stringify(plan.properties));
    if (dry) { console.log("DRY_RUN=1: no changes written."); continue; }
    if (plan.action === "create") {
      const parent = api.mode === "data_source"
        ? { type: "data_source_id", data_source_id: DATA_SOURCE_ID }
        : { database_id: DATABASE_ID };
      const created = await api.call("POST", "/pages", { parent, properties: plan.properties });
      console.log("Created ReMynd Tasks card: " + created.url);
    } else if (plan.action === "update") {
      const updated = await api.call("PATCH", "/pages/" + plan.pageId, { properties: plan.properties });
      console.log("Updated ReMynd Tasks card: " + updated.url);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error("::error::Notion task sync failed: " + e.message);
    process.exit(1);
  });
}
