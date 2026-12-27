import { beforeEach, describe, expect, it, vi } from "vitest";
import { npcGroup, portentGroup, questGroup, rewardGroup, saveReview, type LooseEnd, type ReviewGroup } from "../src/views/run/end-review";
import type { CampaignModel } from "../src/campaigns/types";
import type { NpcNoteModel, QuestNoteModel } from "../src/roster/types";
import type { SessionModel } from "../src/sessions/types";
import { fakeVault } from "./support/fake-vault";

const L = "[[Camp]]";
const CAMP = "C/Camp.md";
const S = "C/Sessions/Session 2.md";
const campaign: CampaignModel = { id: "c-1", name: "Camp", path: CAMP, status: "active" };
const quests: QuestNoteModel[] = [
	{ path: "C/Quests/Heir.md", name: "Heir", campaign: L, status: "open" },
	{ path: "C/Quests/Old.md", name: "Old", campaign: L, status: "done" },
];
const npc = (name: string, status: NpcNoteModel["status"] = "alive"): NpcNoteModel => ({ path: `C/NPCs/${name}.md`, name, campaign: L, status });
const npcs = [npc("Bob"), npc("Krek"), npc("Marrow", "dead"), npc("Tilly"), npc("Zed")];
const BODY = "## Rewards\n- [ ] A ring for [[Bob|the smith]]\n- [x] 120 gp\n- Old bullet\n\n## Notes\nKeep.\n";
const FRONTS = "## Fronts\n### Guild\nOwn the docks\n- [x] Fire\n- [ ] Mask\n- [ ] Coup\n**Doom:** All.\n\n### Cult\n- [x] Bells\n**Doom:** Flood.\n\n## House rules\nNone.\n";

function vaultWith(extra: Parameters<typeof fakeVault>[0] = {}) {
	return fakeVault({
		[CAMP]: { lazy: { type: "campaign", id: "c-1" }, body: FRONTS },
		[S]: { lazy: { type: "session", campaign: L, session: 2, npcs: ["[[Krek]]", "bob", "[[Marrow]]", "A guard"], secrets: [{ id: "s-1", text: "Old one" }] }, body: BODY },
		"C/Quests/Heir.md": { lazy: { type: "quest", campaign: L }, body: "The heir.\n" },
		"C/NPCs/Bob.md": { lazy: { type: "npc", campaign: L } },
		"C/NPCs/Krek.md": { lazy: { type: "npc", campaign: L, role: "Fence", mood: "grim" } },
		"C/NPCs/Marrow.md": { lazy: { type: "npc", campaign: L, status: "dead" } },
		...extra,
	});
}
const session = { path: S, session: 2, npcs: ["[[Krek]]", "bob", "[[Marrow]]", "A guard"], locations: [], monsters: [], secrets: [] } as unknown as SessionModel;

const labels = (group: ReviewGroup | null) => group?.ticks.map((tick) => tick.label);
const end = (text: string, kind: LooseEnd["kind"], id = "s-new"): LooseEnd => ({ id, text, kind, isSaved: false });
const tick = (group: ReviewGroup | null, label: string, on = true) => {
	const found = group?.ticks.find((candidate) => candidate.label === label);
	if (!found) throw new Error(`no line "${label}"`);
	found.isTicked = on;
	return found;
};

beforeEach(() => {
	vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("what End session asks", () => {
	it("open quests, the session's living NPCs, rewards not out yet, the next portent of each front", async () => {
		const { app } = vaultWith();
		expect(labels(questGroup(app, quests))).toEqual(["Heir"]);
		expect(labels(npcGroup(app, session, npcs))).toEqual(["Bob", "Krek"]);
		expect(labels(rewardGroup(app, session, BODY))).toEqual(["A ring for the smith", "Old bullet"]);
		const portents = await portentGroup(app, campaign);
		expect(portents?.ticks.map(({ label, from }) => [label, from])).toEqual([["Mask", "Guild"]]);
	});

	it("means the campaign's own NPC when another campaign has one of that name", () => {
		const { app } = vaultWith({ "A.md": {}, "Krek.md": { lazy: { type: "npc", campaign: "[[Other]]" } } });
		expect(npcGroup(app, session, npcs).ticks.map((t) => t.label)).toContain("Krek");
	});

	it("says so when the campaign's note can't be read", async () => {
		const { app } = vaultWith();
		app.vault.cachedRead = () => Promise.reject(new Error("EBUSY"));
		expect(await portentGroup(app, campaign)).toBeNull();
	});
});

describe("saveReview", () => {
	it("saves each answer in its own note, and leaves the rest of the note alone", async () => {
		const vault = vaultWith();
		const { app } = vault;
		const portents = await portentGroup(app, campaign);
		const ticks = [tick(questGroup(app, quests), "Heir"), tick(npcGroup(app, session, npcs), "Krek"), tick(rewardGroup(app, session, BODY), "A ring for the smith"), tick(portents, "Mask")];
		expect(await saveReview(app, campaign, session, ticks, [])).toEqual([]);
		expect(vault.lazy("C/Quests/Heir.md").status).toBe("done");
		expect(vault.body("C/Quests/Heir.md")).toBe("The heir.\n");
		expect(vault.lazy("C/NPCs/Krek.md")).toEqual({ type: "npc", campaign: L, role: "Fence", mood: "grim", status: "dead" });
		expect(vault.body(S)).toBe(BODY.replace("[ ] A ring", "[x] A ring"));
		expect(vault.body(CAMP)).toBe(FRONTS.replace("[ ] Mask", "[x] Mask"));
	});

	it("writes nothing for a box left empty, except to a reward that didn't say", async () => {
		const vault = vaultWith();
		const { app } = vault;
		const groups = [questGroup(app, quests), npcGroup(app, session, npcs), rewardGroup(app, session, BODY), await portentGroup(app, campaign)];
		expect(await saveReview(app, campaign, session, groups.flatMap((g) => g?.ticks ?? []), [end("  ", "quest")])).toEqual([]);
		expect(vault.body(S)).toBe(BODY.replace("- Old bullet", "- [ ] Old bullet"));
		expect(vault.state.writes).toBe(1);
	});

	it("makes a loose end a secret of this session, or a quest", async () => {
		const vault = vaultWith();
		const ends = [end("Who paid [[Krek]]?", "secret"), end("Who paid [[Krek|the fence]]?", "quest"), end("Find Rhea", "quest")];
		expect(await saveReview(vault.app, campaign, session, [], ends)).toEqual([]);
		expect(vault.lazy(S).secrets).toEqual([{ id: "s-1", text: "Old one" }, { id: "s-new", text: "Who paid [[Krek]]?" }]);
		// What the file's name can't say is in the note.
		expect(vault.body("C/Quests/Who paid the fence.md").trim()).toBe("Who paid [[Krek|the fence]]?");
		expect(vault.lazy("C/Quests/Find Rhea.md")).toEqual({ type: "quest", campaign: L });
		expect(vault.body("C/Quests/Find Rhea.md").trim()).toBe("");
	});

	it("names what failed, saves the rest, and the next try only does what is left", async () => {
		const vault = vaultWith();
		const { app } = vault;
		const ticks = [tick(questGroup(app, quests), "Heir"), tick(npcGroup(app, session, npcs), "Krek")];
		const ends = [end("Find Rhea", "quest"), end("The mask", "secret")];
		vault.state.failFor = "C/Quests/Heir.md";
		expect(await saveReview(app, campaign, session, ticks, ends)).toEqual(["Heir"]);
		expect(vault.lazy("C/NPCs/Krek.md").status).toBe("dead");

		vault.state.failFor = null;
		const { writes } = vault.state;
		expect(await saveReview(app, campaign, session, ticks, ends)).toEqual([]);
		expect(vault.state.writes).toBe(writes + 1);
		expect(vault.lazy("C/Quests/Heir.md").status).toBe("done");
		expect(app.vault.getMarkdownFiles().filter((file) => file.basename.startsWith("Find Rhea"))).toHaveLength(1);
	});

	it("takes back a tick that an earlier try saved", async () => {
		const vault = vaultWith();
		const { app } = vault;
		const portents = await portentGroup(app, campaign);
		const ticks = [tick(npcGroup(app, session, npcs), "Krek"), tick(portents, "Mask"), tick(rewardGroup(app, session, BODY), "A ring for the smith")];
		await saveReview(app, campaign, session, ticks, []);
		for (const each of ticks) each.isTicked = false;
		expect(await saveReview(app, campaign, session, ticks, [])).toEqual([]);
		expect(vault.lazy("C/NPCs/Krek.md").status).toBeUndefined();
		expect(vault.body(CAMP)).toBe(FRONTS);
		expect(vault.body(S)).toBe(BODY);
	});

	it("says so when a line was removed elsewhere meanwhile", async () => {
		const vault = vaultWith();
		const { app } = vault;
		const ticks = [tick(rewardGroup(app, session, `${BODY}`.replace("A ring for [[Bob|the smith]]", "A crown")), "A crown")];
		expect(await saveReview(app, campaign, session, ticks, [])).toEqual(["A crown"]);
		expect(vault.body(S)).toBe(BODY);
		// Unticking it is the way out.
		ticks[0].isTicked = false;
		expect(await saveReview(app, campaign, session, ticks, [])).toEqual([]);
	});

	it("doesn't keep a session open for a reward without a box that is gone and wasn't ticked", async () => {
		const vault = vaultWith();
		const { app } = vault;
		const { ticks } = rewardGroup(app, session, BODY.replace("Old bullet", "Older bullet"));
		expect(await saveReview(app, campaign, session, ticks, [])).toEqual([]);
		expect(vault.body(S)).toBe(BODY);
	});

	it("doesn't take back what the note has come to say about a reward that wasn't touched", async () => {
		const vault = vaultWith();
		const { app } = vault;
		// Read before "Old bullet" was ticked in Prep.
		const { ticks } = rewardGroup(app, session, BODY);
		await app.vault.process(app.vault.getFileByPath(S)!, (text) => text.replace("- Old bullet", "- [x] Old bullet"));
		expect(await saveReview(app, campaign, session, ticks, [])).toEqual([]);
		expect(vault.body(S)).toBe(BODY.replace("- Old bullet", "- [x] Old bullet"));
	});

	it("doesn't tell the players what a portent or a loose end says when it can't be saved", async () => {
		const vault = vaultWith();
		const portents = await portentGroup(vault.app, campaign);
		vault.state.failFor = CAMP;
		expect(await saveReview(vault.app, campaign, session, [tick(portents, "Mask")], [])).toEqual(["a portent"]);
		vault.state.failFor = S;
		expect(await saveReview(vault.app, campaign, session, [], [end("The mayor did it", "secret"), end("So did Bob", "secret", "s-2")])).toEqual(["a loose end"]);
	});

	it("keeps links to another note from leading to a new quest, and its name in sight", async () => {
		const vault = vaultWith({ "C/Locations/Mill.md": { lazy: { type: "location", campaign: L } } });
		expect(await saveReview(vault.app, campaign, session, [], [end("Mill", "quest"), end("...and the guards?", "quest", "s-2")])).toEqual([]);
		expect(vault.lazy("C/Quests/Mill (quest).md").type).toBe("quest");
		expect(vault.body("C/Quests/and the guards.md").trim()).toBe("...and the guards?");
	});
});
