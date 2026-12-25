import { describe, expect, it } from "vitest";
import { mergeLines } from "../src/lib/merge-lines";

const merge = (base: string, mine: string, theirs: string): string => mergeLines(base, mine, theirs).text;

describe("mergeLines", () => {
	it("takes the side that changed", () => {
		expect(merge("a\nb", "a\nb!", "a\nb")).toBe("a\nb!");
		expect(merge("a\nb", "a\nb", "a\nx\nb")).toBe("a\nx\nb");
		expect(merge("a", "", "a")).toBe("");
		expect(merge("", "", "a")).toBe("a");
	});

	it("keeps edits, additions and deletions of different lines", () => {
		expect(merge("- a\n- b\n- c", "- a!\n- c", "- a\n- b\n- c\n- phone")).toBe("- a!\n- c\n- phone");
	});

	it("keeps a line added right above one that is being edited", () => {
		const result = mergeLines("a\nb\nmine 1", "a\nb!\nmine 2", "a\nphone\nb\nmine 1");
		expect(result).toEqual({ text: "a\nphone\nb!\nmine 2", conflict: false });
	});

	it("keeps both versions of a line both sides rewrote, and says so", () => {
		expect(mergeLines("old", "mine", "theirs")).toEqual({ text: "theirs\n\nmine", conflict: true });
		expect(mergeLines("- old\n- z", "- mine\n- z", "- theirs\n- z")).toEqual({ text: "- theirs\n- mine\n- z", conflict: true });
	});

	it("does not repeat the conflict while the GM goes on typing", () => {
		expect(mergeLines("mine", "mine, longer", "theirs\n\nmine")).toEqual({ text: "theirs\n\nmine, longer", conflict: false });
	});

	it("keeps both additions to an empty section", () => {
		expect(mergeLines("", "mine", "theirs")).toEqual({ text: "theirs\n\nmine", conflict: false });
		expect(mergeLines("", "- mine", "- theirs")).toEqual({ text: "- theirs\n- mine", conflict: false });
	});

	it("does not double a line both sides wrote", () => {
		expect(mergeLines("a", "a\nb", "a\nb")).toEqual({ text: "a\nb", conflict: false });
		expect(mergeLines("- a", "- a\n- b\n- c", "- a\n- b")).toEqual({ text: "- a\n- b\n- c", conflict: false });
		expect(mergeLines("old", "same", "same")).toEqual({ text: "same", conflict: false });
	});

	it("an edit beats a deletion of the same line", () => {
		expect(merge("a\nb", "a\nb!", "a")).toBe("a\nb!");
		expect(merge("a\nb", "a", "a\nb!")).toBe("a\nb!");
	});

	it("loses nothing either side wrote, whatever the edits", () => {
		let seed = 7;
		const random = (n: number): number => {
			seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
			return (seed >> 8) % n;
		};
		let next = 0;
		const edit = (lines: string[], who: string): { lines: string[]; wrote: string[]; dropped: string[] } => {
			const result = [...lines];
			const wrote: string[] = [];
			const dropped: string[] = [];
			for (let k = random(4); k >= 0; k--) {
				const at = random(result.length + 1);
				const line = `${random(3) ? "- " : ""}${who}${next++}`;
				const op = random(3);
				if (op > 0 && at < result.length) dropped.push(...result.splice(at, 1).filter((old) => lines.includes(old)));
				if (op < 2) {
					result.splice(at, 0, line);
					wrote.push(line);
				}
			}
			return { lines: result, wrote: wrote.filter((line) => result.includes(line)), dropped };
		};
		for (let round = 0; round < 3000; round++) {
			const base = Array.from({ length: random(7) }, (_, i) => (random(5) ? `- base${round}.${i}` : ""));
			const mine = edit(base, "m");
			const theirs = edit(base, "t");
			const [b, m, t] = [base, mine.lines, theirs.lines].map((lines) => lines.join("\n"));
			const merged = merge(b, m, t).split("\n");

			for (const line of [...mine.wrote, ...theirs.wrote]) expect(merged.filter((other) => other === line)).toEqual([line]);
			const dropped = [...mine.dropped, ...theirs.dropped];
			for (const line of base.filter((old) => old.length > 0)) {
				expect(merged.filter((other) => other === line)).toEqual(dropped.includes(line) ? [] : [line]);
			}
			expect(merge(b, m, b)).toBe(m);
			expect(merge(b, b, t)).toBe(t);
			// Saving again without typing changes nothing.
			expect(merge(m, m, merged.join("\n"))).toBe(merged.join("\n"));
		}
	});
});
