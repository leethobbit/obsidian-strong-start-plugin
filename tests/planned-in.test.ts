import { describe, expect, it } from "vitest";
import { preppedFor, sessionsListing } from "../src/sessions/planned-in";

describe("sessionsListing", () => {
	const session = (number: number, ...npcs: string[]): { session: number; npcs: string[] } => ({ session: number, npcs });
	const pathOf = (entry: string): string | undefined => (entry === "nobody" ? undefined : `NPCs/${entry.toLowerCase()}.md`);
	const listing = (...sessions: ReturnType<typeof session>[]): Map<string, number[]> =>
		sessionsListing(sessions, (s) => s.npcs, pathOf);

	it("collects the sessions of each note, lowest first", () => {
		const found = listing(session(4, "Krek"), session(2, "Krek", "Mira"), session(3));
		expect(found.get("NPCs/krek.md")).toEqual([2, 4]);
		expect(found.get("NPCs/mira.md")).toEqual([2]);
	});

	it("counts a session once, however often it lists the note", () => {
		expect(listing(session(1, "Krek", "krek")).get("NPCs/krek.md")).toEqual([1]);
		expect(listing(session(1, "Krek"), session(1, "Krek")).get("NPCs/krek.md")).toEqual([1]);
	});

	it("leaves out names that have no note", () => {
		expect(listing(session(1, "nobody")).size).toBe(0);
	});

	it("asks with the session the entry is in", () => {
		const seen: string[] = [];
		sessionsListing([session(1, "a"), session(2, "b")], (s) => s.npcs, (entry, s) => {
			seen.push(`${entry}${s.session}`);
			return undefined;
		});
		expect(seen).toEqual(["a1", "b2"]);
	});
});

describe("preppedFor", () => {
	it("says nothing without sessions", () => {
		expect(preppedFor([])).toBeUndefined();
		expect(preppedFor(undefined)).toBeUndefined();
	});

	it("names one, or several", () => {
		expect(preppedFor([2])).toBe("Prepped for session 2");
		expect(preppedFor([2, 4])).toBe("Prepped for sessions 2, 4");
		expect(preppedFor([2, 3])).toBe("Prepped for sessions 2, 3");
	});

	it("shortens three or more in a row", () => {
		expect(preppedFor([1, 2, 3, 4, 7])).toBe("Prepped for sessions 1–4, 7");
		expect(preppedFor([1, 3, 4, 5, 8, 9])).toBe("Prepped for sessions 1, 3–5, 8, 9");
	});
});
