import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import {
  loadPersonas,
  loadPersonasByTeam,
  getPersonaSummaries,
  loadPersona,
  loadTeams,
} from "./personas/loader.js";
import {
  getPrDiff,
  getFileDiff,
  detectLanguage,
  detectTestFramework,
} from "./utils/git.js";
import { buildRound1Prompt, buildRound2Prompt, buildSynthesisPrompt } from "./prompts.js";
import { log } from "./utils/logger.js";

const server = new McpServer({
  name: "RoundTable",
  version: "2.0.0",
});

// ─── Tool: list_personas ──────────────────────────────────────────────

server.tool(
  "list_personas",
  `List all available reviewer personas and teams. Call this to discover who is available before running a review. Returns persona names, teams, and sizes.`,
  {},
  async () => {
    const [summaries, teams] = await Promise.all([
      getPersonaSummaries(),
      loadTeams(),
    ]);

    const teamsBlock = teams
      .map(
        (t) =>
          `### ${t.name}\n${t.description}\nPersonas: ${t.personas.join(", ")}`,
      )
      .join("\n\n");

    const personasBlock = summaries
      .map(
        (p) =>
          `- **${p.username}** (${p.displayName}) — team: ${p.team}, ${Math.round(p.sizeBytes / 1024)}KB`,
      )
      .join("\n");

    return {
      content: [
        {
          type: "text",
          text: `# Available Personas\n\n## Teams\n\n${teamsBlock}\n\n## Personas\n\n${personasBlock}`,
        },
      ],
    };
  },
);

// ─── Tool: get_persona ────────────────────────────────────────────────

server.tool(
  "get_persona",
  `Get the full system prompt content for a reviewer persona. Use this to load a persona before running a review as that persona.`,
  {
    username: z.string().describe("Persona username (e.g. example-reviewer)"),
  },
  async (args) => {
    const persona = await loadPersona(args.username);
    return {
      content: [
        {
          type: "text",
          text: `# Persona: ${persona.username} (${persona.displayName})\n**Team:** ${persona.team}\n**Size:** ${persona.content.length} chars\n\n---\n\n${persona.content}`,
        },
      ],
    };
  },
);

// ─── Tool: get_pr_diff ────────────────────────────────────────────────

server.tool(
  "get_pr_diff",
  `Fetch the diff for a GitHub PR using the gh CLI. Returns the unified diff text. Requires gh to be authenticated.`,
  {
    pr_number: z.number().describe("PR number"),
    repo: z.string().describe("owner/repo (e.g. your-org/your-repo)"),
  },
  async (args) => {
    const diff = await getPrDiff(args.pr_number, args.repo);
    if (!diff.trim()) {
      return { content: [{ type: "text", text: "PR has no diff." }] };
    }

    const language = detectLanguage(diff);
    const testFramework = detectTestFramework(diff);
    const stats = diffStats(diff);

    return {
      content: [
        {
          type: "text",
          text: `# PR #${args.pr_number} Diff\n**Repo:** ${args.repo}\n**Language:** ${language || "unknown"}\n**Test framework:** ${testFramework || "unknown"}\n**Files changed:** ${stats.files}\n**Lines:** +${stats.additions} -${stats.deletions}\n\n\`\`\`diff\n${diff}\n\`\`\``,
        },
      ],
    };
  },
);

// ─── Tool: get_file_diff ──────────────────────────────────────────────

server.tool(
  "get_file_diff",
  `Get the git diff for a specific file. Compares against a ref (default: HEAD) or shows staged changes.`,
  {
    file_path: z.string().describe("Path to the file"),
    ref: z
      .string()
      .optional()
      .default("HEAD")
      .describe("Git ref to compare against (default: HEAD)"),
  },
  async (args) => {
    const diff = await getFileDiff(args.file_path, args.ref);
    if (!diff.trim()) {
      return {
        content: [
          {
            type: "text",
            text: `No changes found for ${args.file_path} against ${args.ref}.`,
          },
        ],
      };
    }
    return {
      content: [{ type: "text", text: `\`\`\`diff\n${diff}\n\`\`\`` }],
    };
  },
);

// ─── Tool: load_review_context ────────────────────────────────────────

server.tool(
  "load_review_context",
  `Load everything needed for a round-table review: persona system prompts, diff, and orchestration instructions. Returns a self-contained package that any AI can execute. Use this as the main entry point for reviews.`,
  {
    pr_number: z.number().optional().describe("PR number (provide this OR diff)"),
    repo: z.string().optional().describe("owner/repo for PR diff fetching"),
    diff: z.string().optional().describe("Raw diff text (provide this OR pr_number)"),
    personas: z
      .array(z.string())
      .optional()
      .describe("Persona usernames. Omit for all."),
    team: z
      .string()
      .optional()
      .describe("Team name — loads only that team's personas. Overrides 'personas'."),
    fast: z
      .boolean()
      .optional()
      .default(false)
      .describe("If true, skip Round 2 cross-review instructions."),
  },
  async (args) => {
    // Resolve diff
    let diff: string;
    if (args.diff) {
      diff = args.diff;
    } else if (args.pr_number) {
      diff = await getPrDiff(args.pr_number, args.repo);
    } else {
      return {
        content: [
          { type: "text", text: "Provide either pr_number + repo, or diff." },
        ],
      };
    }

    if (!diff.trim()) {
      return { content: [{ type: "text", text: "Empty diff." }] };
    }

    // Load personas
    const personas = args.team
      ? await loadPersonasByTeam(args.team)
      : await loadPersonas(args.personas);

    const language = detectLanguage(diff);
    const testFramework = detectTestFramework(diff);
    const target = args.pr_number
      ? `PR #${args.pr_number} on ${args.repo || "unknown"}`
      : "provided diff";

    // Build the round-table package
    const personaBlocks = personas.map(
      (p) =>
        `<persona name="${p.username}" team="${p.team}">\n${p.content}\n</persona>`,
    );

    const round1 = buildRound1Prompt(personas, language, testFramework);
    const round2 = args.fast ? null : buildRound2Prompt(personas);
    const synthesis = buildSynthesisPrompt(personas, target);

    const sections = [
      `# Round-Table Review Context`,
      ``,
      `**Target:** ${target}`,
      `**Language:** ${language || "unknown"}`,
      `**Test framework:** ${testFramework || "unknown"}`,
      `**Reviewers:** ${personas.map((p) => `${p.username} (${p.team})`).join(", ")}`,
      `**Mode:** ${args.fast ? "fast (Round 1 only)" : "full (Round 1 + Round 2 cross-review)"}`,
      ``,
      `---`,
      ``,
      `## Personas`,
      ``,
      ...personaBlocks,
      ``,
      `## Diff`,
      ``,
      "```diff",
      diff,
      "```",
      ``,
      `---`,
      ``,
      `## Instructions`,
      ``,
      round1,
      ``,
      ...(round2 ? [`---`, ``, round2, ``] : []),
      `---`,
      ``,
      synthesis,
    ];

    return {
      content: [{ type: "text", text: sections.join("\n") }],
    };
  },
);

// ─── Helpers ──────────────────────────────────────────────────────────

function diffStats(diff: string): {
  files: number;
  additions: number;
  deletions: number;
} {
  const files = (diff.match(/^diff --git/gm) || []).length;
  const additions = (diff.match(/^\+[^+]/gm) || []).length;
  const deletions = (diff.match(/^-[^-]/gm) || []).length;
  return { files, additions, deletions };
}

// ─── Start ────────────────────────────────────────────────────────────

async function main() {
  log("info", "Starting RoundTable MCP server v2 (data-layer)...");
  const transport = new StdioServerTransport();
  await server.connect(transport);
  log("info", "Server connected via stdio");
}

main().catch((err) => {
  log("error", `Fatal: ${err}`);
  process.exit(1);
});
