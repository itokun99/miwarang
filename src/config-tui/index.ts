import { join } from "node:path";
import { homedir } from "node:os";
import { validateConfig } from "../config.ts";
import { loadDisk } from "./save.ts";

export function configPath(): string {
  return process.env.MIWARANG_CONFIG ?? join(process.env.MIWARANG_HOME ?? homedir(), ".config", "miwarang", "config.json");
}

export type CliOptions = { check: boolean; json: boolean; edit: boolean };

export function parseOptions(argv: string[]): CliOptions {
  return {
    check: argv.includes("--check"),
    json: argv.includes("--json"),
    edit: argv.includes("--edit"),
  };
}

export async function runConfigCommand(argv: string[], deps: { load: typeof loadDisk; isTTY?: boolean } = { load: loadDisk }): Promise<number> {
  const path = configPath();
  const opts = parseOptions(argv);
  const onDisk = await deps.load(path);

  if (opts.edit) {
    const { openEditorFor } = await import("./app.tsx");
    openEditorFor(path);
    const after = await deps.load(path);
    if (!after) {
      console.error(`No config at ${path} after editing.`);
      return 1;
    }
    try {
      validateConfig(after);
      console.log(`Config valid: ${path}`);
      return 0;
    } catch (error) {
      console.error((error as Error).message);
      return 1;
    }
  }

  const isTTY = deps.isTTY ?? Boolean(process.stdin.isTTY && process.stdout.isTTY);

  if (opts.check || opts.json || !isTTY) {
    if (!onDisk) {
      console.error(`Miwarang config not found at ${path}. Run \`miwarang init\` first.`);
      return 1;
    }
    if (opts.json) {
      console.log(JSON.stringify(onDisk, null, 2));
      return 0;
    }
    try {
      validateConfig(onDisk);
      console.log(`ok ${path}`);
      return 0;
    } catch (error) {
      console.error((error as Error).message);
      return 1;
    }
  }

  const { runConfigUi } = await import("./app.tsx");
  return runConfigUi(path);
}
