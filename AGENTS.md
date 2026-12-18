# Agent Guidelines

## Notion Task & Story Points Tracking

Every piece of work is tracked on the Notion **ReMynd Tasks** board: https://app.notion.com/p/42c1caf911dd48408045032dfa6a8394

- **Week** runs Friday to Thursday, US Eastern, labelled like `Dec 18-24` (Friday Dec 18 through Thursday Dec 24).
- **Story Points** use the Fibonacci scale:

| Points | Use for |
| --- | --- |
| 1 | Trivial fix, config tweak, copy edit, or single-file minor patch (under ~30 lines / ~15 min) |
| 2 | Small scoped bugfix or tiny feature (1-3 files, straightforward) |
| 3 | Standard feature, meaningful bugfix, or multi-file refactor |
| 5 | Substantial feature, cross-layer change, integration, or complex bugfix |
| 8 | Major epic-level feature, architecture change, or multi-system overhaul (split anything bigger) |

- **If Notion is connected** (Notion MCP or API): before starting, search ReMynd Tasks for an existing card for this work so you don't create a duplicate. Create or update the card with `Assignee` (the person you work for), `Week`, `Status` (`In progress` while working, `In review` once the PR is up), `Priority`, and `Story Points`.
- **In every pull request description**, fill in these two lines so the GitHub → Notion sync updates the right card instead of creating a duplicate:
  - `Notion:` the URL of the existing ReMynd Tasks card, or `new` if there isn't one
  - `Story Points:` one of 1, 2, 3, 5 or 8
- **Draft PR on first push:** as soon as you make your first push on a feature or fix branch, open a **Draft PR** right away (with `Story Points:` and `Notion:` filled in if a card already exists) so the task immediately appears as `In progress` in ReMynd Tasks; mark it ready for review when done. Skip Draft PRs for throwaway experiments.
- The sync workflow (`.github/workflows/notion-task-sync.yml`) matches a card by the `Notion:` link first, then by a card whose `Link` is the PR URL, and otherwise creates one. It never overwrites Story Points already set on a card unless the PR description gives `Story Points:`.
