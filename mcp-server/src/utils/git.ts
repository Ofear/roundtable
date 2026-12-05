import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export async function getPrDiff(
  prNumber: number,
  repo?: string,
): Promise<string> {
  const args = ["pr", "diff", String(prNumber)];
  if (repo) args.push("--repo", repo);
  const { stdout } = await execFileAsync("gh", args, {
    maxBuffer: 10 * 1024 * 1024,
  });
  return stdout;
}

export async function getFileDiff(
  filePath: string,
  ref: string = "HEAD",
): Promise<string> {
  try {
    const { stdout } = await execFileAsync(
      "git",
      ["diff", ref, "--", filePath],
      { maxBuffer: 10 * 1024 * 1024 },
    );
    if (stdout.trim()) return stdout;
  } catch {
    // fall through to staged diff
  }
  const { stdout } = await execFileAsync(
    "git",
    ["diff", "--cached", "--", filePath],
    { maxBuffer: 10 * 1024 * 1024 },
  );
  return stdout;
}

export async function getStagedDiff(): Promise<string> {
  const { stdout } = await execFileAsync("git", ["diff", "--cached"], {
    maxBuffer: 10 * 1024 * 1024,
  });
  return stdout;
}

export function detectLanguage(diff: string): string | undefined {
  if (diff.includes(".scala") || diff.includes(".sc")) return "Scala";
  if (diff.includes(".ts") || diff.includes(".tsx")) return "TypeScript";
  if (diff.includes(".java")) return "Java";
  if (diff.includes(".py")) return "Python";
  if (diff.includes(".go")) return "Go";
  if (diff.includes(".rs")) return "Rust";
  if (diff.includes(".js") || diff.includes(".jsx")) return "JavaScript";
  if (diff.includes(".proto")) return "Protobuf";
  return undefined;
}

export function detectTestFramework(diff: string): string | undefined {
  if (diff.includes("SpecWithJUnit") || diff.includes("specs2"))
    return "specs2";
  if (diff.includes("@Test") || diff.includes("JUnit")) return "JUnit";
  if (diff.includes("describe(") || diff.includes("it(")) return "Jest";
  if (diff.includes("pytest") || diff.includes("def test_")) return "pytest";
  return undefined;
}
