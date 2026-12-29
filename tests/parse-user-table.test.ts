import { describe, expect, it } from "vitest";
import {
	notesLost,
	parseUserTableBody,
	parseWeightedLines,
	renderTableBody,
	renderWeightedLines,
	replaceTableRows,
	tableInBody,
} from "../src/tables/parse-user-table";
import { createRng } from "../src/lib/rng";
import type { TableRow } from "../src/tables/types";

describe("parseUserTableBody — die-range markdown table", () => {
	it("parses a happy-path table: weights from range widths", () => {
		const body = ["| Roll | Result |", "| --- | --- |", "| 1 | A dagger |", "| 2-5 | A sword |", "| 6-10 | An axe |"].join(
			"\n"
		);
		expect(parseUserTableBody(body)).toEqual([
			{ text: "A dagger", weight: 1 },
			{ text: "A sword", weight: 4 },
			{ text: "An axe", weight: 5 },
		]);
	});

	it("tolerates an en dash in place of a hyphen", () => {
		const body = ["| Roll | Result |", "| --- | --- |", "| 6–10 | An axe |"].join("\n");
		expect(parseUserTableBody(body)).toEqual([{ text: "An axe", weight: 5 }]);
	});

	it("doesn't require ranges to be contiguous or complete", () => {
		const body = ["| Roll | Result |", "| --- | --- |", "| 1-3 | Low |", "| 7-9 | High |", "| 4-6 | Mid |"].join("\n");
		expect(parseUserTableBody(body)).toEqual([
			{ text: "Low", weight: 3 },
			{ text: "High", weight: 3 },
			{ text: "Mid", weight: 3 },
		]);
	});

	it("joins extra columns with an em dash", () => {
		const body = ["| Roll | Name | Note |", "| --- | --- | --- |", "| 1 | Alice | wizard |"].join("\n");
		expect(parseUserTableBody(body)).toEqual([{ text: "Alice — wizard", weight: 1 }]);
	});

	it("keeps {{...}} placeholders intact in a table row", () => {
		const body = ["| Roll | Result |", "| --- | --- |", "| 1 | {{1d4}} gold pieces |"].join("\n");
		expect(parseUserTableBody(body)).toEqual([{ text: "{{1d4}} gold pieces", weight: 1 }]);
	});
});

describe("parseUserTableBody — first-match-wins / fall-through", () => {
	it("ignores a table whose first column isn't die ranges, falling through to the next table", () => {
		const body = [
			"| Name | Role |",
			"| --- | --- |",
			"| Alice | wizard |",
			"",
			"| Roll | Result |",
			"| --- | --- |",
			"| 1 | A dagger |",
		].join("\n");
		expect(parseUserTableBody(body)).toEqual([{ text: "A dagger", weight: 1 }]);
	});

	it("falls through to the bullet list when no table qualifies", () => {
		const body = ["| Name | Role |", "| --- | --- |", "| Alice | wizard |", "", "- one", "- two"].join("\n");
		expect(parseUserTableBody(body)).toEqual([{ text: "one" }, { text: "two" }]);
	});

	it("the first qualifying table wins over a later qualifying one", () => {
		const body = [
			"| Roll | Result |",
			"| --- | --- |",
			"| 1 | First table |",
			"",
			"| Roll | Result |",
			"| --- | --- |",
			"| 1 | Second table |",
		].join("\n");
		expect(parseUserTableBody(body)).toEqual([{ text: "First table", weight: 1 }]);
	});

	it("prose + a die-range table + trailing bullets: the table wins", () => {
		const body = [
			"Some prose introducing the table.",
			"",
			"| Roll | Result |",
			"| --- | --- |",
			"| 1-2 | From the table |",
			"",
			"- a trailing bullet",
		].join("\n");
		expect(parseUserTableBody(body)).toEqual([{ text: "From the table", weight: 2 }]);
	});
});

describe("parseUserTableBody — bullet list", () => {
	it("uniform-weight rows for a plain bullet list", () => {
		expect(parseUserTableBody("- one\n- two\n- three")).toEqual([{ text: "one" }, { text: "two" }, { text: "three" }]);
	});

	it("tolerates `*` bullets", () => {
		expect(parseUserTableBody("* one\n* two")).toEqual([{ text: "one" }, { text: "two" }]);
	});

	it("a leading `Nx ` prefix sets the row's weight and is stripped from the text", () => {
		expect(parseUserTableBody("- 3x A common result\n- A rare result")).toEqual([
			{ text: "A common result", weight: 3 },
			{ text: "A rare result" },
		]);
	});

	it("only counts top-level bullets, ignoring interspersed prose", () => {
		expect(parseUserTableBody("Some prose.\n- a real row\nMore prose.\n- another row")).toEqual([
			{ text: "a real row" },
			{ text: "another row" },
		]);
	});

	it("keeps {{...}} placeholders intact in a bullet row", () => {
		expect(parseUserTableBody("- You find {{1d4}} gold, guarded by {{npc-names}}")).toEqual([
			{ text: "You find {{1d4}} gold, guarded by {{npc-names}}" },
		]);
	});

	it("doesn't mistake a digit-leading row for a weight prefix without the `x`", () => {
		expect(parseUserTableBody("- 20 gold pieces")).toEqual([{ text: "20 gold pieces" }]);
	});
});

describe("parseUserTableBody — blank bodies", () => {
	it("returns no rows for an empty body", () => {
		expect(parseUserTableBody("")).toEqual([]);
	});

	it("returns no rows for a whitespace-only body", () => {
		expect(parseUserTableBody("\n\n   \n")).toEqual([]);
	});
});

describe("renderTableBody", () => {
	it("renders a bullet list with an Nx prefix for weight > 1", () => {
		const rows: TableRow[] = [{ text: "Common", weight: 3 }, { text: "Rare" }];
		expect(renderTableBody("My table", rows)).toBe("# My table\n\n- 3x Common\n- Rare\n");
	});

	it("round-trips through parseUserTableBody for bullet-representable rows", () => {
		const rows: TableRow[] = [
			{ text: "Scout the mill" },
			{ text: "Confront the mayor", weight: 3 },
			{ text: "{{1d6}} guards escape" },
		];
		expect(parseUserTableBody(renderTableBody("Encounters", rows))).toEqual(rows);
	});

	it("round-trips a 0x (disabled) row instead of reviving it as weight 1", () => {
		const rows: TableRow[] = [{ text: "Benched for now", weight: 0 }, { text: "Active" }];
		expect(renderTableBody("Encounters", rows)).toBe("# Encounters\n\n- 0x Benched for now\n- Active\n");
		expect(parseUserTableBody(renderTableBody("Encounters", rows))).toEqual(rows);
	});
});

describe("parseWeightedLines / renderWeightedLines", () => {
	it("parses plain lines with no bullet marker", () => {
		expect(parseWeightedLines("3x Common\nRare")).toEqual([{ text: "Common", weight: 3 }, { text: "Rare" }]);
	});

	it("drops blank lines", () => {
		expect(parseWeightedLines("one\n\n  \ntwo")).toEqual([{ text: "one" }, { text: "two" }]);
	});

	it("round-trips through renderWeightedLines for bullet-representable rows", () => {
		const rows: TableRow[] = [{ text: "one" }, { text: "two", weight: 5 }];
		expect(parseWeightedLines(renderWeightedLines(rows))).toEqual(rows);
	});
});

describe("replaceTableRows", () => {
	const edit = (body: string, change: (lines: string[]) => string[]) =>
		replaceTableRows(body, parseWeightedLines(change(renderWeightedLines(parseUserTableBody(body)).split("\n")).join("\n")));

	const BULLETS = [
		"# Rumors",
		"",
		"Heard at the *Bent Oar*. Roll when they buy a round.",
		"",
		"* 2x The mill is haunted",
		"    only at night",
		"- The reeve owes money",
		"- A wolf wears a collar",
		"",
		"## Used already",
		"The bridge one. ![[map.png]]",
	].join("\n");

	const DICE = [
		"# Encounters",
		"",
		"Forest road, by day.",
		"",
		"| d6 | Encounter | Where |",
		"|:--|---|---|",
		"| 1-3 | Wolves | Ford |",
		"| 4–5 | Bandits | Bridge |",
		"| 6 | [[Hag\\|The hag]] | Hollow |",
		"",
		"- Not an entry: reroll repeats.",
	].join("\n");

	it("returns the same text when nothing was edited", () => {
		for (const body of [BULLETS, DICE, "", "Just prose.", BULLETS.replace(/\n/g, "\r\n")]) {
			expect(edit(body, (lines) => lines)).toBe(body);
		}
	});

	it("changes only the edited bullet", () => {
		expect(edit(BULLETS, (l) => [l[0], "The reeve is dead", l[2]])).toBe(
			BULLETS.replace("- The reeve owes money", "- The reeve is dead")
		);
	});

	it("adds and removes bullets in place, keeping the prose around them", () => {
		expect(edit(BULLETS, (l) => [...l, "3x Fog"])).toBe(
			BULLETS.replace("- A wolf wears a collar", "- A wolf wears a collar\n- 3x Fog")
		);
		expect(edit(BULLETS, (l) => [l[0], l[2]])).toBe(BULLETS.replace("- The reeve owes money\n", ""));
		expect(edit(BULLETS, (l) => ["First", ...l])).toBe(BULLETS.replace("* 2x The mill", "- First\n* 2x The mill"));
	});

	it("keeps a die table a die table, with its extra columns", () => {
		expect(edit(DICE, (l) => [l[0], l[1].replace("Bandits", "Toll-takers"), l[2]])).toBe(
			DICE.replace("| 4–5 | Bandits | Bridge |", "| 4–5 | Toll-takers | Bridge |")
		);
	});

	it("renumbers a die table when a weight changes or a row comes or goes", () => {
		const added = edit(DICE, (l) => [l[0], "2x Rain", ...l.slice(1)]) ?? "";
		expect(added).toContain("| 1-3 | Wolves | Ford |\n| 4-5 | Rain |\n| 6-7 | Bandits | Bridge |\n| 8 | [[Hag\\|The hag]] | Hollow |");
		expect(parseUserTableBody(added).map((r) => r.weight)).toEqual([3, 2, 2, 1]);
		expect(added).toContain("- Not an entry: reroll repeats.");
	});

	it("reads and writes a pipe inside a cell", () => {
		expect(parseUserTableBody(DICE)[2].text).toBe("[[Hag|The hag]] — Hollow");
		const linked = edit(DICE, (l) => [l[0].replace("Wolves", "[[Wolf|Wolves]]"), l[1], l[2]]) ?? "";
		expect(linked).toContain("| 1-3 | [[Wolf\\|Wolves]] | Ford |");
		expect(parseUserTableBody(linked)[0].text).toBe("[[Wolf|Wolves]] — Ford");
	});

	it("refuses a disabled row in a die table, which has no way to say it", () => {
		expect(edit(DICE, (l) => [l[0].replace("3x", "0x"), l[1], l[2]])).toBeNull();
	});

	const HOARD = [
		"| d6 | Loot |",
		"|----|------|",
		"| 1 | 3x healing potions |",
		"| 2 | 10 x 10 ft rug |",
		"| 3 | A cursed ring |",
		"| 4 | |",
		"| 5 | |",
		"| 6 | The crown |",
	].join("\n");

	it("keeps blank rows and cells that look like a weight", () => {
		expect(edit(HOARD, (l) => l)).toBe(HOARD);
		expect(edit(HOARD, (l) => l.map((line) => line.replace("crown", "tiara")))).toBe(HOARD.replace("crown", "tiara"));
		expect(edit(HOARD, (l) => l.map((line) => line.replace("healing", "mana")))).toBe(HOARD.replace("healing", "mana"));
	});

	it("counts blank rows when it renumbers", () => {
		const added = edit(HOARD, (l) => [l[0], "2x Rope", ...l.slice(1)]) ?? "";
		expect(added.split("\n").slice(2)).toEqual([
			"| 1 | 3x healing potions |",
			"| 2-3 | Rope |",
			"| 4 | 10 x 10 ft rug |",
			"| 5 | A cursed ring |",
			"| 6 | |",
			"| 7 | |",
			"| 8 | The crown |",
		]);
		expect(edit(HOARD, (l) => l.slice(0, 3))).toBe(HOARD.replace("\n| 6 | The crown |", "").replace("| d6 |", "| d5 |"));
	});

	it("fills blank rows before adding new ones", () => {
		const d6 = ["| d6 | Rumor |", "|--|--|", "| 1 | The mill |", "| 2 | |", "| 3-5 | |", "| 6 | |"].join("\n");
		expect(edit(d6, (l) => [...l, "The reeve"])).toBe(d6.replace("| 2 | |", "| 2 | The reeve |"));
		expect(edit(d6, (l) => [...l, "The reeve", "A wolf"])).toBe(
			d6.replace("| 2 | |", "| 2 | The reeve |").replace("| 3-5 | |", "| 3-5 | A wolf |")
		);
		expect(edit(d6, () => ["One", "Two", "Three", "Four", "Five"])?.split("\n").slice(2)).toEqual([
			"| 1 | One |",
			"| 2 | Two |",
			"| 3-5 | Three |",
			"| 6 | Four |",
			"| 7 | Five |",
		]);
		const blank = d6.replace("The mill ", "");
		expect(edit(blank, () => ["One", "Two"])).toBe(d6.replace("The mill", "One").replace("| 2 | |", "| 2 | Two |"));
	});

	it("leaves the numbers of existing rows alone in a table with gaps", () => {
		const omens = ["| 2d6 | Omen |", "|--|--|", "| 2 | Comet |", "| 3-6 | Crows |", "| 7 | Nothing |", "| 12 | Eclipse |"].join("\n");
		expect(edit(omens, (l) => [...l, "Fog"])).toBe(`${omens}\n| 13 | Fog |`);
		expect(edit(omens, (l) => [...l.slice(0, 3), "2x Fog", l[3]])).toBe(omens.replace("| 12 |", "| 8-9 | Fog |\n| 12 |"));
		expect(edit(omens, (l) => l.filter((line) => !line.includes("Crows")))).toBe(omens.replace("| 3-6 | Crows |\n", ""));
	});

	it("keeps text in its own column, and empty cells empty", () => {
		const npcs = [
			"| d4 | Who | Notes | Seen |",
			"|--|--|--|--|",
			"| 1 | Ann — the smith | owes 5 gp | |",
			"| 2 | Bo | | inn |",
			"| 3 | | nobody | |",
			"| 4 | | | |",
		].join("\n");
		expect(parseUserTableBody(npcs).map((r) => r.text)).toEqual(["Ann — the smith — owes 5 gp", "Bo —  — inn", "— nobody", ""]);
		expect(edit(npcs, (l) => l.map((line) => line.replace("5 gp", "6 gp")))).toBe(npcs.replace("5 gp", "6 gp"));
		expect(edit(npcs, (l) => l.map((line) => line.replace("Bo", "Bob")))).toBe(npcs.replace("Bo", "Bob"));
		expect(edit(npcs, (l) => l.map((line) => line.replace("nobody", "somebody")))).toBe(npcs.replace("nobody", "somebody"));
		expect(edit(npcs, (l) => ["Cy — the cook", ...l])).toContain("| 1 | Cy | the cook |\n| 2 | Ann — the smith | owes 5 gp | |");
	});

	it("keeps a bullet that starts like a weight, once it is written that way", () => {
		const out = edit("- one\n- two", (l) => [l[0], "1x 3x healing potions"]) ?? "";
		expect(out).toBe("- one\n- 1x 3x healing potions");
		expect(parseUserTableBody(out)[1]).toEqual({ text: "3x healing potions", weight: 1 });
	});

	it("appends a list to a note that has no rows yet", () => {
		expect(edit("# Weather\n\nBy season.\n", () => ["Rain", "2x Sun"])).toBe("# Weather\n\nBy season.\n\n- Rain\n- 2x Sun\n");
	});

	it("reads the 00 of percentile dice as 100, and writes it that way", () => {
		const d100 = "| d100 | Omen |\n|---|---|\n| 01-95 | None |\n| 96-00 | Crows |";
		expect(parseUserTableBody(d100)).toEqual([{ text: "None", weight: 95 }, { text: "Crows", weight: 5 }]);
		expect(edit(d100, (l) => [l[0], l[1].replace("Crows", "Ravens")])).toBe(d100.replace("Crows", "Ravens"));
		expect(edit(d100, (l) => [l[0], "4x Crows", "Ravens"])).toBe(d100.replace("96-00 | Crows |", "96-99 | Crows |\n| 00 | Ravens |"));
		// "00" at the start of a range would be 0.
		const last = "| d100 | Loot |\n|---|---|\n| 01-99 | Gem |\n| 00 | Crown |";
		expect(edit(last, (l) => [l[0], "2x Crown"])).toBe(last.replace("| 00 |", "| 100-101 |").replace("d100", "d101"));
		expect(parseUserTableBody("| d | |\n|---|---|\n| 01-99 | A |\n| 00 | B |")).toEqual([
			{ text: "A", weight: 99 },
			{ text: "B", weight: 1 },
		]);
		// Counted from zero, it is a zero.
		const zero = "| d | |\n|---|---|\n| 00 | A |\n| 01-05 | B |\n| 06-99 | C |";
		expect(edit(zero, (l) => [l[0], l[1].replace("5x", "6x"), l[2].replace("94x", "93x")])).toBe(
			zero.replace("01-05", "01-06").replace("06-99", "07-99")
		);
		expect(parseUserTableBody(zero.replace("| 00 | A |\n| 01-05", "| 00-05"))).toHaveLength(2);
	});

	it("renumbers a die table's header along with its rows", () => {
		expect(edit(DICE, (l) => [...l, "Rain"])).toContain("| d7 | Encounter |");
		expect(edit(DICE, (l) => l.slice(0, 2))).toContain("| d5 | Encounter |");
		expect(edit(DICE.replace("| d6 |", "| 1d6 |"), (l) => [...l, "Rain"])).toContain("| 1d7 |");
		for (const header of ["| Roll |", "| 2d6 |", "| d20 |"]) {
			expect(edit(DICE.replace("| d6 |", header), (l) => [...l, "Rain"])).toContain(header);
		}
	});

	it("moves a bullet's notes along with it", () => {
		const list = "- One\n    about one\n\n    more about one\n- Two\n- Three\n\t- about three\n\nThe end.";
		expect(edit(list, (l) => [l[2], l[1], l[0]])).toBe(
			"- Three\n\t- about three\n- Two\n- One\n    about one\n\n    more about one\n\nThe end."
		);
		expect(edit(list, (l) => [l[2], "Four", l[0]])).toContain("- Three\n\t- about three\n- Four\n- One\n    about one");
		expect(edit(list, (l) => [`${l[0]}!`, l[1], l[2]])).toBe(list.replace("One", "One!"));
	});

	it("deletes a bullet's notes only along with it, and tells which", () => {
		const list = "- One\n    about one\n- Two\n- Three\n    about three";
		const rows = (...texts: string[]) => texts.map((text) => ({ text }));
		expect(notesLost(list, rows("Two", "Three"))).toEqual(["One"]);
		expect(edit(list, (l) => l.slice(1))).toBe("- Two\n- Three\n    about three");
		expect(notesLost(list, rows("One", "Three"))).toEqual([]);
		expect(notesLost(list, rows("Three", "One", "New"))).toEqual([]);
		expect(notesLost(list, rows("One, reworded", "Two", "Three"))).toEqual([]);
		expect(notesLost(DICE, rows("Rain"))).toEqual([]);
	});

	it("keeps notes with their bullets through random moves, edits and deletions", () => {
		const rng = createRng(45);
		for (let run = 0; run < 1500; run++) {
			const lines = ["intro", ""];
			const count = 2 + Math.floor(rng() * 5);
			for (let i = 0; i < count; i++) {
				if (rng() < 0.2) lines.push("prose");
				lines.push(`- t${i}`);
				if (rng() < 0.5) lines.push(`    about t${i}`);
			}
			const body = lines.join("\n");
			const edited = parseUserTableBody(body).flatMap((row) => {
				const roll = rng();
				if (roll < 0.15) return [];
				if (roll < 0.3) return [row, { text: `new${run}` }];
				return roll < 0.45 ? [{ text: `${row.text}!` }] : [row];
			});
			for (let i = edited.length - 1; i > 0 && run % 2 === 0; i--) {
				const j = Math.floor(rng() * (i + 1));
				[edited[i], edited[j]] = [edited[j], edited[i]];
			}
			if (edited.length === 0) continue;
			const out = (replaceTableRows(body, edited) ?? "").split("\n");
			expect(parseUserTableBody(out.join("\n"))).toEqual(edited);
			expect(out.filter((l) => l === "prose")).toEqual(lines.filter((l) => l === "prose"));
			const notes = (from: readonly string[]) => from.filter((l) => l.startsWith("    about ")).sort();
			const lost = notesLost(body, edited).map((text) => `    about ${text}`);
			expect([...notes(out), ...lost].sort()).toEqual(notes(lines));
			for (const { text } of edited) {
				if (lines.includes(`    about ${text}`)) expect(out[out.indexOf(`- ${text}`) + 1]).toBe(`    about ${text}`);
			}
		}
	});

	it("holds for random tables and random edits: rows land as typed, other lines stay", () => {
		const rng = createRng(44);
		const pick = <T>(items: readonly T[]): T => items[Math.floor(rng() * items.length)];
		for (let run = 0; run < 1500; run++) {
			const dice = rng() < 0.5;
			let at = 1;
			const lines = ["intro", ""];
			if (dice) lines.push("| d | Text | Note |", "|---|---|---|");
			for (let i = 0; i < 6; i++) {
				if (!dice && rng() < 0.3) lines.push(pick(["prose", "", "## Heading"]));
				const weight = 1 + Math.floor(rng() * 3);
				lines.push(dice ? `| ${at}-${at + weight - 1} | t${i} | n${i} |` : `${pick(["-", "*"])} ${weight}x t${i}`);
				at += weight;
			}
			lines.push("", "outro");
			const body = lines.join("\n");
			const rows = parseUserTableBody(body);
			const edited = rows.flatMap((row) => {
				const roll = rng();
				if (roll < 0.2) return [];
				if (roll < 0.4) return [row, { text: `new${run}`, weight: 2 }];
				return roll < 0.6 ? [{ ...row, text: `${row.text}!` }] : [row];
			});
			if (edited.length === 0) continue;
			const out = replaceTableRows(body, edited) ?? "";
			expect(parseUserTableBody(out).map((r) => ({ ...r, weight: r.weight ?? 1 }))).toEqual(edited);
			const prose = (text: string) => text.split("\n").filter((l) => !/^([-*] |\| \d)/.test(l));
			expect(prose(out)).toEqual(prose(body));
		}
	});
});

describe("tableInBody — what a plain note would be as a table", () => {
	const die = (...rows: string[]) => ["| d4 | What |", "| --- | --- |", ...rows.map((row) => `| ${row} |`)].join("\n");
	const isMeant = (body: string) => tableInBody(body)?.isMeant;

	it("is any note with die ranges, with how many tables of them it has", () => {
		const body = `Some prose.\n\n${die("1-3 | Rain", "4 | Sun")}\n\nMore.\n\n| Name | Age |\n| --- | --- |\n| Ann | old |\n\n${die("1 | A", "2 | B")}\n`;
		expect(tableInBody(body)).toEqual({ rows: [{ text: "Rain", weight: 3 }, { text: "Sun", weight: 1 }], dieTables: 2, isMeant: true });
	});

	it("is not meant if its numbers aren't dice, as far as anyone can tell", () => {
		const table = (header: string, first = "1") => `| ${header} | What |\n| --- | --- |\n| ${first} | A |\n| 7 | B |\n`;
		expect(["d6", "1d100", "**d%**", "W20", "Roll", "Die", "Dice", "Result", "#", ""].map((header) => isMeant(table(header)))).toEqual(Array(10).fill(true));
		expect(["Level", "Level (5e)", "Session", "Year", "Diet"].map((header) => isMeant(table(header)))).toEqual(Array(5).fill(false));
		expect(["Level", "Scores", "CR", "Year"].map((header) => isMeant(table(header, "1-6")))).toEqual(Array(4).fill(false));
		expect(isMeant(table("Wurf", "1-6"))).toBe(true);
	});

	it("is a note that is nothing but a list", () => {
		for (const body of ["- Rain\n- Sun", "# Weather\n#gm/tables\n\n* Rain\n\n* 2x Sun\n^weather\n", "- Rain\n  - in the hills\n\n    more\n- Sun\r\n", "- [[Ann]]\n- a stranger"]) {
			expect(isMeant(body), body).toBe(true);
		}
	});

	it("may be a list in some text, or one of tasks or links, but nobody said so", () => {
		for (const body of ["Pack these:\n- Rope\n- Torch", "- Rope\n- Torch\n\nThen go.", "- [ ] Rope\n- [x] Torch", "- [[Ann]]\n- ![[Bob]]\n- [c](d.md)", "- Only one"]) {
			expect(tableInBody(body)?.rows.length, body).toBeGreaterThan(0);
			expect(isMeant(body), body).toBe(false);
		}
	});

	it("isn't one without anything to roll", () => {
		for (const body of ["", "Just text.", "1. First\n2. Second", "  - indented", "| Name | Age |\n| --- | --- |\n| Ann | old |", die("1 | ", "2 | ")]) {
			expect(tableInBody(body), body).toBeNull();
		}
	});
});
