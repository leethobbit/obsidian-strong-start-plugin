import { describe, expect, it } from "vitest";
import { createRng } from "../src/lib/rng";
import {
	addFront,
	blankFront,
	frontFromWizardInput,
	nextPortent,
	nextPortents,
	parseFronts,
	removeFront,
	renameFront,
	renderFronts,
	setFrontLine,
	setFrontPortent,
	setPortentDone,
	storedFrontLine,
	toggleFrontPortent,
	togglePortentByText,
	type Front,
} from "../src/campaigns/fronts";

const TWO_FRONTS = [
	"### Thieves' guild",
	"Control every dock in the city",
	"- [ ] A warehouse burns under suspicious circumstances",
	"- [x] A councilor is caught with stolen goods",
	"- [ ] The guildmaster's mask is glimpsed at a murder scene",
	"**Doom:** The guild seizes the harbor watch outright.",
	"",
	"### Dark necromancer",
	"Raise an army from the old battlefield",
	"- [ ] Graves nearby are found disturbed",
	"- [ ] A village goes silent overnight",
	"- [ ] Refugees speak of the walking dead",
	"**Doom:** The dead outnumber the living for a mile around.",
].join("\n");

describe("parseFronts", () => {
	it("parses multiple fronts with goal/portents/doom", () => {
		const fronts = parseFronts(TWO_FRONTS);
		expect(fronts).toHaveLength(2);
		expect(fronts[0]).toEqual<Front>({
			name: "Thieves' guild",
			goal: "Control every dock in the city",
			portents: [
				{ text: "A warehouse burns under suspicious circumstances", done: false },
				{ text: "A councilor is caught with stolen goods", done: true },
				{ text: "The guildmaster's mask is glimpsed at a murder scene", done: false },
			],
			doom: "The guild seizes the harbor watch outright.",
			extra: [],
		});
		expect(fronts[1].name).toBe("Dark necromancer");
		expect(fronts[1].portents).toHaveLength(3);
	});

	it("tolerates a missing goal and missing doom line", () => {
		const fronts = parseFronts(["### Rival adventurers", "- [ ] They beat the party to a job"].join("\n"));
		expect(fronts).toHaveLength(1);
		expect(fronts[0].goal).toBe("");
		expect(fronts[0].doom).toBe("");
		expect(fronts[0].portents).toEqual([{ text: "They beat the party to a job", done: false }]);
	});

	it("preserves hand-added prose as `extra` lines", () => {
		const fronts = parseFronts(
			["### Mages' guild", "Monopolize arcane research", "Notes: they've gone quiet since session 3.", "- [ ] A rival school opens nearby"].join(
				"\n"
			)
		);
		expect(fronts[0].goal).toBe("Monopolize arcane research");
		expect(fronts[0].extra).toEqual(["Notes: they've gone quiet since session 3."]);
	});

	it("keeps the first doom line and preserves a hand-added second one as extra", () => {
		const fronts = parseFronts(
			["### Cult of the eclipse", "Blot out the sun", "**Doom:** Eternal night falls.", "**Doom:** The moon cracks."].join("\n")
		);
		expect(fronts[0].doom).toBe("Eternal night falls.");
		expect(fronts[0].extra).toEqual(["**Doom:** The moon cracks."]);
		// And a full render keeps both lines instead of dropping one.
		const rendered = renderFronts(fronts);
		expect(rendered).toContain("**Doom:** Eternal night falls.");
		expect(rendered).toContain("**Doom:** The moon cracks.");
		expect(parseFronts(rendered)).toEqual(fronts);
	});

	it("returns an empty array for an empty section", () => {
		expect(parseFronts("")).toEqual([]);
	});

	it("gives a front with no body content at all an empty goal/doom and no portents", () => {
		const fronts = parseFronts("### Undead prince");
		expect(fronts).toEqual<Front[]>([{ name: "Undead prince", goal: "", portents: [], doom: "", extra: [] }]);
	});
});

describe("renderFronts", () => {
	it("round-trips parse(render(fronts))", () => {
		const fronts = parseFronts(TWO_FRONTS);
		const rendered = renderFronts(fronts);
		expect(parseFronts(rendered)).toEqual(fronts);
	});

	it("omits the goal line when empty and the doom line when empty", () => {
		const front: Front = { name: "Rival adventurers", goal: "", portents: [], doom: "", extra: [] };
		expect(renderFronts([front])).toBe("### Rival adventurers");
	});

	it("drops empty-text portents", () => {
		const front: Front = {
			name: "Rival adventurers",
			goal: "",
			portents: [
				{ text: "Real portent", done: false },
				{ text: "  ", done: false },
			],
			doom: "",
			extra: [],
		};
		expect(renderFronts([front])).toBe("### Rival adventurers\n- [ ] Real portent");
	});

	it("joins multiple fronts with a blank line", () => {
		const a: Front = { name: "A", goal: "", portents: [], doom: "", extra: [] };
		const b: Front = { name: "B", goal: "", portents: [], doom: "", extra: [] };
		expect(renderFronts([a, b])).toBe("### A\n\n### B");
	});
});

describe("toggleFrontPortent", () => {
	it("flips exactly one portent's checkbox and leaves every other byte untouched", () => {
		const toggled = toggleFrontPortent(TWO_FRONTS, 0, 0);
		const lines = toggled.split("\n");
		expect(lines[2]).toBe("- [x] A warehouse burns under suspicious circumstances");
		// Every other line is byte-identical to the input.
		const original = TWO_FRONTS.split("\n");
		for (let i = 0; i < lines.length; i++) {
			if (i === 2) continue;
			expect(lines[i]).toBe(original[i]);
		}
	});

	it("un-checks an already-checked portent", () => {
		const toggled = toggleFrontPortent(TWO_FRONTS, 0, 1);
		expect(toggled.split("\n")[3]).toBe("- [ ] A councilor is caught with stolen goods");
	});

	it("targets the correct front by index, not just the first checkbox found", () => {
		const toggled = toggleFrontPortent(TWO_FRONTS, 1, 0);
		const lines = toggled.split("\n");
		expect(lines[9]).toBe("- [x] Graves nearby are found disturbed");
		// The first front's own portents are untouched.
		expect(lines[2]).toBe("- [ ] A warehouse burns under suspicious circumstances");
		expect(lines[3]).toBe("- [x] A councilor is caught with stolen goods");
	});

	it("preserves hand-added prose byte-for-byte when toggling", () => {
		const content = [
			"### Mages' guild",
			"Monopolize arcane research",
			"Notes: they've gone quiet since session 3.",
			"- [ ] A rival school opens nearby",
			"- [x] An apprentice defects with a forbidden tome",
		].join("\n");
		const toggled = toggleFrontPortent(content, 0, 0);
		expect(toggled).toBe(
			[
				"### Mages' guild",
				"Monopolize arcane research",
				"Notes: they've gone quiet since session 3.",
				"- [x] A rival school opens nearby",
				"- [x] An apprentice defects with a forbidden tome",
			].join("\n")
		);
	});

	it("no-ops when the indices don't resolve to a real checkbox", () => {
		expect(toggleFrontPortent(TWO_FRONTS, 5, 0)).toBe(TWO_FRONTS);
		expect(toggleFrontPortent(TWO_FRONTS, 0, 99)).toBe(TWO_FRONTS);
	});
});

describe("editing a hand-written Fronts section", () => {
	// Everything here that isn't a name, goal, portent or doom is text the
	// Foundation cards don't show. No edit may touch it.
	const HAND_WRITTEN = [
		"The two of them hate each other. See [[War council]].",
		"",
		"| Front | Clock |",
		"| --- | --- |",
		"",
		"### Cult",
		"",
		"Wake the drowned god",
		"* [ ] Bells under the lake",
		"    seen by [[Mirna]]",
		"- [x] The priest is gone",
		"> a quote about the priest",
		"**Doom:** The tide comes in",
		"",
		"Loose paragraph.",
		"",
		"### Guild",
		"Own the docks",
	].join("\n");
	const cult = { index: 0, name: "Cult" };
	const guild = { index: 1, name: "Guild" };
	const changedLines = (after: string | null) => {
		const was = HAND_WRITTEN.split("\n");
		const now = (after ?? "").split("\n");
		return { gone: was.filter((l) => !now.includes(l)), added: now.filter((l) => !was.includes(l)) };
	};

	it("changes only the line that was edited", () => {
		expect(changedLines(renameFront(HAND_WRITTEN, cult, "Deep cult"))).toEqual({ gone: ["### Cult"], added: ["### Deep cult"] });
		expect(changedLines(setFrontLine(HAND_WRITTEN, cult, "goal", "Wake the drowned god", "Sleep in"))).toEqual({ gone: ["Wake the drowned god"], added: ["Sleep in"] });
		expect(changedLines(setFrontLine(HAND_WRITTEN, cult, "doom", "The tide comes in", "Rain"))).toEqual({
			gone: ["**Doom:** The tide comes in"],
			added: ["**Doom:** Rain"],
		});
		expect(changedLines(setFrontPortent(HAND_WRITTEN, cult, 0, "Bells under the lake", "Bells at noon"))).toEqual({
			gone: ["* [ ] Bells under the lake"],
			added: ["* [ ] Bells at noon"],
		});
	});

	it("adds missing parts where the parser will read them back", () => {
		let section = setFrontLine(HAND_WRITTEN, guild, "doom", "", "Harbor falls") ?? "";
		section = setFrontPortent(section, guild, 0, "", "A warehouse burns") ?? "";
		section = setFrontPortent(section, guild, 1, "", "A clerk vanishes") ?? "";
		expect(parseFronts(section)[1]).toEqual({
			name: "Guild",
			goal: "Own the docks",
			portents: [
				{ text: "A warehouse burns", done: false },
				{ text: "A clerk vanishes", done: false },
			],
			doom: "Harbor falls",
			extra: [],
		});
		expect(changedLines(section).gone).toEqual([]);
	});

	it("clears a field by removing its line", () => {
		expect(changedLines(setFrontLine(HAND_WRITTEN, cult, "doom", "The tide comes in", " "))).toEqual({ gone: ["**Doom:** The tide comes in"], added: [] });
		expect(changedLines(setFrontPortent(HAND_WRITTEN, cult, 1, "The priest is gone", ""))).toEqual({
			gone: ["- [x] The priest is gone"],
			added: [],
		});
	});

	it("finds a front and a portent that moved since the card was drawn", () => {
		const shifted = HAND_WRITTEN.replace("### Cult", "### Newcomer\n- [ ] Bells under the lake\n\n### Cult");
		expect(parseFronts(setFrontLine(shifted, cult, "goal", "Wake the drowned god", "x") ?? "").map((f) => f.goal)).toEqual(["", "x", "Own the docks"]);
		const portents = parseFronts(setFrontPortent(shifted, cult, 1, "Bells under the lake", "Bells") ?? "")[1].portents;
		expect(portents.map((p) => p.text)).toEqual(["Bells", "The priest is gone"]);
		expect(parseFronts(togglePortentByText(shifted, cult, "Bells under the lake") ?? "")[1].portents[0].done).toBe(true);
	});

	it("reports a front that is gone instead of guessing", () => {
		const gone = { index: 0, name: "Nobody" };
		expect(renameFront(HAND_WRITTEN, gone, "x")).toBeNull();
		expect(setFrontLine(HAND_WRITTEN, gone, "goal", "", "x")).toBeNull();
		expect(setFrontPortent(HAND_WRITTEN, gone, 0, "", "x")).toBeNull();
		expect(removeFront(HAND_WRITTEN, gone)).toBeNull();
		expect(togglePortentByText(HAND_WRITTEN, cult, "No such portent")).toBeNull();
	});

	it("adds and removes a whole front without touching the rest", () => {
		const added = addFront(HAND_WRITTEN);
		expect(added.startsWith(HAND_WRITTEN)).toBe(true);
		expect(parseFronts(added).map((f) => f.name)).toEqual(["Cult", "Guild", "New front"]);
		expect(addFront("")).toBe("### New front");
		const removed = removeFront(HAND_WRITTEN, guild) ?? "";
		expect(HAND_WRITTEN.startsWith(removed)).toBe(true);
		expect(parseFronts(removed).map((f) => f.name)).toEqual(["Cult"]);
	});

	it("never takes another line for a goal or doom that was cleared", () => {
		const note = "### Cult\nWake the god\nMirna is their patron\n- [ ] Bells\n**Doom:** Flood\n**Doom:** The moon cracks";
		const ref = { index: 0, name: "Cult" };
		let section = setFrontLine(note, ref, "goal", "Wake the god", "") ?? "";
		section = setFrontLine(section, ref, "goal", "", "Drown the city") ?? "";
		section = setFrontLine(section, ref, "doom", "Flood", "") ?? "";
		section = setFrontLine(section, ref, "doom", "", "Fire") ?? "";
		expect(section).toBe("### Cult\nDrown the city\nMirna is their patron\n- [ ] Bells\n**Doom:** Fire\n**Doom:** The moon cracks");
	});

	it("keeps both versions of a goal that was also changed elsewhere", () => {
		const synced = "### Cult\nFrom the phone";
		expect(setFrontLine(synced, cult, "goal", "Wake the god", "From the desk")).toBe("### Cult\nFrom the desk\nFrom the phone");
	});

	it("says so when a line to clear was changed elsewhere, but not when it is gone already", () => {
		const synced = "### Cult\nFrom the phone\n- [ ] Bells, from the phone";
		expect(setFrontLine(synced, cult, "goal", "Wake the god", "")).toBeNull();
		expect(setFrontPortent(synced, cult, 0, "Bells", "")).toBeNull();
		expect(setFrontLine("### Cult", cult, "goal", "Wake the god", "")).toBe("### Cult");
		expect(setFrontLine("### Cult", cult, "doom", "Flood", "")).toBe("### Cult");
		expect(setFrontPortent("### Cult", cult, 0, "Bells", "")).toBe("### Cult");
	});

	it("puts a cleared portent back where it was, still ticked", () => {
		const cleared = setFrontPortent(TWO_FRONTS, { index: 0, name: "Thieves' guild" }, 1, "A councilor is caught with stolen goods", "") ?? "";
		const back = setFrontPortent(cleared, { index: 0, name: "Thieves' guild" }, 1, "", "A councilor flees", true) ?? "";
		expect(back).toBe(TWO_FRONTS.replace("A councilor is caught with stolen goods", "A councilor flees"));
	});

	it("never turns a goal into another kind of line", () => {
		for (const prefix of ["### ", "- [ ] ", "* [x] ", "**Doom:** ", "- [ ] ### "]) {
			const once = setFrontLine(HAND_WRITTEN, guild, "goal", "Own the docks", `${prefix}Own`) ?? "";
			const twice = setFrontLine(once, guild, "goal", storedFrontLine(`${prefix}Own`), `${prefix}Own it`) ?? "";
			expect(parseFronts(twice).map((f) => [f.name, f.goal, f.portents.length])).toEqual([
				["Cult", "Wake the drowned god", 2],
				["Guild", "Own it", 0],
			]);
			expect(twice.split("\n")).toHaveLength(HAND_WRITTEN.split("\n").length);
		}
	});

	it("keeps every other line through random typing, clearing and pausing", () => {
		const rng = createRng(7);
		const pick = <T>(items: readonly T[]): T => items[Math.floor(rng() * items.length)];
		const start = HAND_WRITTEN.replace("**Doom:** The tide comes in", "**Doom:** The tide comes in\n**Doom:** A second one");
		const others = ["Bells under the lake", "Wake the drowned god", "The tide comes in", "The priest is gone"];
		const kept = start.split("\n").filter((l) => !others.some((o) => l.includes(o)));
		for (let run = 0; run < 400; run++) {
			let section = start;
			let goal = "Wake the drowned god";
			let doom = "The tide comes in";
			const rows = ["Bells under the lake", "The priest is gone", ""];
			for (let step = 0; step < 8; step++) {
				const text = pick(["", "", `typed ${run}-${step}`, `- [ ] typed ${run}-${step}`, "### x", "**Doom:** y"]);
				const target = Math.floor(rng() * 5);
				if (target === 0) {
					section = setFrontLine(section, cult, "goal", goal, text) ?? "";
					goal = storedFrontLine(text);
				} else if (target === 1) {
					section = setFrontLine(section, cult, "doom", doom, text) ?? "";
					doom = storedFrontLine(text);
				} else {
					const row = target - 2;
					const index = rows.slice(0, row).filter((r) => r.length > 0).length;
					section = setFrontPortent(section, cult, index, rows[row], text) ?? "";
					rows[row] = text.trim();
				}
				const now = section.split("\n");
				expect(kept.filter((l) => !now.includes(l))).toEqual([]);
				const front = parseFronts(section)[0];
				if (goal.length > 0) expect(front.goal).toBe(goal);
				if (doom.length > 0) expect(front.doom).toBe(doom);
				expect(front.portents.map((p) => p.text)).toEqual(rows.filter((r) => r.length > 0));
				expect(now.length).toBe(
					start.split("\n").length - 4 + [goal, doom, ...rows].filter((r) => r.length > 0).length
				);
			}
		}
	});
});

describe("fronts of the same name", () => {
	const section = "### New front\nBurn the mill\n\n### New front\nWake the god\n\n### New front\nWake the god\n- [ ] A sign";
	const goals = (text: string | null): string[] | null => text === null ? null : parseFronts(text).map((front) => front.goal);

	it("finds one by its goal, wherever it is by now", () => {
		const ref = { index: 1, name: "New front", goal: "Burn the mill" };
		expect(goals(removeFront(section, ref))).toEqual(["Wake the god", "Wake the god"]);
		expect(parseFronts(renameFront(section, ref, "The baron") ?? "").map((front) => front.name)).toEqual(["The baron", "New front", "New front"]);
	});

	it("goes by its place between those with the same goal", () => {
		const left = removeFront(section, { index: 2, name: "New front", goal: "Wake the god" });
		expect(left).not.toContain("A sign");
		expect(goals(left)).toEqual(["Burn the mill", "Wake the god"]);
	});

	it("changes nothing if the one meant is gone", () => {
		expect(removeFront(section, { index: 1, name: "New front", goal: "Take the crown" })).toBeNull();
		expect(removeFront(section, { index: 0, name: "New front", goal: "Wake the god" })).toBeNull();
	});

	it("doesn't need the goal if there is only one of that name", () => {
		expect(goals(removeFront("### Cult\nNew goal", { index: 3, name: "Cult", goal: "Old goal" }))).toEqual([]);
	});
});

describe("frontFromWizardInput", () => {
	it("trims fields and drops empty portent slots", () => {
		const front = frontFromWizardInput({
			name: "  Dark necromancer  ",
			goal: " Raise an army ",
			portents: ["First sign", "  ", ""],
			doom: " The dead rise. ",
		});
		expect(front).toEqual<Front>({
			name: "Dark necromancer",
			goal: "Raise an army",
			portents: [{ text: "First sign", done: false }],
			doom: "The dead rise.",
			extra: [],
		});
	});
});

describe("blankFront", () => {
	it("is a fully empty front", () => {
		expect(blankFront()).toEqual<Front>({ name: "New front", goal: "", portents: [], doom: "", extra: [] });
	});
});

describe("nextPortent", () => {
	const next = (block: string) => nextPortent(parseFronts(`### Front\n${block}`)[0]);

	it("is the first portent that hasn't come true, whatever the order they were ticked in", () => {
		expect(next("- [ ] One\n- [x] Two\n- [ ] Three\n**Doom:** End")).toEqual({ text: "One", isDoom: false });
		expect(next("- [x] One\n- [ ] Two")).toEqual({ text: "Two", isDoom: false });
	});

	it("is the doom once they all have", () => {
		expect(next("- [x] One\n**Doom:** End")).toEqual({ text: "End", isDoom: true });
	});

	it("is nothing for a front without portents, or with nothing left", () => {
		expect(next("A goal\n**Doom:** End")).toBeNull();
		expect(next("- [x] One")).toBeNull();
		expect(next("- [ ] \n**Doom:** End")).toBeNull();
	});
});

describe("nextPortents and setPortentDone", () => {
	const section = "### Guild\n- [x] Fire\n- [ ] \n- [ ] Fire\n- [ ] Mask\n**Doom:** All.\n\n### Cult\n- [x] Bells\n**Doom:** Flood.\n\n### Guild\n- [ ] Mask";

	it("names the next one of each front, but no doom", () => {
		expect(nextPortents(section)).toEqual([
			{ front: { index: 0, name: "Guild" }, index: 2, text: "Fire" },
			{ front: { index: 2, name: "Guild" }, index: 0, text: "Mask" },
		]);
	});

	it("ticks that one, once, among others that read the same", () => {
		const [fire, mask] = nextPortents(section);
		const once = setPortentDone(section, fire, true) ?? "";
		expect(once).toBe(section.replace("- [ ] Fire", "- [x] Fire"));
		expect(setPortentDone(once, fire, true)).toBe(once);
		expect(setPortentDone(once, fire, false)).toBe(section);
		expect(setPortentDone(section, mask, true)).toBe(section.replace(/- \[ \] Mask$/, "- [x] Mask"));
	});

	it("finds it after lines were added above, and says when it is gone", () => {
		const [fire] = nextPortents("### Guild\n- [ ] Mask");
		expect(setPortentDone("### Guild\n- [ ] New\n- [ ] Mask", fire, true)).toBe("### Guild\n- [ ] New\n- [x] Mask");
		expect(setPortentDone("### Guild\n- [ ] New", fire, true)).toBeNull();
		expect(setPortentDone("### Cult\n- [ ] Mask", fire, true)).toBeNull();
	});

	it("finds it among fronts of one name when another was added above them", () => {
		const two = "### New front\n- [ ] Fire\n\n### New front\n- [ ] Mask";
		const mask = nextPortents(two)[1];
		expect(setPortentDone(`### Cult\n\n${two}`, mask, true)).toBe(`### Cult\n\n${two.replace("[ ] Mask", "[x] Mask")}`);
	});
});
