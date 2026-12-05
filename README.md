# RoundTable

A code review by several AI reviewer personas at once: each one reviews the PR, they react to each other, and you get one ranked result.

## What it does

1. **Round 1:** each persona reviews the diff alone, in parallel (one subagent per persona).
2. **Round 2:** each persona reads the other personas' comments. It agrees, disagrees, or adds what they missed.
3. **Round 3:** one merged review. Comments on the same lines are grouped. Issues that 2+ reviewers flagged are marked "consensus". Disagreements are shown side by side. Order: MUST_FIX, SHOULD_FIX, SUGGESTION, QUESTION.

A persona is a `persona.md` file: a system prompt that describes how one reviewer writes and what they check. You can build personas from real review comments with the companion Persona Builder tool, or write them by hand.

## What is in this repo

| Folder | What |
|---|---|
| `skill/` | A Claude Code skill (`roundtable-review`). It runs the whole review in the agent. |
| `mcp-server/` | An MCP server (TypeScript). It gives any MCP client the personas, the diff and the round instructions in one package. |
| `examples/personas/` | A fake example persona and a `teams.json` to show the format. |

## Personas folder

```
~/.claude/personas/           # or set PERSONAS_DIR
  teams.json                  # optional: team name -> personas and repos
  example-reviewer/
    persona.md
```

`teams.json`:

```json
[{ "name": "team-a", "description": "...", "repos": ["your-org/your-repo"], "personas": ["example-reviewer"] }]
```

If a PR's repo is in a team's `repos`, the skill picks that team by default.

To try it with the example:

```bash
mkdir -p ~/.claude/personas
cp -r examples/personas/* ~/.claude/personas/
```

## Install the skill

```bash
mkdir -p ~/.claude/skills
cp -r skill ~/.claude/skills/roundtable-review
```

Then ask Claude Code, for example:

```
/roundtable-review https://github.com/your-org/your-repo/pull/123
/roundtable-review --team team-a --fast
/roundtable-review --personas example-reviewer staged
```

Needs the `gh` CLI (logged in) to read PR diffs.

## Install the MCP server

```bash
cd mcp-server
npm install
npm run build
claude mcp add roundtable -e PERSONAS_DIR="$HOME/.claude/personas" -- node "$PWD/dist/index.js"
```

Tools:

- `list_personas` — personas and teams
- `get_persona` — the full text of one persona
- `get_pr_diff` — a PR diff through `gh`
- `get_file_diff` — the git diff of one file
- `load_review_context` — the main entry: personas + diff + round 1/2/3 instructions in one package

The server does not call a model. It only prepares the data; your agent runs the rounds.

## Status

Personal tool. It was used on real PRs, but it has no automated tests. The language and test-framework detection is a simple text match.
