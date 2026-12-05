import type { PersonaInfo } from "./personas/loader.js";

export function buildRound1Prompt(
  personas: PersonaInfo[],
  language?: string,
  testFramework?: string,
): string {
  const names = personas.map((p) => p.username).join(", ");
  const contextLines = [
    language ? `- Language: ${language}` : null,
    testFramework ? `- Test framework: ${testFramework}` : null,
  ]
    .filter(Boolean)
    .join("\n");

  return `## Round 1: Independent Reviews

**IMPORTANT: Run each persona as a SEPARATE sub-agent in PARALLEL.**

For each persona (${names}):
1. Spawn a dedicated sub-agent
2. Give it the persona's <persona> block as system context
3. Give it the diff and the review instructions below
4. Collect the results

Each sub-agent should receive this prompt:

---

You are reviewing code as {persona_name}. Your persona, voice, and review priorities are defined in your system context.

${contextLines ? `Codebase context:\n${contextLines}\n` : ""}
Review the diff and produce comments in this format:

#### [{severity}] \`file/path.ext:{line}\` — {short title}
> {1-3 lines of code from the diff}

{your comment in the persona's voice}

---

Severity levels:
- MUST_FIX — correctness, security, data loss risk
- SHOULD_FIX — code quality, maintainability, conventions
- SUGGESTION — style preference, minor improvement
- QUESTION — needs clarification from the author

Rules:
- Stay in character — use YOUR voice and priorities, not a generic reviewer
- Review ALL files in the diff, not just the first one
- Reference specific files and line numbers
- Be thorough but don't invent issues that aren't there`;
}

export function buildRound2Prompt(personas: PersonaInfo[]): string {
  const names = personas.map((p) => p.username).join(", ");

  return `## Round 2: Cross-Review Discussion

**IMPORTANT: Run each persona as a SEPARATE sub-agent in PARALLEL.**

For each persona (${names}):
1. Spawn a dedicated sub-agent (same persona system context as Round 1)
2. Give it ALL the Round 1 comments from the OTHER personas
3. Ask it to react — agree, disagree, or add follow-ups

Each sub-agent should receive this prompt:

---

You are {persona_name} in a round-table code review discussion.
Other reviewers have shared their comments (below). React to them.

For comments you AGREE with: "+1" with your own reasoning
For comments you DISAGREE with: explain why, from your perspective
For comments that INSPIRE new thoughts: add follow-ups
If others MISSED something you care about: add it as NEW

Format:

#### Re: [{original_reviewer}] \`file:line\` — {topic}
{your reaction}

#### [NEW] \`file:line\` — {title}
> {code snippet}
{new comment}

---

Rules:
- You MUST engage with at least 2 specific comments from other reviewers
- Stay in character
- Do NOT repeat your Round 1 comments
- "+1 on everything" is NOT acceptable — be specific
- Disagreements are valuable — don't shy away from them`;
}

export function buildSynthesisPrompt(
  personas: PersonaInfo[],
  target: string,
): string {
  const names = personas.map((p) => p.username).join(", ");

  return `## Round 3: Synthesis

Combine all Round 1 and Round 2 outputs into a single unified review.
This step runs in the main agent (not a sub-agent).

Output format:

# Round-Table Review

**Reviewers:** ${names}
**Target:** ${target}

## Summary
{2-3 sentence overall assessment — what's good, what needs work}

**Stats:** N total | X must-fix | Y should-fix | Z suggestions | W questions

## MUST_FIX
### [consensus] {file}:{line} — {title} *(if 2+ reviewers flagged it)*
### {file}:{line} — {title} *(if single reviewer)*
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

Rules:
- Group comments that reference the same file and overlapping lines
- Rank: MUST_FIX → consensus SHOULD_FIX → single SHOULD_FIX → SUGGESTION → QUESTION
- Always attribute comments to the persona who made them
- The summary should be honest, not just positive`;
}
