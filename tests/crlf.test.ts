import { describe, expect, it } from "vitest";
import { parseFronts, renameFront } from "../src/campaigns/fronts";
import { buildSessionZeroGuide } from "../src/checklist/guide-export";
import { retuneStatBlock } from "../src/dnd5e/monster-markdown";
import { GENERAL_USE_MONSTERS } from "../src/content/monster-builder-presets";
import { stripFrontmatter } from "../src/lib/body-split";
import { replaceSection, sectionContent, parseSections } from "../src/lib/sections";
import { parseBulletSection, parseTaskBulletSection, setTaskDone, taskRef } from "../src/sessions/bullet-list";
import { buildPlayerRecap } from "../src/sessions/recap-export";
import { bringOverScenes, carryScenesContent } from "../src/sessions/scene-carryover";
import { buildSessionSheet } from "../src/sessions/session-sheet";
import type { SessionModel } from "../src/sessions/types";
import { parseUserTableBody } from "../src/tables/parse-user-table";

// Notes from Windows editors and some sync tools end their lines with \r\n.
// Everything that reads a note's text has to read the same from them.

const crlf = (text: string): string => text.replace(/\n/g, "\r\n");

const SESSION = [
	"## Strong start",
	"The bell rings.",
	"",
	"It *shouldn't*.",
	"",
	"## Scenes",
	"- [x] The mill",
	"    burned down",
	"",
	"    - twice",
	"- [ ] The bridge",
	"\t- a troll",
	"- The inn",
	"",
	"## Rewards",
	"- 120 gp",
	"- [[Nightculler]]",
	"",
	"## Notes",
	"```",
	"## not a heading",
	"```",
	"",
	"## Log",
	"- 19:12 They *ran*",
	"",
	"## Recap",
	"They won.",
	"Mostly.",
	"",
].join("\n");

const CAMPAIGN = [
	"## Campaign pitch",
	"Bells.",
	"",
	"## Six truths",
	"- Gods sleep",
	"- Iron sings",
	"",
	"## Fronts",
	"### The cult",
	"Wake the titan",
	"- [x] Tremors",
	"- [ ] Smoke",
	"**Doom:** Fire",
	"",
	"## House rules",
	"None.",
	"",
].join("\n");

const session: SessionModel = {
	path: "1.md",
	campaign: "[[Camp]]",
	session: 1,
	date: "2026-01-02",
	status: "played",
	stepsDone: [],
	secrets: [{ id: "s-1", text: "The mayor lies", revealed: true }],
	npcs: ["[[Ann]]"],
	locations: [],
	monsters: [],
};

/** Each reads something from a note's text. */
const READERS: Record<string, (text: string) => unknown> = {
	sections: (text) => parseSections(text).map(({ heading }) => [heading, sectionContent(text, heading)]),
	"bullet lists": (text) => parseBulletSection(sectionContent(text, "Rewards")),
	scenes: (text) => parseTaskBulletSection(sectionContent(text, "Scenes")),
	fronts: (text) => parseFronts(sectionContent(text, "Fronts")),
	"bullet tables": (text) => parseUserTableBody(text),
	"scenes to carry over": (text) => carryScenesContent(text),
	"scenes to bring over": (text) => bringOverScenes("- [ ] The inn", text),
	"session sheet": (text) => buildSessionSheet("Camp", session, text),
	"player recap": (text) => buildPlayerRecap("Camp", [{ session, body: text }]),
	"session zero guide": (text) => buildSessionZeroGuide({ campaignName: "Camp", campaignBody: text }),
	"text below the frontmatter": (text) => stripFrontmatter(`---\na: 1\n---\n${text}`).split(/\r?\n/),
};

describe("notes with Windows line endings", () => {
	for (const [name, read] of Object.entries(READERS)) {
		it(`read the same: ${name}`, () => {
			for (const note of [SESSION, CAMPAIGN]) {
				expect(read(crlf(note))).toEqual(read(note));
				expect(JSON.stringify(read(crlf(note))) ?? "").not.toContain("\\r");
			}
		});
	}

	it("read the same: die tables", () => {
		const table = "| d6 | Loot | |\n|---|---|---|\n| 1-5 | Nothing | |\n| 6 | Crown | cursed |\n";
		expect(parseUserTableBody(crlf(table))).toEqual(parseUserTableBody(table));
		expect(parseUserTableBody(crlf(table))).toHaveLength(2);
	});

	it("are changed the same, and keep their line endings", () => {
		const edits: [string, string, (section: string) => string | null][] = [
			[SESSION, "Scenes", (text) => setTaskDone(text, taskRef(parseTaskBulletSection(text).rows, 1), true)],
			[SESSION, "Strong start", () => "One\nTwo"],
			[CAMPAIGN, "Fronts", (text) => renameFront(text, { name: "The cult", index: 0 } as never, "The order")],
		];
		for (const [note, heading, change] of edits) {
			const apply = (text: string) => replaceSection(text, heading, change(sectionContent(text, heading)) ?? "FAILED");
			expect(apply(note)).not.toBe(note);
			expect(apply(note)).not.toContain("FAILED");
			expect(apply(crlf(note))).toBe(crlf(apply(note)));
		}
		const { build, body } = GENERAL_USE_MONSTERS[0];
		const tuned = { ...build, ac: 25, hp: 99 };
		expect(retuneStatBlock(crlf(body), build, tuned).text).toBe(crlf(retuneStatBlock(body, build, tuned).text));
	});
});
