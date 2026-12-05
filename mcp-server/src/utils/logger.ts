export function log(level: "info" | "warn" | "error", message: string): void {
  process.stderr.write(`[RoundTable] [${level}] ${message}\n`);
}
