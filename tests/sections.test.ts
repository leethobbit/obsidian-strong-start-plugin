import { describe, expect, it } from "vitest";
import {
	buildScaffold,
	healSections,
	MANAGED_HEADINGS,
	parseSections,
	removeSection,
	replaceSection,
	sectionContent,
} from "../src/lib/sections";
import { createRng } from "../src/lib/rng";
import { campaignBodyScaffold } from "../src/campaigns/campaign-schema";
import { sessionZeroBodyScaffold } from "../src/checklist/session-zero-schema";
import { MONSTER_NOTES_HEADING, MONSTER_STAT_BLOCK_HEADING } from "../src/dnd5e/monster-markdown";
import { sessionBodyScaffold } from "../src/sessions/session-schema";
import { STEPS } from "../src/sessions/steps";

const SCAFFOLD = "## Campaign pitch\n\n## Six truths\n\n## Fronts\n\n## House rules\n";

describe("parseSections", () => {
	it("finds every H2 section in order", () => {
		const sections = parseSections(SCAFFOLD);
		expect(sections.map((s) => s.heading)).toEqual(["Campaign pitch", "Six truths", "Fronts", "House rules"]);
	});

	it("ignores H3+ headings", () => {
		const body = "## Fronts\n\n### The Veiled Hand\ngoal line\n\n## House rules\n";
		const sections = parseSections(body);
		expect(sections.map((s) => s.heading)).toEqual(["Fronts", "House rules"]);
		expect(sections[0].content).toContain("### The Veiled Hand");
	});

	it("captures content exactly between headings", () => {
		const body = "## Pitch\nA doomed city.\n\n## Truths\n- one\n";
		const sections = parseSections(body);
		expect(sections[0].content).toBe("A doomed city.\n\n");
		expect(sections[1].content).toBe("- one\n");
	});

	it("returns nothing for a body with no managed headings", () => {
		expect(parseSections("just some prose")).toEqual([]);
	});

	it("ignores a heading-like line inside a backtick fence", () => {
		const body = "## Fronts\n```\n## Fake\n```\ngoal line\n\n## House rules\n";
		const sections = parseSections(body);
		expect(sections.map((s) => s.heading)).toEqual(["Fronts", "House rules"]);
	});

	it("ignores a heading-like line inside a tilde fence", () => {
		const body = "## Fronts\n~~~\n## Fake\n~~~\ngoal line\n\n## House rules\n";
		const sections = parseSections(body);
		expect(sections.map((s) => s.heading)).toEqual(["Fronts", "House rules"]);
	});

	it("does not let an unclosed fence hide the headings after it", () => {
		const body = "## Strong start\n```\nhalf-typed\n\n## Scenes\n- one\n\n## Notes\nkeep\n";
		expect(parseSections(body).map((s) => s.heading)).toEqual(["Strong start", "Scenes", "Notes"]);
	});

	it("does not pair an unclosed fence with a fence in a later section", () => {
		const body = "## Strong start\n```\nhalf-typed\n\n## Scenes\n- one\n\n## Notes\n```\ncode\n```\nkeep\n";
		expect(parseSections(body).map((s) => s.heading)).toEqual(["Strong start", "Scenes", "Notes"]);
		const withInfo = "## Strong start\n```\nhalf-typed\n\n## Scenes\n- one\n\n## Notes\n```js\ncode\n```\nkeep\n";
		expect(parseSections(withInfo).map((s) => s.heading)).toEqual(["Strong start", "Scenes", "Notes"]);
	});

	it("keeps a fenced sample of a managed heading hidden when the real section exists elsewhere", () => {
		const body = "## Notes\n```\n## Log\n- sample\n```\n\n## Log\n- 19:00 real\n";
		expect(parseSections(body).map((s) => s.heading)).toEqual(["Notes", "Log"]);
		expect(sectionContent(body, "Log")).toBe("- 19:00 real");
	});

	it("keeps a fenced sample of a section this note doesn't have yet", () => {
		// "Recap" is only added by End session, so its absence says nothing.
		const body = "## Strong start\nGo\n\n## Notes\nDraft:\n```\n## Recap\nLast time...\n```\nGive Bo the sword.\n\n## Log\n- 19:00 start\n";
		expect(parseSections(body).map((s) => s.heading)).toEqual(["Strong start", "Notes", "Log"]);
		expect(sectionContent(body, "Notes")).toContain("Give Bo the sword.");
		expect(replaceSection(body, "Recap", "The mill burned.")).toBe(`${body}\n## Recap\nThe mill burned.\n`);
	});

	it("keeps a fenced sample of another kind of note", () => {
		const body = "## Fronts\n\n## House rules\nLog each session like this:\n```\n## Recap\nx\n## Notes\ny\n```\nNo flanking.\n";
		expect(parseSections(body).map((s) => s.heading)).toEqual(["Fronts", "House rules"]);
		expect(replaceSection(body, "Fronts", "### Cult")).toContain("## Notes\ny\n```\nNo flanking.\n");
	});

	it("keeps a fenced stat block, though a session and a monster note both have Notes", () => {
		const body = "## Strong start\n\n## Scenes\n\n## Rewards\n\n## Notes\nMill ogre:\n```\n## Stat block\nAC 11\n```\nHe is afraid of bells.\n\n## Log\n";
		expect(sectionContent(body, "Notes")).toBe("Mill ogre:\n```\n## Stat block\nAC 11\n```\nHe is afraid of bells.");
	});

	it("keeps a fenced heading that is out of place, even if the note lacks that section", () => {
		const body = "## Strong start\nRead the letter:\n```\n## Notes\nburn after reading\n```\nThen the bell rings.\n\n## Scenes\n- [ ] a\n\n## Log\n";
		expect(parseSections(body).map((s) => s.heading)).toEqual(["Strong start", "Scenes", "Log"]);
		expect(replaceSection(body, "Notes", "Jo owes 5 gp")).toBe(`${body}\n## Notes\nJo owes 5 gp\n`);
	});

	it("does not pair two stray openers in different sections", () => {
		const body = "## Strong start\n```\nhalf\n\n## Scenes\n- one\n\n## Rewards\n\n## Notes\n```\nmore\n\n## Log\n";
		expect(parseSections(body).map((s) => s.heading)).toEqual(["Strong start", "Scenes", "Rewards", "Notes", "Log"]);
	});

	it("reads a fence that opens on a list line", () => {
		const list = "- ```\n  The door hums.\n  ```\n1. ~~~ text\n   left open";
		const body = `## Log\n\n## Notes\nDraft:\n\`\`\`\n## Recap\nLast time\n\`\`\`\nGive Bo the sword.\n${list}\nBring dice.\n`;
		expect(parseSections(body).map((s) => s.heading)).toEqual(["Log", "Notes"]);
		// Nothing to close, and nothing below the item is swallowed.
		const saved = replaceSection("## Notes\n\n## Log\n- 19:00 start\n", "Notes", list);
		expect(saved).toBe(`## Notes\n${list}\n\n## Log\n- 19:00 start\n`);
	});

	it("still finds a recap behind a stray opener when the fences don't pair up", () => {
		for (const later of ["```\ncode\n```", "```js\ncode\n```"]) {
			const body = `## Log\n- 19:00 start\n\n## Notes\n\`\`\`\nhalf-typed\n\n## Recap\nWe won.\n${later}\n`;
			expect(parseSections(body).map((s) => s.heading)).toEqual(["Log", "Notes", "Recap"]);
		}
	});

	it("does not read an inline code span as a fence opener", () => {
		const body = "## Strong start\n```boom``` goes the door\n\n## Aside\ntext\n";
		expect(parseSections(body).map((s) => s.heading)).toEqual(["Strong start", "Aside"]);
	});

	it("does not close a fence on a line that carries an info string", () => {
		const body = "## Notes\n```\n```js\n## Fake\n```\nafter\n";
		expect(parseSections(body).map((s) => s.heading)).toEqual(["Notes"]);
	});

	it("still finds a real heading after a properly closed fence", () => {
		const body = "## Fronts\n```\ncode\n```\n\n## House rules\nno flanking\n";
		const sections = parseSections(body);
		expect(sections.map((s) => s.heading)).toEqual(["Fronts", "House rules"]);
	});

	it("treats an indented (<=3 space) fence opener as a fence", () => {
		const body = "## Fronts\n   ```\n## Fake\n   ```\n\n## House rules\n";
		const sections = parseSections(body);
		expect(sections.map((s) => s.heading)).toEqual(["Fronts", "House rules"]);
	});

	it("does not treat a 4-space-indented ``` as a fence opener", () => {
		const body = "## Fronts\n    ```\n## Real\ntext\n";
		const sections = parseSections(body);
		expect(sections.map((s) => s.heading)).toEqual(["Fronts", "Real"]);
	});
});

describe("replaceSection", () => {
	it("replaces one section's content, leaving everything else byte-for-byte identical", () => {
		const body = "## Pitch\nold pitch\n\n## Truths\n- one\n- two\n";
		const updated = replaceSection(body, "Pitch", "new pitch");
		expect(updated).toBe("## Pitch\nnew pitch\n\n## Truths\n- one\n- two\n");
	});

	it("matches heading names case-insensitively, preserving the original heading casing", () => {
		const body = "## campaign pitch\nold\n";
		const updated = replaceSection(body, "Campaign Pitch", "new");
		expect(updated).toBe("## campaign pitch\nnew\n");
	});

	it("tolerates reordered/user headings and only touches the target", () => {
		const body = "## House rules\nno flanking\n\n## Pitch\nold\n";
		const updated = replaceSection(body, "Pitch", "new");
		expect(updated).toBe("## House rules\nno flanking\n\n## Pitch\nnew\n");
	});

	it("appends the section at the end when the heading is missing", () => {
		const body = "## Pitch\nold\n";
		const updated = replaceSection(body, "Truths", "- one");
		expect(updated).toBe("## Pitch\nold\n\n## Truths\n- one\n");
	});

	it("creates the heading in an empty body", () => {
		expect(replaceSection("", "Pitch", "new")).toBe("## Pitch\nnew\n");
	});

	it("treats a fenced fake heading as section content, not a boundary — replacing spans past it to the real next section", () => {
		// The fence belongs to Pitch's content, so replacing Pitch replaces it
		// too; the win is that the span reaches the REAL next heading instead
		// of stopping at (or corrupting) the fenced `## Fake` line.
		const body = "## Pitch\nold\n```\n## Fake\n```\n\n## Truths\n- one\n";
		const updated = replaceSection(body, "Pitch", "new");
		expect(updated).toBe("## Pitch\nnew\n\n## Truths\n- one\n");
	});

	it("appends a new section rather than editing inside a fence when the target heading only exists fenced", () => {
		const body = "## Pitch\nold\n```\n## Fake\n```\n";
		const updated = replaceSection(body, "Fake", "x");
		expect(updated).toBe("## Pitch\nold\n```\n## Fake\n```\n\n## Fake\nx\n");
	});

	it("leaves a fence inside an untouched section's content byte-for-byte when replacing a different section", () => {
		const body = "## Pitch\nold\n\n## Truths\n```\n## Fake\ncode\n```\nkept\n";
		const updated = replaceSection(body, "Pitch", "new");
		expect(updated).toBe("## Pitch\nnew\n\n## Truths\n```\n## Fake\ncode\n```\nkept\n");
	});
});

describe("replaceSection never loses another section", () => {
	const SESSION = "## Strong start\n\n## Scenes\n- [ ] one\n\n## Rewards\n- gem\n\n## Log\n- 19:00 hi\n\n## Notes\nprivate\n";
	const others = (body: string, except: string) =>
		parseSections(body)
			.filter((s) => s.heading !== except)
			.map((s) => [s.heading, s.content.trim()]);

	it("keeps every later section when an unclosed fence is autosaved twice", () => {
		const once = replaceSection(SESSION, "Strong start", "Boom\n```\nhalf");
		const twice = replaceSection(once, "Strong start", "Boom\n```\nhalf-typed");
		expect(others(twice, "Strong start")).toEqual(others(SESSION, "Strong start"));
		expect(sectionContent(twice, "Strong start")).toBe("Boom\n```\nhalf-typed\n```");
	});

	it("closes the fence it was handed, matching the opener's length and character", () => {
		expect(replaceSection("", "Notes", "~~~~\ncode")).toBe("## Notes\n~~~~\ncode\n~~~~\n");
	});

	it("does not add a second section when a hand-written note already has an open fence", () => {
		let body = "## Strong start\n```\nopen\n\n## Log\n- 19:00 hi\n";
		for (const line of ["a", "b", "c"]) body = replaceSection(body, "Log", `${sectionContent(body, "Log")}\n- ${line}`);
		expect(parseSections(body).map((s) => s.heading)).toEqual(["Strong start", "Log"]);
		expect(sectionContent(body, "Log")).toBe("- 19:00 hi\n- a\n- b\n- c");
		expect(sectionContent(body, "Strong start")).toBe("```\nopen");
	});

	it("demotes a heading typed into prose instead of splitting the section on every save", () => {
		let body = SESSION;
		for (const typed of ["Act\n## Two\nfire", "Act\n## Two\nfire!", "Act\n## Two\nfire!!"]) {
			body = replaceSection(body, "Strong start", typed);
		}
		expect(sectionContent(body, "Strong start")).toBe("Act\n### Two\nfire!!");
		expect(others(body, "Strong start")).toEqual(others(SESSION, "Strong start"));
	});

	it("leaves an ordinary heading alone inside a fence, but never writes a managed one there", () => {
		const body = replaceSection(SESSION, "Notes", "```\n## Sample\n## Recap\n```");
		expect(sectionContent(body, "Notes")).toBe("```\n## Sample\n### Recap\n```");
		expect(others(body, "Notes")).toEqual(others(SESSION, "Notes"));
	});

	it("returns the very same text when nothing changed, including spacing it would not have written", () => {
		const body = "## Notes\nkeep   \n\n\n\n## Log\n- a\n";
		expect(replaceSection(body, "Notes", "keep")).toBe(body);
	});

	it("reads and writes a CRLF note without mixing line endings", () => {
		const body = "## Notes\r\none\r\ntwo\r\n\r\n## Log\r\n- a\r\n";
		expect(sectionContent(body, "Notes")).toBe("one\ntwo");
		expect(replaceSection(body, "Notes", "one\ntwo")).toBe(body);
		expect(replaceSection(body, "Notes", "one\nthree")).toBe("## Notes\r\none\r\nthree\r\n\r\n## Log\r\n- a\r\n");
	});

	it("holds for random notes and random edits", () => {
		const rng = createRng(1912);
		const pick = <T>(items: readonly T[]): T => items[Math.floor(rng() * items.length)];
		const LINES = ["prose", "```", "```js", "~~~", "````", "## Aside", "## Log", "## Recap", "- [ ] task", "", "   ```", "```x``` y", "##  ", "### sub"];
		const text = () => Array.from({ length: Math.floor(rng() * 7) }, () => pick(LINES)).join("\n");
		for (let run = 0; run < 800; run++) {
			let body = ["Strong start", "Scenes", "Rewards", "Log", "Notes"].map((h) => `## ${h}\nkeep ${h}\n`).join("\n");
			for (let edit = 0; edit < 5; edit++) {
				const heading = pick(["Strong start", "Scenes", "Notes", "Recap"]);
				const before = others(body, heading);
				const typed = text();
				body = replaceSection(body, heading, typed);
				expect(others(body, heading)).toEqual(before);
				const stored = sectionContent(body, heading);
				expect(replaceSection(body, heading, typed)).toBe(body);
				expect(replaceSection(body, heading, stored)).toBe(body);
			}
		}
	});
});

describe("MANAGED_HEADINGS", () => {
	it("covers every heading the plugin scaffolds or edits", () => {
		const used = [
			...parseSections(sessionBodyScaffold()),
			...parseSections(campaignBodyScaffold()),
			...parseSections(sessionZeroBodyScaffold()),
		].map((s) => s.heading);
		used.push(...STEPS.flatMap((step) => (step.sectionHeading ? [step.sectionHeading] : [])));
		used.push(MONSTER_STAT_BLOCK_HEADING, MONSTER_NOTES_HEADING, "Recap", "Stars and wishes", "Aspects", "Generator notes");
		expect(used.filter((heading) => !MANAGED_HEADINGS.includes(heading))).toEqual([]);
	});
});

describe("healSections", () => {
	it("appends only the managed headings that are missing, preserving existing content", () => {
		const body = "## Pitch\nold pitch\n";
		const healed = healSections(body, ["Pitch", "Truths", "Fronts"]);
		expect(healed).toBe("## Pitch\nold pitch\n\n## Truths\n\n## Fronts\n");
	});

	it("is a no-op when every required heading is already present", () => {
		const body = "## Pitch\nold\n\n## Truths\n- one\n";
		expect(healSections(body, ["Pitch", "Truths"])).toBe(body);
	});
});

describe("buildScaffold", () => {
	it("produces one empty section per heading", () => {
		const scaffold = buildScaffold(["Pitch", "Truths"]);
		expect(parseSections(scaffold).map((s) => s.heading)).toEqual(["Pitch", "Truths"]);
	});
});

describe("sectionContent", () => {
	it("returns one section's trimmed content", () => {
		const body = "## Strong start\nDrop them in the fight.\n\n## Scenes\n- one\n";
		expect(sectionContent(body, "Strong start")).toBe("Drop them in the fight.");
	});

	it("matches case-insensitively", () => {
		expect(sectionContent("## strong start\ntext\n", "Strong Start")).toBe("text");
	});

	it("returns an empty string when the heading is missing", () => {
		expect(sectionContent("## Other\ntext\n", "Strong start")).toBe("");
	});

	it("includes a fenced fake heading as part of the section's content", () => {
		const body = "## Strong start\nintro\n```\n## Fake\ncode\n```\noutro\n";
		expect(sectionContent(body, "Strong start")).toBe("intro\n```\n## Fake\ncode\n```\noutro");
	});
});

describe("removeSection", () => {
	it("removes the heading line and content, leaving neighbors byte-identical", () => {
		const body = "## Aspects\n- steamy\n- deep\n\n## History\nOld stone.\n";
		expect(removeSection(body, "Aspects")).toBe("## History\nOld stone.\n");
	});

	it("matches the heading case-insensitively", () => {
		const body = "intro\n\n## ASPECTS\n- one\n\n## Next\nkeep\n";
		expect(removeSection(body, "aspects")).toBe("intro\n\n## Next\nkeep\n");
	});

	it("removes a last section without touching prior content", () => {
		const body = "## Keep\ntext\n\n## Aspects\n- one\n";
		expect(removeSection(body, "Aspects")).toBe("## Keep\ntext\n\n");
	});

	it("no-ops when the heading is absent", () => {
		const body = "## Keep\ntext\n";
		expect(removeSection(body, "Aspects")).toBe(body);
	});
});
