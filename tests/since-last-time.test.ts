import { describe, expect, it } from "vitest";
import { isMadeFrom, openThreads, recapOf, wishesOf, type ThreadSources } from "../src/sessions/since-last-time";

const PRIOR = [
	"---",
	"lazyCampaign:",
	"  type: session",
	"---",
	"## Scenes",
	"- [x] The ambush",
	"- [ ] The bridge",
	"    Troll wants a toll",
	"",
	"## Rewards",
	"- A ring",
	"",
	"## Recap",
	"They fled the [[Old Mill]].",
	"",
	"Rhea is missing.",
	"",
	"## Stars and wishes",
	"**Stars:** The chase",
	"",
	"**Wishes:** More of the old master",
	"- a shop scene",
	"",
].join("\n");

const CAMPAIGN = [
	"## Fronts",
	"### Thieves' guild",
	"Own the docks",
	"- [x] A warehouse burns",
	"- [ ] The mask is seen",
	"- [ ] A coup",
	"**Doom:** The guild rules.",
	"",
	"### Necromancer",
	"- [x] Graves disturbed",
	"**Doom:** The dead march.",
	"",
	"### Untouched",
	"No portents yet",
	"**Doom:** Never mind.",
	"",
	"## House rules",
	"- [ ] Not a portent",
].join("\n");

const threads = (sources: Partial<ThreadSources>) =>
	openThreads({ priorBody: "", campaignBody: "", openQuests: [], withScenes: true, ...sources });

describe("openThreads", () => {
	it("lists what is unresolved, each group from its own note", () => {
		const groups = threads({ priorBody: PRIOR, campaignBody: CAMPAIGN, openQuests: [{ name: "Find Rhea", path: "Quests/Find Rhea.md" }] });
		expect(groups.map((g) => [g.id, g.threads.map((t) => t.text)])).toEqual([
			["scenes", ["The bridge"]],
			["wishes", ["More of the old master", "a shop scene"]],
			["quests", ["Find Rhea"]],
			["fronts", ["The mask is seen", "The dead march."]],
		]);
	});

	it("keeps a scene's detail, a quest's note and a portent's front with the line", () => {
		const groups = threads({ priorBody: PRIOR, campaignBody: CAMPAIGN, openQuests: [{ name: "Find Rhea", path: "Q.md" }] });
		const lines = groups.flatMap((g) => g.threads);
		expect(lines.find((t) => t.text === "The bridge")?.detail).toBe("Troll wants a toll");
		expect(lines.find((t) => t.text === "Find Rhea")?.path).toBe("Q.md");
		expect(lines.filter((t) => t.from).map((t) => t.from)).toEqual(["Thieves' guild", "Necromancer: doom"]);
	});

	it("keeps what stands below a reward, and shows a link in a front's name as its text", () => {
		const groups = threads({ priorBody: "## Rewards\n- [ ] Chest\n    - a ring\n", campaignBody: "## Fronts\n### Red [[Tilly|hats]]\n- [ ] Mask\n" });
		expect(groups.flatMap((g) => g.threads)).toEqual([
			{ key: "reward-Chest", text: "Chest", detail: "- a ring", hasTwin: false },
			{ key: "front-Red [[Tilly|hats]]-Mask", text: "Mask", from: "Red hats" },
		]);
	});

	it("tells two rewards of one name apart by what stands below them", () => {
		const [group] = threads({ priorBody: "## Rewards\n- [ ] Potion\n    of healing\n- [ ] Potion\n    of flying\n" });
		expect(group.threads.map((t) => [t.detail, t.hasTwin])).toEqual([["of healing", true], ["of flying", true]]);
	});

	it("names the rewards that weren't handed out, not those that don't say", () => {
		const [group] = threads({ priorBody: "## Rewards\n- [ ] A ring\n- [x] 120 gp\n- From before the boxes\n- [ ] A ring\n" });
		expect([group.id, group.canBe, group.threads.map((t) => t.text)]).toEqual(["rewards", ["reward", "secret"], ["A ring"]]);
	});

	it("leaves the scenes out when they are carried over anyway", () => {
		expect(threads({ priorBody: PRIOR, withScenes: false }).map((g) => g.id)).toEqual(["wishes"]);
	});

	it("is empty when nothing is open", () => {
		expect(threads({})).toEqual([]);
		expect(threads({ priorBody: "## Scenes\n- [x] Played\n", campaignBody: "## Fronts\n" })).toEqual([]);
	});

	it("shows a line that is there twice once, but the same portent of two fronts twice", () => {
		const groups = threads({
			priorBody: "## Scenes\n- [ ] Rest\n- [ ] Rest\n",
			campaignBody: "## Fronts\n### A\n- [ ] War\n### B\n- [ ] War\n",
		});
		expect(groups.map((g) => g.threads.length)).toEqual([1, 2]);
		expect(new Set(groups.flatMap((g) => g.threads.map((t) => t.key))).size).toBe(3);
	});
});

describe("wishesOf", () => {
	it("takes the wishes of every time the session was ended, without the stars", () => {
		const body = "## Stars and wishes\n**Wishes:** A dragon\n\n**Stars:** The duel\nand the feast\n\n**Wishes:** Less rain\n";
		expect(wishesOf(body)).toEqual(["A dragon", "Less rain"]);
	});

	it("is empty without the section, or with stars only", () => {
		expect(wishesOf("## Recap\n**Wishes:** Not here\n")).toEqual([]);
		expect(wishesOf("## Stars and wishes\n**Stars:** All of it\n")).toEqual([]);
	});
});

describe("recapOf", () => {
	it("is the recap as written, or empty", () => {
		expect(recapOf(PRIOR)).toBe("They fled the [[Old Mill]].\n\nRhea is missing.");
		expect(recapOf("## Scenes\n- [ ] One\n")).toBe("");
	});
});

describe("isMadeFrom", () => {
	it("ignores case and spaces around it, and a detail reworded since", () => {
		expect(isMadeFrom({ text: " the bridge", detail: "Troll" }, "scene", { text: "The Bridge ", detail: "Two trolls" })).toBe(true);
		expect(isMadeFrom({ text: "The bridge" }, "scene", { text: "The bridges" })).toBe(false);
	});

	it("tells two scenes of one text apart by their detail", () => {
		const [scenes] = threads({ priorBody: "## Scenes\n- [ ] Fight\n    at the bridge\n- [ ] fight\n    at the mill\n- [ ] Rest\n" });
		const [bridge, mill, rest] = scenes.threads;
		expect(scenes.threads).toHaveLength(3);
		expect(new Set(scenes.threads.map((t) => t.key)).size).toBe(3);
		expect(isMadeFrom(bridge, "scene", bridge)).toBe(true);
		expect(isMadeFrom(mill, "scene", bridge)).toBe(false);
		// A secret has no detail to compare.
		expect(isMadeFrom(mill, "secret", { text: mill.text })).toBe(true);
		expect(isMadeFrom(rest, "scene", { text: "Rest", detail: "At an inn" })).toBe(true);
	});
});
