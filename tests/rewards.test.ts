import { describe, expect, it } from "vitest";
import { REWARD_LIST, addReward, parseRewards, rewardsIn, rewardsLeft, setRewardDone } from "../src/sessions/rewards";

const SECTION = "- [ ] A ring\n- [x] 120 gp\n- [[Sunblade]], in the crypt\n  - [ ] its scabbard";

const { render } = REWARD_LIST;
const FENCE = "```";
const texts = (section: string): string[] => rewardsIn(section).map((row) => row.text);

describe("the list in Prep", () => {
	it("tells apart what is out, what isn't, and what doesn't say", () => {
		expect(parseRewards(SECTION)).toEqual({
			malformed: false,
			rows: [
				{ text: "A ring", done: false },
				{ text: "120 gp", done: true },
				{ text: "[[Sunblade]], in the crypt", done: false, isPlain: true, detail: "- [ ] its scabbard" },
			],
		});
	});

	it("round-trips, plain bullets included", () => {
		const list = "- [ ] A ring\n- [x] 120 gp\n    - in a purse\n\n    Silk.\n- Old bullet\n    +2d6 fire";
		expect(render(parseRewards(list).rows)).toBe(list);
	});

	it("gives a new row a box, a plain one only once it is ticked, and an empty one no line", () => {
		const rows = [{ text: "New", done: false }, { text: "", done: false }, { text: " Old ", done: true, isPlain: true }];
		expect(render(rows)).toBe("- [ ] New\n- [x] Old");
	});

	it("doesn't take a box without text, or a link that looks like one, for a reward's box", () => {
		expect(parseRewards("- [ ]\n- [x](https://example.com)").rows).toEqual([
			{ text: "[x](https://example.com)", done: false, isPlain: true },
		]);
	});

	it("takes an indented list for what it is", () => {
		const rows = [{ text: "A", done: false }, { text: "B", done: true }];
		expect(parseRewards("  - [ ] A\n  - [x] B")).toEqual({ rows, malformed: false });
		expect(parseRewards("- [ ] A\n - [x] B")).toEqual({ rows, malformed: false });
		// "Reward" in Since last time adds at the left margin.
		expect(parseRewards(addReward("  - [ ] A\n    - sub", { text: "B" })?.section ?? "").rows).toEqual([
			{ text: "A", done: false, detail: "- sub" },
			{ text: "B", done: false },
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

	it("finds the right one of two that read the same", () => {
		expect(setRewardDone("- [ ] Potion\n  - Potion\n- [ ] Potion", { text: "Potion", nth: 1 }, true)).toBe("- [ ] Potion\n  - Potion\n- [x] Potion");
		expect(setRewardDone("  - Potion\n  - Ring", { text: "Ring", nth: 0 }, true)).toBe("  - Potion\n  - [x] Ring");
	});

	it("leaves a box alone that somebody else ticked, when there was nothing to say", () => {
		const ref = { text: "Ring", nth: 0 };
		expect(setRewardDone("- Ring", ref, null)).toBe("- [ ] Ring");
		expect(setRewardDone("- [x] Ring", ref, null)).toBe("- [x] Ring");
	});

	it("says when it is gone", () => {
		expect(setRewardDone(SECTION, { text: "A crown", nth: 0 }, true)).toBeNull();
	});
});

describe("what isn't a reward", () => {
	it("a sub-point, a line with another mark, a line across the page, code and comments", () => {
		const section = [
			"- Flametongue", "    - +2d6 fire", "- [-] The crown (cut)", "- [>] The map", "* * *",
			`${FENCE}statblock`, "traits:", "- name: Fire", "  - name: Light", FENCE,
			"%%", "- Not yet", "%%", "%% one line %%", "* 120 gp",
		].join("\n");
		expect(texts(section)).toEqual(["Flametongue", "120 gp"]);
		for (const text of ["+2d6 fire", "[-] The crown (cut)", "* *", "name: Fire", "Not yet"]) {
			expect(setRewardDone(section, { text, nth: 0 }, true)).toBeNull();
		}
		expect(setRewardDone(section, { text: "120 gp", nth: 0 }, true)).toBe(section.replace("* 120", "* [x] 120"));
	});

	it("keeps points side by side in an indented list with tabs and spaces", () => {
		expect(parseRewards("  - Potion\n    - a\n\t- b").rows).toEqual([{ text: "Potion", done: false, isPlain: true, detail: "- a\n- b" }]);
	});

	it("nor code in an indented list", () => {
		const section = `  - Ring\n  ${FENCE}yaml\n  traits:\n    - name: Fire\n  ${FENCE}\n  - Rope`;
		expect(texts(section)).toEqual(["Ring", "Rope"]);
	});

	it("nor a comment that opens behind other text, but one that never closes hides nothing", () => {
		expect(texts("Cut for time: %%\n- Old sword\n%%\n- Ring\n- Potion")).toEqual(["Ring", "Potion"]);
		expect(texts("- Potion, heals 50%%\n- Ring")).toEqual(["Potion, heals 50%%", "Ring"]);
		expect(texts("- Potion, heals 50%%\n- Ring %% cursed %%\n- Cup")).toEqual(["Potion, heals 50%%", "Ring %% cursed %%", "Cup"]);
	});

	it("but what stands below an empty bullet is", () => {
		for (const empty of ["- ", "- [ ] "]) {
			expect(texts(`- Rope\n${empty}\n    - 100 gp\n    - A ring`)).toEqual(["Rope", "100 gp", "A ring"]);
			expect(parseRewards(`- Rope\n${empty}\n    - 100 gp`).malformed).toBe(false);
		}
	});

	it("so none of those gets a box when the GM ticks another row in Prep", () => {
		const rows = parseRewards("- Rope\n- [-] The crown (cut)").rows;
		expect(rows.map((row) => REWARD_LIST.getsBox?.(row))).toEqual([true, false]);
	});
});

describe("addReward", () => {
	it("adds a line once, whatever its box says", () => {
		const ring = { text: "A ring" };
		expect(addReward("- Old", ring)).toEqual({ section: "- Old\n- [ ] A ring", added: 1 });
		expect(addReward("- Old", { ...ring, detail: "- cursed" })?.section).toBe("- Old\n- [ ] A ring\n    - cursed");
		expect(addReward("- [x] a RING", ring)).toEqual({ section: "- [x] a RING", added: 0 });
		expect(addReward("Prose.", ring)).toBeNull();
	});
});

describe("rewardsLeft", () => {
	it("only names those with an empty box", () => {
		expect(rewardsLeft(`## Rewards\n${SECTION}\n\n## Notes\n- [ ] Not one`).map((row) => row.text)).toEqual(["A ring"]);
		expect(rewardsLeft("## Rewards\n- From an old session\n")).toEqual([]);
	});
});
