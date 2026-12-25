import { describe, expect, it } from "vitest";
import { ensureSessionZeroNote, patchSessionZero, sessionZeroFrom, sessionZeroPath } from "../src/checklist/session-zero-files";
import { addZeroItem, removeZeroItem, setZeroDone } from "../src/checklist/session-zero-schema";
import { CampaignStore } from "../src/campaigns/campaign-store";
import type { CampaignModel } from "../src/campaigns/types";
import { fakeVault } from "./support/fake-vault";

const camp: CampaignModel = { id: "c-1", name: "Camp", path: "Camp/Camp.md", status: "active" };
const PATH = "Camp/Session zero.md";
const campaign = { [camp.path]: { lazy: { type: "campaign", id: "c-1" } } };

function setup(notes: Parameters<typeof fakeVault>[0]) {
	const vault = fakeVault({ ...campaign, ...notes });
	const store = new CampaignStore(vault.app);
	store.onload();
	return { vault, store };
}

describe("session zero edits", () => {
	const fm = { campaign: "[[Camp]]", done: ["a"], lines: ["spiders"], veils: [] };

	it("apply to what the note has, and twice is the same as once", () => {
		const twice = <T>(change: (value: T) => T, value: T) => change(change(value));
		expect(twice((x) => setZeroDone(x, "b", true), fm).done).toEqual(["a", "b"]);
		expect(twice((x) => setZeroDone(x, "a", false), fm).done).toEqual([]);
		expect(twice((x) => addZeroItem(x, "lines", "gore"), fm).lines).toEqual(["spiders", "gore"]);
		expect(twice((x) => removeZeroItem(x, "lines", "spiders"), fm).lines).toEqual([]);
	});
});

describe("patchSessionZero", () => {
	it("keeps a line another device added since the panel was drawn", async () => {
		const lazy = { type: "session-zero", campaign: "[[Camp]]", lines: ["spiders", "harm to children"] };
		const { vault, store } = setup({ [PATH]: { lazy } });
		const now = await patchSessionZero(vault.app, PATH, camp, store, (fm) => setZeroDone(fm, "a", true));
		expect(now.lines).toEqual(["spiders", "harm to children"]);
		expect(vault.lazy(PATH)).toEqual({ ...lazy, done: ["a"] });
	});

	it("links a note whose link is broken, keeping its lines and veils", async () => {
		const { vault, store } = setup({
			[PATH]: { lazy: { type: "session-zero", campaign: "[[Old name]]", lines: ["spiders"], veils: ["torture"] } },
		});
		expect(sessionZeroFrom(vault.text(PATH) ?? "", camp).lines).toEqual(["spiders"]);
		await patchSessionZero(vault.app, PATH, camp, store, (fm) => setZeroDone(fm, "a", true));
		expect(vault.lazy(PATH)).toEqual({
			type: "session-zero",
			campaign: "[[Camp]]",
			lines: ["spiders"],
			veils: ["torture"],
			done: ["a"],
		});
	});

	it("takes over a note without plugin data", async () => {
		const { vault, store } = setup({ [PATH]: { body: "## Expectations\nWeekly\n" } });
		await patchSessionZero(vault.app, PATH, camp, store, (fm) => addZeroItem(fm, "veils", "torture"));
		expect(vault.lazy(PATH)).toEqual({ type: "session-zero", campaign: "[[Camp]]", veils: ["torture"] });
		expect(vault.body(PATH)).toContain("Weekly");
	});

	it("creates the note where sessionZeroPath said it would be", async () => {
		const { vault, store } = setup({});
		expect(sessionZeroPath(vault.app, camp, store)).toBe(PATH);
		expect((await ensureSessionZeroNote(vault.app, camp, store)).path).toBe(PATH);
	});

	it("leaves the note of another campaign in the same folder alone", async () => {
		const lazy = { type: "session-zero", campaign: "[[Two]]", lines: ["spiders"] };
		const two = { ...camp, id: "c-2", name: "Two", path: "Camp/Two.md" };
		const { vault, store } = setup({ [PATH]: { lazy }, [two.path]: { lazy: { type: "campaign", id: "c-2" } } });

		expect(sessionZeroPath(vault.app, two, store)).toBe(PATH);
		const own = await ensureSessionZeroNote(vault.app, camp, store);
		expect(own.path).toBe("Camp/Session zero (Camp).md");
		expect(vault.lazy(PATH)).toEqual(lazy);
	});
});
