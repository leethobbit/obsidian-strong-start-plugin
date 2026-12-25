import { describe, expect, it } from "vitest";
import { applyLazyPatch, patchLazyFrontmatter, withEdits } from "../src/lib/frontmatter";
import { MONSTER_CODEC } from "../src/dnd5e/monster-schema";
import { NPC_CODEC } from "../src/roster/entity-schema";
import { SESSION_CODEC } from "../src/sessions/session-schema";
import { fakeVault } from "./support/fake-vault";

const session = (extra: Record<string, unknown> = {}) => ({
	lazyCampaign: { type: "session", campaign: "[[Camp]]", session: 3, ...extra } as Record<string, unknown>,
});

describe("applyLazyPatch", () => {
	it("writes the field the edit changed and leaves the rest as it is in the file", () => {
		const note = session({ session: "3", date: "next Friday", npcs: ["Ann", 7], future: { a: 1 }, secrets: "todo" });
		applyLazyPatch(note, SESSION_CODEC, (fm) => ({ ...fm, stepsDone: [...fm.stepsDone, "scenes"] }));
		expect(note.lazyCampaign).toEqual({
			type: "session",
			campaign: "[[Camp]]",
			session: "3",
			date: "next Friday",
			npcs: ["Ann", 7],
			future: { a: 1 },
			secrets: "todo",
			stepsDone: ["scenes"],
		});
	});

	it("deletes a cleared field", () => {
		const note = session({ date: "2026-01-02", status: "played" });
		const next = applyLazyPatch(note, SESSION_CODEC, (fm) => ({ ...fm, date: undefined, status: "prep" as const }));
		expect(note.lazyCampaign).toEqual({ type: "session", campaign: "[[Camp]]", session: 3 });
		expect(next?.status).toBe("prep");
	});

	it("leaves a note of another type alone", () => {
		const note = { lazyCampaign: { type: "location", campaign: "[[Camp]]" } };
		expect(applyLazyPatch(note, NPC_CODEC, (fm) => ({ ...fm, role: "smith" }), { campaign: "[[Camp]]" })).toBeNull();
		expect(note).toEqual({ lazyCampaign: { type: "location", campaign: "[[Camp]]" } });
	});

	it("fills in the campaign link only when the note has none", () => {
		const blank: Record<string, unknown> = { tags: ["npc"] };
		applyLazyPatch(blank, NPC_CODEC, (fm) => ({ ...fm, role: "smith" }), { campaign: "[[Camp]]" });
		expect(blank).toEqual({ tags: ["npc"], lazyCampaign: { type: "npc", campaign: "[[Camp]]", role: "smith" } });

		const linked = { lazyCampaign: { type: "npc", campaign: "[[Old]]" } };
		applyLazyPatch(linked, NPC_CODEC, (fm) => ({ ...fm, role: "smith" }), { campaign: "[[Camp]]" });
		expect(linked.lazyCampaign.campaign).toBe("[[Old]]");

		expect(applyLazyPatch({}, NPC_CODEC, (fm) => fm)).toBeNull();
	});

	it("writes a field the note lacks when the edit changes what it would read as", () => {
		const monster = (extra: Record<string, unknown>) => ({
			lazyCampaign: { type: "monster", campaign: "[[Camp]]", cr: 1, ...extra } as Record<string, unknown>,
		});
		// AC 12 comes from the table for CR 1; CR 2 would make it 13.
		const note = monster({ hp: 40, abilities: "strong" });
		const next = applyLazyPatch(note, MONSTER_CODEC, (fm) => ({ ...fm, cr: 2 }));
		expect(next?.ac).toBe(12);
		expect(MONSTER_CODEC.read(note.lazyCampaign)).toEqual(next);
		expect(note.lazyCampaign).toMatchObject({ cr: 2, ac: 12, hp: 40, abilities: "strong" });

		const untouched = monster({});
		applyLazyPatch(untouched, MONSTER_CODEC, (fm) => ({ ...fm, flavor: "Large fiend" }));
		expect(untouched.lazyCampaign).toEqual({ type: "monster", campaign: "[[Camp]]", cr: 1, flavor: "Large fiend" });
	});
});

describe("patchLazyFrontmatter", () => {
	it("throws when the note is gone or holds something else, so the caller can say so", async () => {
		const vault = fakeVault({ "a.md": { lazy: { type: "location", campaign: "[[Camp]]" } } });
		await expect(patchLazyFrontmatter(vault.app, "a.md", NPC_CODEC, (fm) => fm)).rejects.toThrow("No readable npc data");
		await expect(patchLazyFrontmatter(vault.app, "b.md", NPC_CODEC, (fm) => fm)).rejects.toThrow("Note not found");
	});
});

describe("withEdits", () => {
	const opened = { role: "smith", location: undefined, status: "alive" as const };

	it("applies only what the form changed", () => {
		const onDisk = { campaign: "[[Camp]]", role: "smith", location: "[[Mill]]", status: "dead" as const };
		expect(withEdits(onDisk, opened, { ...opened, role: "baker" })).toEqual({ ...onDisk, role: "baker" });
	});

	it("clears what the form cleared, by blanking it or by dropping it", () => {
		const onDisk = { campaign: "[[Camp]]", role: "smith", status: "alive" as const };
		expect(withEdits(onDisk, opened, { ...opened, role: undefined }).role).toBeUndefined();
		expect(withEdits(onDisk, opened, { status: "alive" }).role).toBeUndefined();
	});
});
