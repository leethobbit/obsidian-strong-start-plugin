import { describe, expect, it } from "vitest";
import { addReward, parseRewards, renderRewards, rewardsLeft, setRewardDone } from "../src/sessions/rewards";

const SECTION = "- [ ] A ring\n- [x] 120 gp\n- [[Sunblade]], in the crypt\n  - [ ] its scabbard";

describe("parseRewards and renderRewards", () => {
	it("tells apart what is out, what isn't, and what doesn't say", () => {
		expect(parseRewards(SECTION)).toEqual({
			malformed: false,
			rows: [
				{ text: "A ring", done: false },
				{ text: "120 gp", done: true },
				{ text: "[[Sunblade]], in the crypt", done: false, isPlain: true },
				{ text: "its scabbard", done: false },
			],
		});
	});

	it("round-trips, plain bullets included", () => {
		const list = "- [ ] A ring\n- [x] 120 gp\n- Old bullet";
		expect(renderRewards(parseRewards(list).rows)).toBe(list);
	});

	it("gives a new row a box, a plain one only once it is ticked, and an empty one no line", () => {
		const rows = [{ text: "New", done: false }, { text: "", done: false }, { text: " Old ", done: true, isPlain: true }];
		expect(renderRewards(rows)).toBe("- [ ] New\n- [x] Old");
	});

	it("doesn't take a box without text, or a link that looks like one, for a reward's box", () => {
		expect(parseRewards("- [ ]\n- [x](https://example.com)").rows).toEqual([
			{ text: "[x](https://example.com)", done: false, isPlain: true },
		]);
	});

	it("refuses prose", () => {
		expect(parseRewards("Whatever they find.\n- [ ] A ring").malformed).toBe(true);
	});
});

describe("setRewardDone", () => {
	it("changes one box and nothing else, however often", () => {
		const ref = { text: "A ring", nth: 0 };
		const once = setRewardDone(SECTION, ref, true) ?? "";
		expect(once).toBe(SECTION.replace("[ ] A ring", "[x] A ring"));
		expect(setRewardDone(once, ref, true)).toBe(once);
		expect(setRewardDone(once, ref, false)).toBe(SECTION);
	});

	it("gives a plain bullet a box, also when the answer is no", () => {
		const ref = { text: "[[Sunblade]], in the crypt", nth: 0 };
		expect(setRewardDone(SECTION, ref, false)).toContain("\n- [ ] [[Sunblade]], in the crypt\n");
		expect(setRewardDone("* Ring", { text: "Ring", nth: 0 }, true)).toBe("* [x] Ring");
	});

	it("finds the right one of two that read the same, and one that is indented", () => {
		expect(setRewardDone("- [ ] Potion\n- [ ] Potion", { text: "Potion", nth: 1 }, true)).toBe("- [ ] Potion\n- [x] Potion");
		expect(setRewardDone(SECTION, { text: "its scabbard", nth: 0 }, true)).toContain("\n  - [x] its scabbard");
	});

	it("says when it is gone", () => {
		expect(setRewardDone(SECTION, { text: "A crown", nth: 0 }, true)).toBeNull();
	});
});

describe("addReward", () => {
	it("adds a line once, whatever its box says", () => {
		expect(addReward("- Old", "A ring")).toEqual({ section: "- Old\n- [ ] A ring", added: 1 });
		expect(addReward("- [x] a RING", "A ring")).toEqual({ section: "- [x] a RING", added: 0 });
		expect(addReward("Prose.", "A ring")).toBeNull();
	});
});

describe("rewardsLeft", () => {
	it("only names those with an empty box", () => {
		expect(rewardsLeft(`## Rewards\n${SECTION}\n\n## Notes\n- [ ] Not one`).map((row) => row.text)).toEqual(["A ring", "its scabbard"]);
		expect(rewardsLeft("## Rewards\n- From an old session\n")).toEqual([]);
	});
});
