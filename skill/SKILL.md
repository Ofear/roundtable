---
name: roundtable-review
description: Multi-persona round-table code review. Runs reviewer personas (from a personas folder) as parallel subagents, has them cross-review each other's comments, then synthesizes a unified review. Use when the user asks for a roundtable / round-table review, a multi-persona review, a review "as the team", or names specific personas or teams from the personas folder.
---

# Round-Table Code Review

You are orchestrating a round-table code review using AI reviewer personas.

## Configuration

- **Personas directory:** `$PERSONAS_DIR` if set, else `~/.claude/personas/`
- Each subdirectory containing a `persona.md` is one reviewer; the directory name is the persona's username.
- `teams.json` in the personas directory maps team names → persona lists:
  `[{ "name": ..., "description": ..., "repos": ["owner/repo", ...], "personas": [...] }, ...]`

## Parse the request

Determine from the user's arguments:

- **Target** (one of):
  - PR URL → `gh pr diff <url>` (gh accepts full URLs directly — no need to extract number/repo)
  - PR number (+ `owner/repo` if given) → fetch with `gh pr diff <number> [--repo <owner/repo>]`
  - PR branch name → `gh pr diff <branch>`
  - File path → `git diff HEAD -- <path>`; if empty, try `git diff --cached -- <path>`
  - "staged" / "my changes" / no target → `git diff HEAD`; if empty, `git diff --cached`
  - Raw diff text → use as-is
- **Reviewers** (one of):
  - `--team <name>` or a team name mentioned → load that team's personas from `teams.json`
  - `--personas a,b,c` or names mentioned → load those
  - Otherwise, if the target repo (`owner/repo` from the PR, or `gh repo view --json nameWithOwner -q .nameWithOwner` for a local diff) is in a team's `repos` → load that team
  - Otherwise → load all personas, except teams whose `description` says they are not code reviewers
- **Mode:** `--fast` → skip Round 2 (cross-review). A single persona always skips Round 2.

If the diff is empty, say so and stop. Infer **language** and **test framework** from file extensions and content in the diff (e.g. `.scala` + `SpecWithJUnit` → Scala/specs2; `.ts` + `describe(` → TypeScript/Jest).

## Round 1 — Independent reviews (parallel subagents)

Spawn one subagent **per persona, all in parallel** (a single message with multiple Agent calls). Each subagent's prompt must contain: the full text of that persona's `persona.md`, the codebase context, the full diff, and these instructions:

---

You are reviewing code as {username}. Your persona, voice, and review priorities are defined in the persona text above. Stay in character — use YOUR voice and priorities, not a generic reviewer.

Codebase context:
- Language: {language}
- Test framework: {test framework}

Review the diff and produce comments in this format:

```
#### [{severity}] `file/path.ext:{line}` — {short title}
> {1-3 lines of code from the diff}

{your comment in the persona's voice}
```

Severity levels:
- MUST_FIX — correctness, security, data loss risk
- SHOULD_FIX — code quality, maintainability, conventions
- SUGGESTION — style preference, minor improvement
- QUESTION — needs clarification from the author

Rules:
- Review ALL files in the diff, not just the first one
- Reference specific files and line numbers
- Be thorough but don't invent issues that aren't there
- Your final message is raw data for synthesis, not a human-facing summary — return only the formatted comments

---

## Round 2 — Cross-review discussion (parallel subagents; skip if --fast or single persona)

Spawn another subagent **per persona, all in parallel**. Each gets: its own `persona.md` again, ALL Round 1 comments from the OTHER personas (labeled by reviewer), and these instructions:

---

You are {username} in a round-table code review discussion. Other reviewers have shared their comments (below). React to them.

- For comments you AGREE with: "+1" with your own reasoning
- For comments you DISAGREE with: explain why, from your perspective
- For comments that INSPIRE new thoughts: add follow-ups
- If others MISSED something you care about: add it as NEW

Format:

```
#### Re: [{original_reviewer}] `file:line` — {topic}
{your reaction}

#### [NEW] `file:line` — {title}
> {code snippet}
{new comment}
```

Rules:
- You MUST engage with at least 2 specific comments from other reviewers
- Stay in character
- Do NOT repeat your Round 1 comments
- "+1 on everything" is NOT acceptable — be specific
- Disagreements are valuable — don't shy away from them

---

## Round 3 — Synthesis (in the main agent, no subagent)

Combine all Round 1 and Round 2 outputs into a single unified review:

```markdown
# Round-Table Review

**Reviewers:** {usernames}
**Target:** {PR #N on owner/repo | file | staged changes}

## Summary
{2-3 sentence overall assessment — what's good, what needs work}

**Stats:** N total | X must-fix | Y should-fix | Z suggestions | W questions

## MUST_FIX
### [consensus] {file}:{line} — {title}   *(if 2+ reviewers flagged it)*
### {file}:{line} — {title}               *(if single reviewer)*
> {code snippet}

**[{reviewer}]** {comment}
**[{other_reviewer}]** {agreement or additional perspective}

## SHOULD_FIX
(same format, consensus items first)

## SUGGESTION
(same format)

## QUESTION
(same format)

## DISAGREEMENTS
### {file}:{line} — {topic}
**[{reviewer_a}]** {their position}
**[{reviewer_b}]** {their opposing position}
```

Rules:
- Group comments that reference the same file and overlapping lines
- Rank: MUST_FIX → consensus SHOULD_FIX → single SHOULD_FIX → SUGGESTION → QUESTION
- Always attribute comments to the persona who made them
- The summary should be honest, not just positive

## Tips

- Round 2 is what makes this a round-table instead of N concatenated reviews — personas must react to each other.
- If asked to "list personas", just read the personas directory and `teams.json` and present usernames, display names (first heading of each `persona.md`), and teams — no subagents needed.
