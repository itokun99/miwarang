import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { MiwarangConfig } from "../config.ts";
import { validateDraft, type Draft } from "./model.ts";

export type SaveResult =
  | { ok: true; path: string; backedUp: boolean }
  | { ok: false; error: string };

export async function saveDraft(
  draft: Draft,
  path: string,
  state: { backedUp: boolean },
): Promise<SaveResult> {
  const validation = validateDraft(draft);
  if (!validation.ok) return { ok: false, error: validation.message };

  let backedUp = false;
  if (!state.backedUp) {
    try {
      const previous = await readFile(path, "utf8");
      await writeFile(`${path}.bak`, previous, "utf8");
      backedUp = true;
      state.backedUp = true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        return { ok: false, error: `backup failed: ${(error as Error).message}` };
      }
    }
  }

  const dir = dirname(path);
  await mkdir(dir, { recursive: true });
  const temp = join(dir, `.${Date.now()}.config.tmp`);
  try {
    await writeFile(temp, `${JSON.stringify(draft satisfies MiwarangConfig, null, 2)}\n`, "utf8");
    await rename(temp, path);
  } catch (error) {
    return { ok: false, error: `write failed: ${(error as Error).message}` };
  }
  return { ok: true, path, backedUp };
}

export async function loadDisk(path: string): Promise<MiwarangConfig | undefined> {
  try {
    return JSON.parse(await readFile(path, "utf8")) as MiwarangConfig;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}
