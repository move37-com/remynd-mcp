import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DATABASE_ID, extractNotionPageId, parseStoryPoints, estimateStoryPoints, weekLabel, etDateString,
  planSync, skipReason, cardTitle, readExisting,
} from "./notion-task-sync.mjs";

const ID = "43796fbf406f812c9124d2204ffdcc74";

test("Notion URL extraction", () => {
  assert.equal(extractNotionPageId("Notion: https://app.notion.com/p/" + ID), ID);
  assert.equal(extractNotionPageId("stuff\n- **Notion:** [card](https://www.notion.so/remynd/Menu-bar-Search-43796fbf406f812c9124d2204ffdcc74?pvs=4)\n"), ID);
  assert.equal(extractNotionPageId("Notion: https://www.notion.so/43796fbf-406f-812c-9124-d2204ffdcc74"), ID);
  assert.equal(extractNotionPageId("Notion: <https://app.notion.com/p/43796fbf406f812c9124d2204ffdcc74>"), ID);
  assert.equal(extractNotionPageId("Notion task: " + ID), ID);
  assert.equal(extractNotionPageId("Notion: new"), null);
  assert.equal(extractNotionPageId("Notion: new\nStory Points: 3"), null);
  assert.equal(extractNotionPageId(""), null);
  assert.equal(extractNotionPageId(null), null);
  assert.equal(extractNotionPageId("Notion: https://github.com/move37-com/remynd/pull/2721"), null);
  assert.equal(extractNotionPageId("Notion: new\nNotion: https://app.notion.com/p/" + ID), ID);
});

test("Story Points parsing", () => {
  assert.equal(parseStoryPoints("Story Points: 3"), 3);
  assert.equal(parseStoryPoints("**Story Points:** 5"), 5);
  assert.equal(parseStoryPoints("- Story Points: " + String.fromCharCode(96) + "8" + String.fromCharCode(96)), 8);
  assert.equal(parseStoryPoints("story points: 2"), 2);
  assert.equal(parseStoryPoints("Story Points: <1|2|3|5|8>"), null);
  assert.equal(parseStoryPoints("Story Points: 4"), null);
  assert.equal(parseStoryPoints("Story Points:"), null);
  assert.equal(parseStoryPoints("no points here"), null);
});

test("diff-size fallback estimate", () => {
  assert.equal(estimateStoryPoints({ changed_files: 1, additions: 10, deletions: 5 }), 1);
  assert.equal(estimateStoryPoints({ changed_files: 2, additions: 60, deletions: 10 }), 2);
  assert.equal(estimateStoryPoints({ changed_files: 6, additions: 300, deletions: 50 }), 3);
  assert.equal(estimateStoryPoints({ changed_files: 15, additions: 900, deletions: 200 }), 5);
  assert.equal(estimateStoryPoints({ changed_files: 60, additions: 5000, deletions: 1000 }), 8);
  // lockfiles are ignored when the file list is available
  const files = [
    { filename: "src/a.js", additions: 10, deletions: 2 },
    { filename: "package-lock.json", additions: 4000, deletions: 3000 },
  ];
  assert.equal(estimateStoryPoints({ changed_files: 2, additions: 4010, deletions: 3002 }, files), 1);
});

test("Friday-to-Thursday week label in ET", () => {
  assert.equal(weekLabel(new Date("2026-12-18T20:39:00Z")), "Dec 18-24");
  assert.equal(weekLabel(new Date("2026-12-18T04:30:00Z")), "Dec 11-17");
  assert.equal(weekLabel(new Date("2026-12-18T05:10:00Z")), "Dec 18-24");
  assert.equal(weekLabel(new Date("2026-12-18T03:00:00Z")), "Dec 11-17");
  assert.equal(weekLabel(new Date("2027-02-02T15:00:00Z")), "Jan 29-Feb 4");
  assert.equal(weekLabel(new Date("2027-01-01T15:00:00Z")), "Jan 1-7");
  assert.equal(weekLabel(new Date("2026-12-31T15:00:00Z")), "Dec 25-31");
  assert.equal(etDateString(new Date("2026-12-19T03:00:00Z")), "2026-12-18");
});

const basePr = {
  number: 10, title: "Add thing", body: "", html_url: "https://github.com/move37-com/remynd-windows/pull/10",
  user: { login: "dudemeister" }, state: "open", draft: false, merged: false, merged_at: null,
  changed_files: 2, additions: 60, deletions: 10, head: { ref: "feat/thing" },
};
const now = new Date("2026-12-18T20:39:00Z");

test("create payload for open PR", () => {
  const plan = planSync({ pr: basePr, repoName: "remynd-windows", files: null, existing: null, now });
  assert.equal(plan.action, "create");
  const p = plan.properties;
  assert.equal(p["Task"].title[0].text.content, "Windows: Add thing");
  assert.equal(p["Link"].url, basePr.html_url);
  assert.equal(p["Status"].status.name, "In review");
  assert.equal(p["Week"].select.name, "Dec 18-24");
  assert.equal(p["Story Points"].number, 2);
  assert.equal(p["Assignee"].people[0].id, "897ef138-1cae-4ae0-ab71-f80b1b5c51a4");
  assert.equal(p["Area"].select.name, "Windows");
  assert.equal(p["Done on"], undefined);
});

test("draft -> In progress; merged -> Done with Done on", () => {
  const d = planSync({ pr: { ...basePr, draft: true }, repoName: "remynd", existing: null, now });
  assert.equal(d.properties["Status"].status.name, "In progress");
  assert.equal(d.properties["Task"].title[0].text.content, "Add thing");
  const m = planSync({ pr: { ...basePr, state: "closed", merged: true, merged_at: "2026-12-18T03:00:00Z" }, repoName: "remynd", existing: null, now });
  assert.equal(m.properties["Status"].status.name, "Done");
  assert.equal(m.properties["Done on"].date.start, "2026-12-17");
  assert.equal(m.properties["Week"].select.name, "Dec 11-17");
});

test("closed without merge does not create", () => {
  const plan = planSync({ pr: { ...basePr, state: "closed", merged: false }, repoName: "remynd", existing: null, now });
  assert.equal(plan.action, "skip");
});

test("explicit Story Points in body wins on create", () => {
  const plan = planSync({ pr: { ...basePr, body: "Story Points: 5" }, repoName: "remynd", existing: null, now });
  assert.equal(plan.properties["Story Points"].number, 5);
});

function page(props) {
  return readExisting({ id: "page1", parent: { database_id: DATABASE_ID }, properties: props });
}

test("never overwrite existing Story Points unless PR body sets them", () => {
  const existing = page({ "Story Points": { number: 8 }, "Week": { select: { name: "Dec 11-17" } }, "Status": { status: { name: "In progress" } }, "Link": { url: basePr.html_url }, "Assignee": { people: [{ id: "x" }] }, "Area": { select: { name: "Mac app" } } });
  const plan = planSync({ pr: basePr, repoName: "remynd", existing, now });
  assert.equal(plan.properties["Story Points"], undefined);
  assert.equal(plan.properties["Status"].status.name, "In review");
  assert.equal(plan.properties["Week"], undefined); // existing week kept while not merged
  const over = planSync({ pr: { ...basePr, body: "Story Points: 3" }, repoName: "remynd", existing, now });
  assert.equal(over.properties["Story Points"].number, 3);
});

test("fill Story Points when existing card has none", () => {
  const existing = page({ "Story Points": { number: null }, "Week": { select: null }, "Status": { status: { name: "To do" } } });
  const plan = planSync({ pr: basePr, repoName: "remynd", existing, now });
  assert.equal(plan.properties["Story Points"].number, 2);
  assert.equal(plan.properties["Week"].select.name, "Dec 18-24");
  assert.equal(plan.properties["Link"].url, basePr.html_url);
});

test("merge moves Week to merge week and sets Done on", () => {
  const existing = page({ "Story Points": { number: 3 }, "Week": { select: { name: "Dec 11-17" } }, "Status": { status: { name: "In review" } }, "Link": { url: basePr.html_url }, "Done on": { date: null } });
  const plan = planSync({ pr: { ...basePr, state: "closed", merged: true, merged_at: "2026-12-18T20:00:00Z" }, repoName: "remynd", existing, now });
  assert.equal(plan.properties["Status"].status.name, "Done");
  assert.equal(plan.properties["Week"].select.name, "Dec 18-24");
  assert.equal(plan.properties["Done on"].date.start, "2026-12-18");
});

test("closed without merge leaves existing card alone", () => {
  const existing = page({ "Story Points": { number: 3 }, "Week": { select: { name: "Dec 18-24" } }, "Status": { status: { name: "In review" } }, "Link": { url: basePr.html_url }, "Assignee": { people: [{}] }, "Area": { select: { name: "Mac app" } } });
  const plan = planSync({ pr: { ...basePr, state: "closed", merged: false }, repoName: "remynd", existing, now });
  assert.equal(plan.action, "noop");
});

test("late edit does not reopen a Done card", () => {
  const existing = page({ "Story Points": { number: 3 }, "Week": { select: { name: "Dec 18-24" } }, "Status": { status: { name: "Done" } }, "Link": { url: basePr.html_url }, "Assignee": { people: [{}] }, "Area": { select: { name: "Mac app" } } });
  const plan = planSync({ pr: basePr, repoName: "remynd", existing, now });
  assert.equal(plan.action, "noop");
});

test("skips and titles", () => {
  assert.ok(skipReason({ user: { login: "dependabot[bot]" }, title: "Bump x" }, "remynd"));
  assert.ok(skipReason({ user: { login: "uda-eth" }, title: "Daily Blog batch 2026-12-17-12: 4 posts", head: { ref: "content/batch-2026-12-17-12" } }, "remynd-landing-page"));
  assert.equal(skipReason({ user: { login: "uda-eth" }, title: "Pricing: paid plans", head: { ref: "pricing/x" } }, "remynd-landing-page"), null);
  assert.equal(skipReason(basePr, "remynd-windows"), null);
  assert.equal(cardTitle("Windows: fix tray", "remynd-windows"), "Windows: fix tray");
  assert.equal(cardTitle("Fix tray", "mission-control-dashboard"), "MC: Fix tray");
});

test("review fixes: URL host check, 'new' with a link, decimals, ?p=", () => {
  assert.equal(extractNotionPageId("Notion: https://evil.com/notion.so/" + ID), null);
  assert.equal(extractNotionPageId("Notion: https://notnotion.so/x-" + ID), null);
  assert.equal(extractNotionPageId("Notion: new card https://app.notion.com/p/" + ID), ID);
  assert.equal(extractNotionPageId("Notion: https://www.notion.so/x?p=123"), null);
  assert.equal(extractNotionPageId("Notion: https://www.notion.so/workspace?v=abc&p=" + ID), ID);
  assert.equal(parseStoryPoints("Story Points: 3.5"), null);
  assert.equal(parseStoryPoints("Story Points: 3."), 3);
  assert.equal(parseStoryPoints("- [x] Story Points: 5"), 5);
});

test("review fixes: Won't do stays frozen on merge; merged edits keep manual Week", () => {
  const wont = page({ "Story Points": { number: 3 }, "Status": { status: { name: "Won't do" } }, "Link": { url: basePr.html_url } });
  const m = planSync({ pr: { ...basePr, state: "closed", merged: true, merged_at: "2026-12-18T20:00:00Z" }, repoName: "remynd", existing: wont, now });
  assert.equal(m.properties["Done on"], undefined);
  assert.equal(m.properties["Status"], undefined);
  const done = page({ "Story Points": { number: 3 }, "Week": { select: { name: "Dec 25-31" } }, "Status": { status: { name: "Done" } }, "Link": { url: basePr.html_url }, "Done on": { date: { start: "2026-12-18" } }, "Assignee": { people: [{}] }, "Area": { select: { name: "Mac app" } } });
  const e = planSync({ pr: { ...basePr, state: "closed", merged: true, merged_at: "2026-12-18T20:00:00Z" }, repoName: "remynd", existing: done, now });
  assert.equal(e.action, "noop");
});

test("review fixes: card linked to a different PR only gets empty fields filled", () => {
  const other = page({ "Story Points": { number: null }, "Status": { status: { name: "In progress" } }, "Link": { url: "https://github.com/move37-com/remynd/pull/999" }, "Week": { select: { name: "Dec 18-24" } } });
  const plan = planSync({ pr: { ...basePr, state: "closed", merged: true, merged_at: "2026-12-18T20:00:00Z", body: "Story Points: 8" }, repoName: "remynd", existing: other, now });
  assert.equal(plan.properties["Status"], undefined);
  assert.equal(plan.properties["Done on"], undefined);
  assert.equal(plan.properties["Story Points"].number, 2);
  assert.equal(plan.properties["Link"], undefined);
});

test("data source parent is recognised", async () => {
  const { isTasksPage, DATA_SOURCE_ID } = await import("./notion-task-sync.mjs");
  assert.equal(isTasksPage({ parent: { type: "data_source_id", data_source_id: DATA_SOURCE_ID }, properties: {} }), true);
  assert.equal(isTasksPage({ parent: { database_id: "00000000000000000000000000000000" }, properties: {} }), false);
});
