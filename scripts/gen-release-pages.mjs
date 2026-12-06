#!/usr/bin/env node
import { readdirSync, readFileSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";

const repoRoot = join(import.meta.dirname, "..");
const sourceDir = join(repoRoot, "docs", "releases");
const targetDir = join(repoRoot, "website", "src", "releases");

const versionPattern = /^v(\d+)\.(\d+)\.(\d+)\.md$/;
const files = readdirSync(sourceDir).filter((f) => versionPattern.test(f));

const parseVersion = (file) => {
  const match = file.match(versionPattern);
  return match.slice(1, 4).map(Number);
};

const compare = (a, b) => {
  const [amaj, amin, apat] = parseVersion(a);
  const [bmaj, bmin, bpat] = parseVersion(b);
  return bmaj - amaj || bmin - amin || bpat - apat;
};

rmSync(targetDir, { recursive: true, force: true });
mkdirSync(targetDir, { recursive: true });

const versions = [...files].sort(compare);

for (const file of versions) {
  const version = file.replace(/\.md$/, "");
  const body = readFileSync(join(sourceDir, file), "utf8");
  const content = `---\ntitle: ${version}\n---\n\n${body}\n`;
  writeFileSync(join(targetDir, `${version}.md`), content);
}

const indexLines = versions.map((file) => {
  const version = file.replace(/\.md$/, "");
  return `- [${version}](${version})`;
});

writeFileSync(
  join(targetDir, "index.md"),
  `---\ntitle: Releases\n---\n\n# Releases\n\nEvery release note is generated verbatim from \`docs/releases/\` in the repository; GitHub release bodies are the same files.\n\n${indexLines.join("\n")}\n`
);

console.log(`generated ${versions.length} release pages in website/src/releases`);
