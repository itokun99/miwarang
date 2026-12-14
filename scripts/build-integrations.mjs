// Rebuilds the three host-integration bundles from their TypeScript entries.
// dist/ is checked in; run this whenever shared src/ or an integration entry changes.
import { spawnSync } from "node:child_process";

const BUNDLES = [
  { entry: "integrations/opencode-plugin/index.ts", out: "integrations/opencode-plugin/dist/index.js", external: ["@opencode/plugin"] },
  { entry: "integrations/pi-extension/miwarang.ts", out: "integrations/pi-extension/dist/miwarang.js", external: [] },
  { entry: "integrations/omp-extension/miwarang.ts", out: "integrations/omp-extension/dist/miwarang.js", external: [] },
];

const root = new URL("..", import.meta.url).pathname;

for (const { entry, out, external } of BUNDLES) {
  const args = ["build", entry, "--target=node", "--format=esm", "--outfile", out];
  for (const name of external) args.push("--external", name);
  const result = spawnSync("bun", args, {
    cwd: root,
    encoding: "utf8",
  });
  if (result.status !== 0) {
    console.error(`build failed for ${out}`);
    console.error(result.stderr);
    process.exit(1);
  }
  console.log(`built ${out}`);
}
