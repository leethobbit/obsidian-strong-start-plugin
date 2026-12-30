import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Saving goes through a handful of functions that change the note as it is on
// disk (AGENTS.md, "Architecture rules"). A panel that calls the vault directly is how notes
// got overwritten from stale copies, so new callers have to be added here.

const root = join(__dirname, "..");
const sources = ["main.ts", ...readdirSync(join(root, "src"), { recursive: true }).map((file) => `src/${String(file).replace(/\\/g, "/")}`)]
	.filter((file) => file.endsWith(".ts"))
	.map((file) => ({ file, code: readFileSync(join(root, file), "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "") }));

const callers = (pattern: RegExp): string[] => sources.filter(({ code }) => pattern.test(code)).map(({ file }) => file).sort();

describe("write paths", () => {
	it("only lib/frontmatter.ts touches frontmatter", () => {
		expect(callers(/processFrontMatter\(/)).toEqual(["src/lib/frontmatter.ts"]);
	});

	it("only the section helper and the editor of tables and generators touch note text", () => {
		expect(callers(/\.(process|modify|append)\(/)).toEqual(["src/lib/note-sections.ts", "src/views/tables/entries-modal.ts"]);
	});

	it("notes are renamed by the one function that keeps them in their campaign", () => {
		// campaign-actions.ts: a campaign's folder, as part of that function's work.
		expect(callers(/\.renameFile\(/)).toEqual(["src/campaigns/campaign-actions.ts", "src/campaigns/campaign-link.ts"]);
	});

	it("notes with plugin data are created in one write", () => {
		// The generators also save results as plain notes.
		expect(callers(/vault\.create\(/)).toEqual(["src/generators/insert.ts", "src/lib/frontmatter.ts"]);
	});
});
