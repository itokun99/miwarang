// Rebuilds the three host-integration bundles from their TypeScript entries.
// dist/ is checked in; run this whenever shared src/ or an integration entry changes.
import { spawnSync } from "node:child_process";

const BUNDLES = [
  { entry: "integrations/opencode-plugin/index.ts", out: "integrations/opencode-plugin/dist/index.js" },
  { entry: "integrations/pi-extension/miwarang.ts", out: "integrations/pi-extension/dist/miwarang.js" },
  { entry: "integrations/omp-extension/miwarang.ts", out: "integrations/omp-extension/dist/miwarang.js" },
];

const root = new URL("..", import.meta.url).pathname;

for (const { entry, out } of BUNDLES) {
  const result = spawnSync(
    "bun",
    ["build", entry, "--target=node", "--format=esm", "--outfile", out],
    { cwd: root, encoding: "utf8" },
  );
  if (result.status !== 0) {
    console.error(`build failed for ${out}`);
    console.error(result.stderr);
    process.exit(1);
  }
  console.log(`built ${out}`);
}
