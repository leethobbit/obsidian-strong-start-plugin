import { describe, expect, it } from "vitest";
import {
	addScenes,
	autoCarryScenes,
	bringOverScenes,
	carryScenesContent,
	latestSession,
	sceneCarryEnabled,
	sessionBefore,
	unplayedScenes,
} from "../src/sessions/scene-carryover";
import type { SessionModel } from "../src/sessions/types";

function session(overrides: Partial<SessionModel> & Pick<SessionModel, "path" | "session">): SessionModel {
	return {
		campaign: "[[Test]]",
		status: "prep",
		stepsDone: [],
		secrets: [],
		npcs: [],
		locations: [],
		monsters: [],
		...overrides,
	};
}

const body = (scenes: string) => `## Strong start\n\nAmbush!\n\n## Scenes\n\n${scenes}\n\n## Rewards\n\n- [x] Not a scene\n`;

describe("unplayedScenes", () => {
	it("keeps unchecked scenes and drops checked ones", () => {
		const rows = unplayedScenes(body("- [x] Played\n- [ ] Skipped\n- [X] Also played\n- [ ] Next time"));
		expect(rows.map((r) => r.text)).toEqual(["Skipped", "Next time"]);
	});

	it("treats plain bullets as unplayed", () => {
		expect(unplayedScenes(body("- Hand-written scene")).map((r) => r.text)).toEqual(["Hand-written scene"]);
	});

	it("carries a scene's detail block with it", () => {
		const rows = unplayedScenes(body("- [ ] The bridge\n    Troll wants a toll\n- [x] Done"));
		expect(rows).toEqual([{ text: "The bridge", done: false, detail: "Troll wants a toll" }]);
	});

	it("reads only the Scenes section", () => {
		expect(unplayedScenes(body(""))).toEqual([]);
	});
});

describe("carryScenesContent", () => {
	it("renders carried rows as fresh unchecked tasks", () => {
		expect(carryScenesContent(body("- [x] Played\n- [ ] The bridge\n    Troll wants a toll"))).toBe(
			"- [ ] The bridge\n    Troll wants a toll"
		);
	});

	it("is empty when every scene was played", () => {
		expect(carryScenesContent(body("- [x] One\n- [x] Two"))).toBe("");
	});
});

describe("bringOverScenes", () => {
	it("skips scenes the list already has, ignoring case and spacing, and leaves those as they are", () => {
		const prior = body("- [ ] The bridge\n- [ ] Kobold toll\n    2d6 kobolds\n- [x] Played");
		expect(bringOverScenes("*   the BRIDGE \n    at night\n", prior)).toEqual({
			section: "*   the BRIDGE \n    at night\n- [ ] Kobold toll\n    2d6 kobolds",
			added: 1,
		});
	});

	it("adds nothing on a second press", () => {
		const prior = body("- [ ] The bridge\n- [ ] Kobold toll");
		const first = bringOverScenes("", prior);
		expect(first).toEqual({ section: "- [ ] The bridge\n- [ ] Kobold toll", added: 2 });
		expect(bringOverScenes(first?.section ?? "", prior)).toEqual({ ...first, added: 0 });
	});

	it("refuses a section that isn't a list", () => {
		expect(bringOverScenes("Some prose\n- [ ] The bridge", body("- [ ] Kobold toll"))).toBeNull();
	});
});

describe("feature gating", () => {
	it("is on by default, with automatic carry still opt-in", () => {
		const settings = { disabledFeatures: [], carryScenes: false };
		expect(sceneCarryEnabled(settings)).toBe(true);
		expect(autoCarryScenes(settings)).toBe(false);
		expect(autoCarryScenes({ ...settings, carryScenes: true })).toBe(true);
	});

	it("turning the feature off also stops automatic carry", () => {
		const settings = { disabledFeatures: ["scene-carryover"], carryScenes: true };
		expect(sceneCarryEnabled(settings)).toBe(false);
		expect(autoCarryScenes(settings)).toBe(false);
	});
});

describe("latestSession", () => {
	it("picks the highest session number regardless of order", () => {
		const s1 = session({ path: "s1.md", session: 1 });
		const s3 = session({ path: "s3.md", session: 3 });
		const s2 = session({ path: "s2.md", session: 2 });
		expect(latestSession([s1, s3, s2])?.path).toBe("s3.md");
	});

	it("breaks number ties by date, then path", () => {
		const a = session({ path: "a.md", session: 2, date: "2026-01-01" });
		const b = session({ path: "b.md", session: 2, date: "2026-02-01" });
		expect(latestSession([b, a])?.path).toBe("b.md");
		const c = session({ path: "c.md", session: 2, date: "2026-02-01" });
		expect(latestSession([c, b])?.path).toBe("c.md");
	});

	it("is null with no sessions", () => {
		expect(latestSession([])).toBeNull();
	});
});

describe("addScenes", () => {
	it("adds a scene once, and leaves what is there as it is", () => {
		const first = addScenes("* [x] Played\n", [{ text: "Find Rhea", done: false, detail: "At the mill" }]);
		expect(first).toEqual({ section: "* [x] Played\n- [ ] Find Rhea\n    At the mill", added: 1 });
		expect(addScenes(first!.section, [{ text: "find rhea", done: false }])).toEqual({ section: first!.section, added: 0 });
	});

	it("goes by the text, unless told what makes two the same", () => {
		const [bridge, mill] = ["At the bridge", "At the mill"].map((detail) => ({ text: "Fight", done: false, detail }));
		const { section } = addScenes("", [bridge])!;
		expect(addScenes(section, [mill])?.added).toBe(0);
		expect(addScenes(section, [bridge, mill], (a, b) => a.detail === b.detail)?.added).toBe(1);
	});

	it("is null for a section that isn't a list", () => {
		expect(addScenes("Just prose", [{ text: "Find Rhea", done: false }])).toBeNull();
	});
});

describe("sessionBefore", () => {
	const at = (n: number, path = `S${n}.md`) => session({ path, session: n });

	it("is the one with the next lower number, not the newest", () => {
		const all = [at(5), at(4), at(2), at(1)];
		expect(sessionBefore(all, all[1])?.session).toBe(2);
		expect(sessionBefore(all, all[3])).toBeNull();
	});

	it("is never another note with the same number", () => {
		const all = [at(1), at(1, "Copy.md")];
		expect(sessionBefore(all, all[0])).toBeNull();
	});
});
