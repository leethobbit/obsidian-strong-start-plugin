import { describe, expect, it } from "vitest";
import { applyLazyPatch, type LazyCodec } from "../src/lib/frontmatter";
import { NPC_CODEC, readLocationFm, readNpcFm, readPcFm, readQuestFm } from "../src/roster/entity-schema";
import { addZeroItem, readSessionZeroFm, removeZeroItem, SESSION_ZERO_CODEC, setZeroDone } from "../src/checklist/session-zero-schema";
import { MONSTER_CODEC, readMonsterFm } from "../src/dnd5e/monster-schema";
import { carryForward } from "../src/sessions/carryover";
import { archiveSecret, editSecretText, revealSecret } from "../src/sessions/secrets-ops";
import { readSessionFm, SESSION_CODEC, type SessionFm } from "../src/sessions/session-schema";
import type { SessionModel } from "../src/sessions/types";

// What GMs really type into a note's properties. All of it has to be shown if
// it can be, and none of it may be gone after the plugin saves something.

/** The plugin data of a note after one edit to it. */
function edit<T>(codec: LazyCodec<T>, data: Record<string, unknown>, change: (model: T) => T): Record<string, unknown> {
	const note = { lazyCampaign: { type: codec.type, campaign: "[[Camp]]", ...data } as Record<string, unknown> };
	expect(applyLazyPatch(note, codec, change)).not.toBeNull();
	return note.lazyCampaign;
}
const zero = (data: Record<string, unknown>) => readSessionZeroFm({ campaign: "[[Camp]]", ...data });
const session = (data: Record<string, unknown>) => readSessionFm({ campaign: "[[Camp]]", session: 1, ...data })!;
const addNpc = (fm: SessionFm): SessionFm => ({ ...fm, npcs: [...fm.npcs, "Dan"] });

describe("links written by hand", () => {
	// `campaign: [[Mill]]` without quotes: YAML makes a list in a list of it.
	const campaign = [["Mill"]];

	it("puts a note in its campaign without quotes too", () => {
		const read = [readSessionFm, readSessionZeroFm, readPcFm, readNpcFm, readLocationFm, readQuestFm];
		for (const reader of read) expect(reader({ campaign })?.campaign).toBe("[[Mill]]");
		expect(readMonsterFm({ campaign, cr: 1 })?.campaign).toBe("[[Mill]]");
		expect(readSessionFm({ campaign: [["C/Mill/Mill|Mill"]] })?.campaign).toBe("[[C/Mill/Mill|Mill]]");
		for (const nothing of [[], [[]], [""], null, 3, {}]) expect(readSessionFm({ campaign: nothing })).toBeNull();
	});

	it("shows an NPC's location, and leaves both as they are written", () => {
		const npc = { campaign, location: [["Harbor"]], role: "smith" };
		expect(readNpcFm(npc)).toMatchObject({ campaign: "[[Mill]]", location: "[[Harbor]]" });
		expect(edit(NPC_CODEC, npc, (fm) => ({ ...fm, status: "dead" }))).toEqual({ type: "npc", ...npc, status: "dead" });
	});
});

describe("lists written by hand", () => {
	it("reads a single value as a list of one", () => {
		expect(zero({ lines: "spiders", veils: "gore, torture", done: "safety-discussion" })).toEqual({
			campaign: "[[Camp]]",
			lines: ["spiders"],
			veils: ["gore, torture"],
			done: ["safety-discussion"],
		});
		expect(session({ npcs: "[[Ann]]", stepsDone: "scenes" })).toMatchObject({ npcs: ["[[Ann]]"], stepsDone: ["scenes"] });
	});

	it("reads an unquoted colon, which YAML makes an object of, as the text it was", () => {
		expect(zero({ lines: [{ Violence: "off-screen only" }, { "Harm to": null }, 1984] })?.lines).toEqual([
			"Violence: off-screen only",
			"Harm to:",
			"1984",
		]);
		expect(zero({ lines: { Violence: "off-screen only" } })?.lines).toEqual(["Violence: off-screen only"]);
		expect(zero({ lines: { Violence: "off-screen only", Spiders: true } })?.lines).toEqual(["Violence: off-screen only, Spiders: true"]);
	});

	it("reads unquoted links and lists in a line, which YAML makes lists of", () => {
		// `- [[Ann]]`, `- [[Bob|the smith]]`, `- [spiders, snakes]`
		expect(session({ npcs: [[["Ann"]], [["Bob|the smith"]]] }).npcs).toEqual(["[[Ann]]", "[[Bob|the smith]]"]);
		expect(zero({ lines: [["spiders", "snakes"]] })?.lines).toEqual(["spiders, snakes"]);
	});

	it("reads nothing from an empty field", () => {
		for (const lines of [undefined, null, "", " ", [], [null, ""], false, {}]) expect(zero({ lines })?.lines).toEqual([]);
	});

	it("keeps a single safety line when another is added", () => {
		expect(edit(SESSION_ZERO_CODEC, { lines: "spiders" }, (fm) => addZeroItem(fm, "lines", "gore")).lines).toEqual(["spiders", "gore"]);
	});

	it("leaves the items an edit doesn't touch as they are written", () => {
		const lines = [{ Violence: "off-screen only" }, 1984, "spiders"];
		const unfinished = { "Harm to": null };
		expect(edit(SESSION_ZERO_CODEC, { lines: [unfinished] }, (fm) => addZeroItem(fm, "lines", "gore")).lines).toEqual([unfinished, "gore"]);
		expect(edit(SESSION_ZERO_CODEC, { lines: unfinished }, (fm) => addZeroItem(fm, "lines", "gore")).lines).toEqual([unfinished, "gore"]);
		expect(edit(SESSION_ZERO_CODEC, { lines }, (fm) => addZeroItem(fm, "lines", "gore")).lines).toEqual([...lines, "gore"]);
		expect(edit(SESSION_ZERO_CODEC, { lines }, (fm) => removeZeroItem(fm, "lines", "spiders")).lines).toEqual(lines.slice(0, 2));
		expect(edit(SESSION_ZERO_CODEC, { lines }, (fm) => removeZeroItem(fm, "lines", "Violence: off-screen only")).lines).toEqual([1984, "spiders"]);
		expect(edit(SESSION_ZERO_CODEC, { lines, veils: "gore" }, (fm) => setZeroDone(fm, "build-characters", true))).toMatchObject({ lines, veils: "gore" });
	});

	it("keeps what it can't read, in its place", () => {
		const odd = { name: "Bob", role: "smith" };
		expect(edit(SESSION_CODEC, { npcs: [["x"], "Ann", odd, "Carl", null] }, addNpc).npcs).toEqual([["x"], "Ann", odd, "Carl", "Dan"]);
		const withoutAnn = (fm: SessionFm): SessionFm => ({ ...fm, npcs: fm.npcs.filter((npc) => npc !== "Ann") });
		expect(edit(SESSION_CODEC, { npcs: ["Zed", "Ann", odd, "Carl"] }, withoutAnn).npcs).toEqual(["Zed", odd, "Carl"]);
		expect(edit(SESSION_CODEC, { npcs: ["Ann", odd] }, withoutAnn).npcs).toEqual([odd]);
		expect(edit(SESSION_CODEC, { npcs: odd }, addNpc).npcs).toEqual([odd, "Dan"]);
	});

	it("follows a new order", () => {
		const reverse = (fm: SessionFm): SessionFm => ({ ...fm, npcs: [...fm.npcs].reverse() });
		expect(edit(SESSION_CODEC, { npcs: ["Ann", 7, "Carl"] }, reverse).npcs).toEqual(["Carl", 7, "Ann"]);
	});

	it("deletes the field when the last item goes", () => {
		expect(edit(SESSION_ZERO_CODEC, { lines: "spiders" }, (fm) => removeZeroItem(fm, "lines", "spiders"))).not.toHaveProperty("lines");
	});

	it("keeps a monster's unknown abilities, and the way known ones are written", () => {
		const data = { cr: 1, abilities: ["STR", "luck"], features: "knockdown" };
		const next = edit(MONSTER_CODEC, data, (fm) => ({ ...fm, abilities: [...fm.abilities, "con" as const], features: [...fm.features, "new"] }));
		expect(next).toMatchObject({ abilities: ["STR", "luck", "con"], features: ["knockdown", "new"] });
	});
});

describe("secrets written by hand", () => {
	const reveal = (index: number) => (fm: SessionFm): SessionFm => ({ ...fm, secrets: revealSecret(fm.secrets, fm.secrets[index].id) });

	it("reads secrets without an id, and gives each the same one every time", () => {
		const secrets = ["The mill is haunted", { text: "Elba lies", note: "p. 12", revealed: true }, { "The ring": "cursed" }];
		const read = session({ secrets }).secrets;
		expect(read.map((secret) => secret.text)).toEqual(["The mill is haunted", "Elba lies", "The ring: cursed"]);
		expect(read[1]).toMatchObject({ note: "p. 12", revealed: true });
		expect(new Set(read.map((secret) => secret.id)).size).toBe(3);
		for (const { id } of read) expect(id).toMatch(/^s-[0-9a-z]+$/);
		expect(session({ secrets: [...secrets].reverse() }).secrets.map((secret) => secret.id).reverse()).toEqual(read.map((secret) => secret.id));
		expect(session({ secrets: "The mill is haunted" }).secrets).toEqual([read[0]]);
	});

	it("keeps them all when one is edited", () => {
		const secrets = ["The mill is haunted", { text: "Elba lies" }, { id: "s-1", text: "Known" }];
		const after = edit(SESSION_CODEC, { secrets }, reveal(2));
		expect(after.secrets).toEqual([secrets[0], secrets[1], { id: "s-1", text: "Known", revealed: true }]);
	});

	it("writes the id down as soon as such a secret changes, so rewording it doesn't make it another one", () => {
		const secrets = ["The mill is haunted", { text: "Elba lies", page: 12 }];
		const [mill, elba] = session({ secrets }).secrets;
		const reworded = edit(SESSION_CODEC, { secrets }, (fm) => ({ ...fm, secrets: editSecretText(fm.secrets, elba.id, "Elba tells the truth") }));
		expect(reworded.secrets).toEqual([secrets[0], { id: elba.id, text: "Elba tells the truth", page: 12 }]);
		expect(edit(SESSION_CODEC, { secrets }, reveal(0)).secrets).toEqual([{ id: mill.id, text: mill.text, revealed: true }, secrets[1]]);
		expect(edit(SESSION_CODEC, { secrets: [{ text: "Elba lies" }] }, reveal(0)).secrets).toEqual([{ id: elba.id, text: "Elba lies", revealed: true }]);
	});

	it("keeps fields it doesn't know, and values it can't read, inside a secret", () => {
		const row = { id: "s-1", text: "Known", page: 12, shared: false, tags: ["a", ""], note: 7 };
		expect(edit(SESSION_CODEC, { secrets: [row] }, reveal(0)).secrets).toEqual([{ ...row, revealed: true }]);
		const cleared = edit(SESSION_CODEC, { secrets: [{ ...row, revealed: true }] }, (fm) => ({
			...fm,
			secrets: fm.secrets.map((secret) => ({ ...secret, revealed: undefined })),
		}));
		expect(cleared.secrets).toEqual([row]);
	});

	it("keeps rows it shows nothing of: no text, or an id that is already taken", () => {
		const secrets = [{ id: "s-1", text: "Known" }, { revealed: true }, { id: "s-1", text: "Copied, id and all" }];
		expect(session({ secrets }).secrets).toHaveLength(1);
		expect(edit(SESSION_CODEC, { secrets }, reveal(0)).secrets).toEqual([{ ...secrets[0], revealed: true }, secrets[1], secrets[2]]);
		const removed = edit(SESSION_CODEC, { secrets }, (fm) => ({ ...fm, secrets: [] }));
		expect(removed.secrets).toEqual([secrets[1], secrets[2]]);
	});

	it("carries them forward under the same id, once", () => {
		const at = (n: number, secrets: unknown): SessionModel => ({ ...session({ session: n, secrets }), path: `${n}.md` });
		const first = at(1, ["The mill is haunted"]);
		const carried = carryForward([first]);
		expect(carried).toEqual([{ id: first.secrets[0].id, text: "The mill is haunted" }]);
		expect(carryForward([first, at(2, archiveSecret(carried, carried[0].id))])).toEqual([]);
		expect(carryForward([first, at(2, "The mill is haunted")])).toEqual(carried);
	});
});
