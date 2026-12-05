import * as fs from "node:fs/promises";
import * as path from "node:path";
import * as os from "node:os";
import { log } from "../utils/logger.js";

const PERSONAS_DIR =
  process.env.PERSONAS_DIR || path.join(os.homedir(), ".claude", "personas");

const TEAMS_FILE = "teams.json";

export interface PersonaInfo {
  username: string;
  displayName: string;
  team: string;
  content: string;
  filePath: string;
}

export interface TeamConfig {
  name: string;
  description: string;
  personas: string[];
}

interface PersonaCache {
  content: string;
  mtime: number;
}

const cache = new Map<string, PersonaCache>();

let teamsConfig: TeamConfig[] | null = null;

export async function loadTeams(): Promise<TeamConfig[]> {
  if (teamsConfig) return teamsConfig;

  const teamsPath = path.join(PERSONAS_DIR, TEAMS_FILE);
  try {
    const raw = await fs.readFile(teamsPath, "utf-8");
    teamsConfig = JSON.parse(raw) as TeamConfig[];
  } catch {
    teamsConfig = [
      {
        name: "default",
        description: "All personas",
        personas: await listPersonaUsernames(),
      },
    ];
  }
  return teamsConfig;
}

function getTeamForPersona(username: string, teams: TeamConfig[]): string {
  for (const team of teams) {
    if (team.personas.includes(username)) return team.name;
  }
  return "default";
}

export async function listPersonaUsernames(): Promise<string[]> {
  const entries = await fs.readdir(PERSONAS_DIR, { withFileTypes: true });
  const usernames: string[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const personaPath = path.join(PERSONAS_DIR, entry.name, "persona.md");
    try {
      await fs.access(personaPath);
      usernames.push(entry.name);
    } catch {
      // no persona.md — skip
    }
  }
  return usernames;
}

export async function loadPersona(username: string): Promise<PersonaInfo> {
  const filePath = path.join(PERSONAS_DIR, username, "persona.md");
  const stat = await fs.stat(filePath);

  const cached = cache.get(username);
  if (cached && cached.mtime === stat.mtimeMs) {
    const teams = await loadTeams();
    return {
      username,
      displayName: extractDisplayName(cached.content, username),
      team: getTeamForPersona(username, teams),
      content: cached.content,
      filePath,
    };
  }

  const content = await fs.readFile(filePath, "utf-8");
  cache.set(username, { content, mtime: stat.mtimeMs });
  log("info", `Loaded persona: ${username} (${content.length} chars)`);

  const teams = await loadTeams();
  return {
    username,
    displayName: extractDisplayName(content, username),
    team: getTeamForPersona(username, teams),
    content,
    filePath,
  };
}

export async function loadPersonas(
  usernames?: string[],
): Promise<PersonaInfo[]> {
  const all = usernames ?? (await listPersonaUsernames());
  return Promise.all(all.map(loadPersona));
}

export async function loadPersonasByTeam(
  teamName: string,
): Promise<PersonaInfo[]> {
  const teams = await loadTeams();
  const team = teams.find(
    (t) => t.name.toLowerCase() === teamName.toLowerCase(),
  );
  if (!team) throw new Error(`Team "${teamName}" not found. Available: ${teams.map(t => t.name).join(", ")}`);
  return loadPersonas(team.personas);
}

export async function getPersonaSummaries(): Promise<
  Array<{
    username: string;
    displayName: string;
    team: string;
    sizeBytes: number;
  }>
> {
  const usernames = await listPersonaUsernames();
  const teams = await loadTeams();
  const summaries = [];

  for (const username of usernames) {
    const filePath = path.join(PERSONAS_DIR, username, "persona.md");
    const stat = await fs.stat(filePath);
    const content = await fs.readFile(filePath, "utf-8");
    summaries.push({
      username,
      displayName: extractDisplayName(content, username),
      team: getTeamForPersona(username, teams),
      sizeBytes: stat.size,
    });
  }
  return summaries;
}

function extractDisplayName(content: string, fallback: string): string {
  const match = content.match(/^#\s+\S+\s*(?:\(([^)]+)\))?/m);
  if (match?.[1]) return match[1];
  const match2 = content.match(/^#\s+(\S+)/m);
  if (match2?.[1]) return match2[1];
  return fallback;
}
