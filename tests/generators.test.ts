import { describe, expect, it } from "vitest";
import { CORE_TABLES } from "../src/content";
import { GENERATORS, MONUMENT, NPC, TREASURE } from "../src/generators/built-in";
import { canReroll, caughtUp, generate, missingHint, rerollLine } from "../src/generators/generate";
import { saveAsNote, sendToStep, stepsFor } from "../src/generators/insert";
import { addLine, lineFor, ownGenerator, splitLine } from "../src/generators/own";
import { nameOf, oneLiner, renderMarkdown, type Generator } from "../src/generators/types";
import { createRng } from "../src/lib/rng";
import { readSessionFm } from "../src/sessions/session-schema";
import { STEPS, stepsCalled } from "../src/sessions/steps";
import { parseUserTableBody } from "../src/tables/parse-user-table";
import { buildRegistry } from "../src/tables/registry";
import type { Makes } from "../src/generators/generator-schema";
import type { RollTable } from "../src/tables/types";
import type { SessionModel } from "../src/sessions/types";
import { fakeVault } from "./support/fake-vault";

const registry = buildRegistry(CORE_TABLES);

const table = (name: string, text: string, more: Partial<RollTable> = {}): RollTable => ({
	id: name.toLowerCase(),
	name,
	source: "user",
	path: `T/${name}.md`,
	rows: [{ text }],
	...more,
});
const own = (body: string, makes?: Makes, more: { name?: string; pack?: string } = {}): Generator =>
	ownGenerator({ name: "Tavern", path: "G/Tavern.md", rows: parseUserTableBody(body, "list"), ...more }, { makes });
const roll = (generator: Generator, ...tables: RollTable[]) => generate(generator, buildRegistry(CORE_TABLES, tables), createRng(1));

describe("the built-in generators", () => {
	it("are the five of docs/plan.md, under the ids they always had", () => {
		expect(GENERATORS.map((g) => g.id)).toEqual(["npc", "treasure", "quest", "trap", "monument"]);
	});

	it.each(GENERATORS)("$id rolls all its lines, and the same ones for the same dice", (generator) => {
		const result = generate(generator, registry, createRng(1234));
		expect(result).toEqual(generate(generator, registry, createRng(1234)));
		expect(result.lines.map(({ label }) => label)).toEqual(generator.lines.map(({ label }) => label));
		for (const line of result.lines) {
			expect(line.text).not.toMatch(/^$|\{\{/);
			expect(canReroll(line)).toBe(true);
		}
		expect(missingHint(generator, registry)).toBe("");
	});

	it("call a result what their lines say", () => {
		const title = (id: string, ...texts: string[]) => {
			const generator = GENERATORS.find((g) => g.id === id)!;
			return generator.title(generator.lines.map((line, i) => ({ ...line, from: line.text, text: texts[i] ?? "" })));
		};
		expect(title("npc", "Ann")).toBe("Generated NPC");
		expect(title("treasure", "35 gp")).toBe("Generated treasure");
		expect(title("quest", "Save the Mill — a mill is on fire")).toBe("Quest: Save the Mill");
		expect(title("trap", "Icy", "Darts")).toBe("Trap: Icy Darts");
		expect(title("monument", "Obelisk")).toBe("Monument: Obelisk");
		// What the GM's own empty table leaves.
		expect(title("trap", "{{trap-flavor}}", "Darts")).toBe("Trap: Darts");
		expect(title("monument", "{{monument-structure}}")).toBe("Monument: ");
	});
});

describe("treasure outside 5e", () => {
	const labels = (user: readonly RollTable[], ...hidden: string[]) =>
		generate(TREASURE, buildRegistry(CORE_TABLES, user, () => new Set(hidden)), createRng(5)).lines.map((line) => line.label);

	it("has a line of 5e magic items only where the 5e tools show", () => {
		expect(labels([])).toEqual(["Treasure", "Magical item", "Condition", "Description", "Origin"]);
		expect(labels([], "dnd5e", "solo5e")).toEqual(["Treasure", "Condition", "Description", "Origin"]);
	});

	it("keeps that line for a GM who has a table of their own there", () => {
		expect(labels([table("My relics", "A cursed crown", { id: "treasure-magical" })], "dnd5e")).toContain("Magical item");
	});

	it("is the only built-in generator with such a line", () => {
		const registry = buildRegistry(CORE_TABLES, [], () => new Set(["dnd5e", "solo5e"]));
		for (const generator of GENERATORS) {
			const { lines } = generate(generator, registry, createRng(3));
			expect(lines.length, generator.id).toBe(generator.lines.length - (generator === TREASURE ? 1 : 0));
			expect(missingHint(generator, registry)).toBe("");
		}
	});

	it("doesn't concern a generator of the GM's, who named that table", () => {
		const registry = buildRegistry(CORE_TABLES, [], () => new Set(["dnd5e", "solo5e"]));
		expect(generate(own("- Item: {{treasure-magical}}"), registry, createRng(1)).lines[0].text).not.toMatch(/\{\{/);
	});
});

describe("a result", () => {
	const result = roll(own("- Name: Ann\n- {{2d1}} crowns\n- Mood:"));

	it("is copied as a list under its title, and sent as one line", () => {
		expect(renderMarkdown(result)).toBe("**Ann**\n- **Name:** Ann\n- 2 crowns\n- **Mood:** ");
		expect(oneLiner(result)).toBe("Ann — 2 crowns");
	});

	it("rolls one line again, with the title if that is where it's from", () => {
		const first = generate(MONUMENT, registry, createRng(1));
		const next = rerollLine(MONUMENT, first, 0, registry, createRng(99));
		expect(next.lines.slice(1)).toEqual(first.lines.slice(1));
		expect(next.lines[0].text).not.toBe(first.lines[0].text);
		expect(next.title).toBe(`Monument: ${next.lines[0].text}`);
		expect(rerollLine(NPC, generate(NPC, registry, createRng(1)), 1, registry, createRng(2)).title).toBe("Generated NPC");
	});

	it("goes on from what the generator's lines say now, and keeps what was rolled", () => {
		const old = roll(own("- Name: Ann\n- Weapon: {{wepons}}\n- {{2d1}} crowns"));
		const now = caughtUp(own("- Weapon: {{weapons}}\n- Name: {{npc-names}}\n- {{3d1}} crowns"), old);
		expect(now.lines.map(({ text, from }) => [text, from])).toEqual([["Ann", "{{npc-names}}"], ["{{wepons}}", "{{weapons}}"], ["2 crowns", "{{3d1}} crowns"]]);
		const tables = buildRegistry(CORE_TABLES, [table("Weapons", "an axe")]);
		expect(rerollLine(own("- Weapon: {{weapons}}"), now, 1, tables, createRng(1)).lines[1].text).toBe("an axe");
	});

	it("leaves a line alone that is there more or less often now, or not at all", () => {
		const old = roll(own("- Rumor: {{d1}}\n- Rumor: {{2d1}}\n- Drink: {{d1}}"));
		const now = caughtUp(own("- Rumor: {{d6}}\n- Food: {{d6}}"), old);
		expect(now.lines).toEqual(old.lines);
	});

	it("is called by what the generator makes now, and by its name now", () => {
		const old = roll(own("- Nom: Ann"));
		expect(old.title).toBe("Tavern");
		expect(caughtUp(own("- Nom: Ann", "npc"), old)).toMatchObject({ title: "Ann", lines: [{ isName: true }] });
		expect(caughtUp(own("- Nom: Ann", undefined, { name: "Inn" }), old).title).toBe("Inn");
	});

	it("keeps its name when the generator gets a line for one", () => {
		const old = roll(own("- Nom: Ann\n- Mood: grim", "npc"));
		const now = caughtUp(own("- Name: {{npc-names}}\n- Nom: Ann\n- Mood: grim", "npc"), old);
		expect([now.title, nameOf(now.lines)]).toEqual(["Ann", "Ann"]);
	});

	it("is left as it is by a built-in, also one with a line less", () => {
		const old = generate(TREASURE, buildRegistry(CORE_TABLES, [], () => new Set(["dnd5e"])), createRng(1));
		expect(caughtUp(TREASURE, old)).toBe(old);
	});

	it("has a die only on lines where something is rolled", () => {
		expect(result.lines.map(canReroll)).toEqual([false, true, false]);
	});
});

describe("a line of a GM's own generator", () => {
	it.each([
		["Weapon: {{weapons}}", "Weapon", "{{weapons}}"],
		["Weapon:{{weapons}}", "Weapon", "{{weapons}}"],
		["**Weapon:** {{weapons}}", "Weapon", "{{weapons}}"],
		["**Weapon**: {{weapons}}", "Weapon", "{{weapons}}"],
		["_Weapon:_ **{{weapons}}**", "Weapon", "**{{weapons}}**"],
		["武器：{{weapons}}", "武器", "{{weapons}}"],
		["Loot: {{2d6}} gp: {{gems}}", "Loot", "{{2d6}} gp: {{gems}}"],
		["Weapon:", "Weapon", ""],
		["{{weapons}}", "", "{{weapons}}"],
		["{{2d6}} gp: all of it", "", "{{2d6}} gp: all of it"],
		["***Weapon:*** {{weapons}}", "Weapon", "{{weapons}}"],
		["At 10:30 a {{monster}}", "", "At 10:30 a {{monster}}"],
		["At 10:30: a {{monster}}", "At 10:30", "a {{monster}}"],
		["Odds 3:1:{{d6}}", "Odds 3:1", "{{d6}}"],
		["[[Mill]]: {{x}}", "", "[[Mill]]: {{x}}"],
		["Trap [hidden]: {{x}}", "", "Trap [hidden]: {{x}}"],
		["Name:: Ann", "Name", "Ann"],
		["**Name**::{{npc-names}}", "Name", "{{npc-names}}"],
		["Name::", "Name", ""],
		["std::sort: fast", "std::sort", "fast"],
		["[[Mill|The mill: old]]", "", "[[Mill|The mill: old]]"],
		["**{{weapons}}** of doom", "", "**{{weapons}}** of doom"],
	])("%s", (line, label, text) => {
		expect(splitLine(line)).toEqual({ label, text });
	});

	it("rolls what is in braces as a table's entry does, dice and names too", () => {
		const { lines } = roll(own("- Loot: {{2d1}} x {{Old gems}}, {{no such}}"), table("Old gems", "{{colour}} ruby", { id: "old-gems" }), table("Colour", "red"));
		expect(lines[0]).toEqual({ label: "Loot", text: "2 x red ruby, {{no such}}", from: "{{2d1}} x {{Old gems}}, {{no such}}" });
	});

	it("is rolled as often as the number ahead of it says", () => {
		const labels = (body: string) => own(body).lines.map(({ label }) => label);
		expect(labels("- 2x Relic: {{relics}}\n- Curse: {{curses}}\n- 0x Rumor: {{rumors}}")).toEqual(["Relic", "Relic", "Curse"]);
		expect(labels("- 5000x Relic: {{relics}}")).toHaveLength(20);
	});

	it("is a bullet, never the row of a die table", () => {
		const { lines } = own("| d6 | Idea |\n|---|---|\n| 1-6 | a fight |\n\n- Name: Ann\n  - a note\n\nProse.");
		expect(lines).toEqual([{ label: "Name", text: "Ann", isName: true }]);
	});

	it("means the tables of its own pack first", () => {
		const dark = table("Foes", "ghoul", { path: "P/Dark/Foes.md", pack: "P/Dark/Dark.md" });
		const sea = table("Foes", "shark", { path: "P/Sea/Foes.md", pack: "P/Sea/Sea.md" });
		const tables = buildRegistry([], [dark, sea], undefined, () => ["P/Dark/Dark.md", "P/Sea/Sea.md"]);
		const foe = (pack?: string) => generate(own("- {{foes}}", undefined, { pack }), tables, () => 0).lines[0].text;
		expect([foe("P/Sea/Sea.md"), foe("P/Dark/Dark.md"), foe()]).toEqual(["shark", "ghoul", "ghoul"]);
	});

	it("in a pack, doesn't roll on a pack that isn't used here, and says so", () => {
		// Its own pack has no table at all.
		const dark = own("- Foe: {{foes}}", undefined, { pack: "P/Dark/Dark.md" });
		const sea = table("Foes", "shark", { path: "P/Sea/Foes.md", pack: "P/Sea/Sea.md" });
		const packs = ["P/Dark/Dark.md"];
		const tables = buildRegistry([], [sea], undefined, () => packs);
		const foe = (generator: Generator) => generate(generator, tables, () => 0).lines[0].text;
		expect([foe(dark), foe(own("- Foe: {{foes}}"))]).toEqual(["{{foes}}", "shark"]);
		expect(missingHint(dark, tables)).toBe("Can't roll {{foes}}: no such table, or an empty one.");
		packs.push("P/Sea/Sea.md");
		expect([foe(dark), missingHint(dark, tables)]).toEqual(["shark", ""]);
	});

	it("says what can't be rolled: no such table, or an empty one", () => {
		const tables = buildRegistry(CORE_TABLES, [table("Empty", "", { rows: [] }), table("Off", "x", { rows: [{ text: "x", weight: 0 }] })]);
		expect(missingHint(own("- {{wepons}} {{empty}}\n- {{npc-names}} {{d6}} {{}} {{wepons}}\n- {{off}}"), tables)).toBe(
			"Can't roll {{wepons}}, {{empty}}, {{off}}: no such table, or an empty one."
		);
	});
});

describe("what a result is called", () => {
	const name = (body: string, makes?: Makes) => {
		const result = roll(own(body, makes));
		return [nameOf(result.lines), result.title];
	};

	it("is its line Name", () => {
		expect(name("- Mood: grim\n- name: Ann")).toEqual(["Ann", "Ann"]);
		expect(name("- Mood: grim\n- Name: Ann", "npc")).toEqual(["Ann", "Ann"]);
	});

	it("is the first line of a person, place or quest without one", () => {
		expect(name("- Nom: Ann\n- Humeur: sombre", "npc")).toEqual(["Ann", "Ann"]);
		expect(name("- Nom: Ann", "location")[1]).toBe("Ann");
		expect(name("- Nom: Ann", "quest")[1]).toBe("Ann");
	});

	it("is what the generator is called otherwise", () => {
		expect(name("- Drink: ale")).toEqual([undefined, "Tavern"]);
		expect(name("- Coins: 12", "treasure")).toEqual([undefined, "Tavern"]);
		expect(name("- Name:", "npc")).toEqual([undefined, "Tavern"]);
		expect(name("- Name: Old {{no such}}", "npc")).toEqual([undefined, "Tavern"]);
	});
});

describe("the editor of a generator", () => {
	it("writes a line for a table, by a name that leads to it", () => {
		expect(lineFor({ id: "npc-names", name: "NPC names" })).toBe("NPC names: {{npc-names}}");
		expect(lineFor({ id: "d20-1", name: "d20 1" })).toBe("d20 1: {{d20 1}}");
		expect(splitLine(lineFor({ id: "solo-loot", name: "Solo: loot" }))).toEqual({ label: "Solo loot", text: "{{solo-loot}}" });
		expect(own(`- ${lineFor({ id: "3x-loot", name: "3x Loot" })}`).lines).toEqual([{ label: "3x Loot", text: "{{3x-loot}}" }]);
	});

	it("adds it behind the line of the caret, or on that line if it's blank", () => {
		const add = (marked: string) => {
			const { text, caret } = addLine(marked.replace("|", ""), marked.indexOf("|"), "NEW");
			return `${text.slice(0, caret)}|${text.slice(caret)}`;
		};
		expect(add("|")).toBe("NEW|");
		expect(add("|\na")).toBe("NEW|\na");
		expect(add("a|")).toBe("a\nNEW|");
		expect(add("a\n|")).toBe("a\nNEW|");
		expect(add("a|b\nc")).toBe("ab\nNEW|\nc");
		expect(add("a\n| \nc")).toBe("a\nNEW|\nc");
		expect(add("|a\nb")).toBe("a\nNEW|\nb");
	});
});

const S = "C/Mill/Sessions/Session 1.md";
const campaign = { path: "C/Mill/Mill.md", name: "Mill" } as Parameters<typeof saveAsNote>[1];
const setup = (body = "## Strong start\n\n## Scenes\n\n## Rewards\n") =>
	fakeVault({ [campaign.path]: { lazy: { type: "campaign", id: "c-1" } }, [S]: { lazy: { type: "session", campaign: "[[Mill]]", session: 1 }, body } });
const step = (id: string) => STEPS.find((each) => each.id === id)!;

describe("sending a result to prep", () => {
	const session = { path: S } as SessionModel;
	const ann = roll(own("- Name: Ann\n- Mood: grim"));

	it("goes to the step for what it is, else to any the GM adds something to", () => {
		const ids = (makes?: Makes) => stepsFor(makes, STEPS).map(({ id }) => id);
		expect([ids("npc"), ids("treasure"), ids("quest"), ids("location")]).toEqual([["npcs"], ["rewards"], ["scenes"], ["locations"]]);
		expect(ids()).toEqual(["strong-start", "scenes", "secrets", "locations", "npcs", "monsters", "rewards"]);
		expect(stepsFor(undefined, stepsCalled("Adversaries")).map(({ shortLabel }) => shortLabel)).toContain("Adversaries");
	});

	it("adds it to each of them behind what is there", async () => {
		const vault = setup("## Strong start\n\nA scream.\n\n## Scenes\n\n- [x] Before\n\n## Rewards\n");
		for (const each of stepsFor(undefined, STEPS)) await sendToStep(vault.app, session, each, ann);
		const fm = readSessionFm(vault.lazy(S))!;
		expect([fm.npcs, fm.locations, fm.monsters]).toEqual([["Ann"], ["Ann — grim"], ["Ann — grim"]]);
		expect(fm.secrets).toEqual([{ id: expect.stringMatching(/^s-/) as string, text: "Ann — grim" }]);
		expect(vault.body(S)).toBe("## Strong start\n\nA scream.\n\nAnn — grim\n\n## Scenes\n\n- [x] Before\n- [ ] Ann — grim\n\n## Rewards\n- [ ] Ann — grim\n");
	});

	it("sends a nameless NPC whole", async () => {
		const vault = setup();
		await sendToStep(vault.app, session, step("npcs"), roll(own("- Mood: grim\n- Job: smith")));
		expect(vault.lazy(S).npcs).toEqual(["grim — smith"]);
	});

	it("says so if a list was rewritten by hand, and leaves it alone", async () => {
		const vault = setup("## Scenes\n\nJust prose.\n");
		await expect(sendToStep(vault.app, session, step("scenes"), ann)).rejects.toThrow("Scenes was edited by hand");
		expect(vault.body(S)).toBe("## Scenes\n\nJust prose.\n");
	});
});

describe("saving a result as a note", () => {
	const save = async (generator: Generator, vault = setup()) => {
		const { path } = await saveAsNote(vault.app, campaign, generator.makes, roll(generator));
		return { path, type: vault.lazy(path)?.type, body: vault.body(path), vault };
	};
	const lines = "- Name: Ann\n- Mood: grim";

	it("makes a note of what it is", async () => {
		expect(await save(own(lines, "npc"))).toMatchObject({ path: "C/Mill/NPCs/Ann.md", type: "npc", body: "## Generator notes\n**Ann**\n- **Name:** Ann\n- **Mood:** grim\n" });
		expect(await save(own(lines, "location"))).toMatchObject({ path: "C/Mill/Locations/Ann.md", type: "location", body: "## Aspects\n- **Mood:** grim\n" });
		expect(await save(own(lines, "quest"))).toMatchObject({ path: "C/Mill/Quests/Ann.md", type: "quest", body: "**Ann**\n- **Name:** Ann\n- **Mood:** grim\n" });
	});

	it("leaves out of a location only what the note's name says in full", async () => {
		const place = async (line: string) => save(own(`- ${line}\n- Mood: grim`, "location"));
		const long = `A mill ${"by the marsh ".repeat(9)}that hums`;
		expect((await place(`Name: ${long}`)).body).toBe(`## Aspects\n- **Name:** ${long}\n- **Mood:** grim\n`);
		expect((await place('Name: Fire/ice: "who goes there?"')).body).toContain('- **Name:** Fire/ice: "who goes there?"\n');
		expect((await place("The old mill")).body).toBe("## Aspects\n- **Mood:** grim\n");
		expect(await place("Flavor: Icy")).toMatchObject({ path: "C/Mill/Locations/Icy.md", body: "## Aspects\n- **Flavor:** Icy\n- **Mood:** grim\n" });
	});

	it("makes a plain note of anything else, numbered if there is one already", async () => {
		const first = await save(own("- Drink: ale"));
		expect(first).toMatchObject({ path: "C/Mill/Tavern.md", type: undefined, body: "**Tavern**\n- **Drink:** ale\n" });
		expect((await save(own("- Drink: ale", "treasure"), first.vault)).path).toBe("C/Mill/Tavern 2.md");
	});

	it("keeps the built-ins' notes as they were", async () => {
		const paths = await Promise.all(GENERATORS.map(async (generator) => (await save(generator)).path));
		expect(paths.map((path) => path.replace(/^C\/Mill\//, "").split("/")[0])).toEqual(["NPCs", "Generated treasure.md", "Quests", "Locations", "Locations"]);
		const [trap, monument] = await Promise.all(GENERATORS.slice(3).map((generator) => save(generator)));
		expect(trap.body.match(/^- \*\*\w+/gm)).toEqual(["- **Flavor", "- **Type", "- **Trigger"]);
		expect(monument.body.match(/^- \*\*\w+/gm)).toEqual(["- **Origin", "- **Condition", "- **Unusual"]);
	});

	it("shortens a name that is a whole sentence", async () => {
		const { path } = await save(own(`- Name: ${"very ".repeat(60)}long`, "npc"));
		expect(path.length).toBeLessThan(110);
	});
});
