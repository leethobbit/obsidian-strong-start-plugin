import { describe, expect, it } from "vitest";
import { CAMPAIGN_CODEC } from "../src/campaigns/campaign-schema";
import { SESSION_ZERO_CODEC } from "../src/checklist/session-zero-schema";
import { MONSTER_CODEC } from "../src/dnd5e/monster-schema";
import { applyLazyPatch, type LazyCodec } from "../src/lib/frontmatter";
import { createRng } from "../src/lib/rng";
import { LOCATION_CODEC, NPC_CODEC, PC_CODEC, QUEST_CODEC } from "../src/roster/entity-schema";
import { SESSION_CODEC } from "../src/sessions/session-schema";
import { PACK_CODEC } from "../src/tables/pack-schema";
import { TABLE_CODEC } from "../src/tables/table-schema";

// Whatever a GM, a template or another plugin put into a field, an edit to one
// field leaves all others exactly as they are, and an edit to one entry of a
// list leaves the other entries.

const CODECS = [
	CAMPAIGN_CODEC,
	SESSION_CODEC,
	SESSION_ZERO_CODEC,
	PC_CODEC,
	NPC_CODEC,
	LOCATION_CODEC,
	QUEST_CODEC,
	MONSTER_CODEC,
	TABLE_CODEC,
	PACK_CODEC,
] as unknown as LazyCodec<Record<string, unknown>>[];

/** Without these a note isn't read at all. */
const REQUIRED = { id: "c-1", campaign: "[[Camp]]", cr: 2 };

const JUNK: readonly unknown[] = [
	null, "", " ", 0, 7, -1.5, true, false, "text", "[[Ann]]", "2026-01-02", [], [null], [""], ["a", 7, null, "a"], [["x"], { y: 1 }],
	{}, { x: 1 }, { "Harm to": null }, [{ id: "s-1", text: "One" }, { id: "s-1", text: "Two" }, { text: "No id", page: 3 }, { id: 5 }, "Bare"],
	[{ id: "s-2", revealed: "yes", archived: true, extra: [""] }, { revealed: true }], ["str", "LUCK", "Con"],
];

function messyNote(codec: LazyCodec<Record<string, unknown>>, pick: () => unknown): Record<string, unknown> {
	const model = codec.read(REQUIRED);
	const known = model === null ? [] : Object.keys(codec.write(model));
	const lazy: Record<string, unknown> = {};
	for (const key of [...known, "unknown", "tags"]) if (key !== "type") lazy[key] = pick();
	return { ...lazy, type: codec.type, ...Object.fromEntries(Object.entries(REQUIRED).filter(([key]) => known.includes(key))) };
}

describe("messy YAML", () => {
	const rng = createRng(20);
	const pick = (): unknown => JUNK[Math.floor(rng() * JUNK.length)];

	for (const codec of CODECS) {
		it(`${codec.type}: an edit changes nothing else`, () => {
			for (let run = 0; run < 400; run++) {
				const lazy = messyNote(codec, pick);
				const before = structuredClone(lazy);
				const note = { lazyCampaign: lazy };
				expect(applyLazyPatch(note, codec, (model) => ({ ...model }))).not.toBeNull();
				expect(note.lazyCampaign).toEqual(before);

				const model = codec.read(lazy)!;
				const lists = Object.keys(model).filter((key) => Array.isArray(model[key]));
				for (const list of lists) {
					const entry = list === "secrets" ? { id: "s-new", text: "New" } : list === "abilities" ? "wis" : "New";
					const edited = { lazyCampaign: structuredClone(before) };
					applyLazyPatch(edited, codec, (fm) => ({ ...fm, [list]: [...(fm[list] as unknown[]), entry] }));
					const { [list]: now, ...rest } = edited.lazyCampaign;
					const { [list]: was, ...others } = before;
					expect(rest).toEqual(others);
					const isBlank = (item: unknown) => /^(null|"\s*"|false|\[\]|\{\}|\[(null|"")\])$/.test(JSON.stringify(item));
					const kept = (Array.isArray(was) ? was : [was]).filter((item) => item !== undefined && !isBlank(item));
					expect(now).toEqual([...kept, entry]);
				}
			}
		});
	}
});
