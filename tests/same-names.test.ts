import { describe, expect, it } from "vitest";
import { renameCampaign } from "../src/campaigns/campaign-actions";
import { CampaignStore } from "../src/campaigns/campaign-store";
import { createCampaignNote } from "../src/campaigns/create-campaign";
import type { CampaignModel } from "../src/campaigns/types";
import { ensureSessionZeroNote } from "../src/checklist/session-zero-files";
import { createLocationNote, createPcNote, renameEntityNote } from "../src/roster/entity-files";
import { createNextSession } from "../src/sessions/session-files";
import { DEFAULT_SETTINGS } from "../src/settings/settings";
import { fakeVault } from "./support/fake-vault";
import { notices } from "./support/obsidian";

// A campaign link is a note name, and names aren't unique: a location can be
// called what its campaign is called, and so can another campaign.

type Notes = Parameters<typeof fakeVault>[0];

const campaign = (id: string) => ({ lazy: { type: "campaign", id } });
const child = (type: string, link = "[[Mill]]", more = {}) => ({ lazy: { type, campaign: link, ...more } });

function setup(notes: Notes) {
	const vault = fakeVault(notes);
	/** The store as it is after Obsidian has caught up with the vault. */
	const store = (): CampaignStore => {
		const fresh = new CampaignStore(vault.app);
		fresh.onload();
		return fresh;
	};
	const model = (path: string): CampaignModel => store().campaigns().find((c) => c.path === path)!;
	const newSession = (path: string) => createNextSession(vault.app, DEFAULT_SETTINGS, model(path), store());
	/** Which campaign has which characters, locations and sessions. */
	const members = () =>
		Object.fromEntries(
			store()
				.campaigns()
				.map(({ path }) => [
					path,
					[...store().pcsOf(path), ...store().locationNotesOf(path)].map((note) => note.name).concat(
						store().sessionsOf(path).map((s) => `Session ${s.session}`)
					),
				])
		);
	/** Rename in Obsidian's file explorer. */
	const renameInExplorer = (from: string, to: string) => vault.app.fileManager.renameFile(vault.app.vault.getFileByPath(from)!, to);
	/** Rename a folder in another program, with Obsidian closed. */
	const moveOutside = (from: string, to: string) => {
		for (const { path } of vault.app.vault.getMarkdownFiles()) if (path.startsWith(`${from}/`)) vault.rename(path, to + path.slice(from.length));
	};
	return { vault, store, model, newSession, members, renameInExplorer, moveOutside };
}
const names = (notes: readonly { name: string }[]): string[] => notes.map((note) => note.name);

describe("a location named after its campaign", () => {
	const notes: Notes = {
		"C/Mill/Mill.md": campaign("c-1"),
		"C/Mill/Locations/Mill.md": child("location"),
		"C/Mill/Locations/Bridge.md": child("location"),
		"C/Mill/Sessions/Session 1.md": child("session", "[[Mill]]", { session: 1 }),
	};

	it("doesn't take the campaign's locations with it", () => {
		const { store } = setup(notes);
		expect(names(store().locationNotesOf("C/Mill/Mill.md"))).toEqual(["Bridge", "Mill"]);
		expect(store().sessionsOf("C/Mill/Mill.md")).toHaveLength(1);
	});

	it("gets a link that leads to the campaign in Obsidian as well, and so does every later note", async () => {
		const { vault, store, model } = setup({ "C/Mill/Mill.md": campaign("c-1") });
		await createLocationNote(vault.app, model("C/Mill/Mill.md"), "Bridge");
		await createLocationNote(vault.app, model("C/Mill/Mill.md"), "Mill");
		await createPcNote(vault.app, model("C/Mill/Mill.md"), "Ann", "");
		expect(vault.lazy("C/Mill/Locations/Bridge.md").campaign).toBe("[[Mill]]");
		expect(vault.lazy("C/Mill/Locations/Mill.md").campaign).toBe("[[C/Mill/Mill|Mill]]");
		expect(vault.lazy("C/Mill/PCs/Ann.md").campaign).toBe("[[C/Mill/Mill|Mill]]");
		expect(names(store().locationNotesOf("C/Mill/Mill.md"))).toEqual(["Bridge", "Mill"]);
		expect(names(store().pcsOf("C/Mill/Mill.md"))).toEqual(["Ann"]);
	});

	it("leaves them alone when it is renamed", async () => {
		const { vault, members } = setup(notes);
		await renameEntityNote(vault.app, "C/Mill/Locations/Mill.md", "The old mill");
		expect(members()).toEqual({ "C/Mill/Mill.md": ["Bridge", "The old mill", "Session 1"] });
		for (const path of ["Locations/Bridge", "Locations/The old mill", "Sessions/Session 1"]) {
			expect(vault.lazy(`C/Mill/${path}.md`).campaign).toBe("[[Mill]]");
		}
	});

	it("follows the campaign to its new name", async () => {
		const { vault, model, members } = setup(notes);
		expect(await renameCampaign(vault.app, model("C/Mill/Mill.md"), "Dale")).toBe(true);
		expect(members()).toEqual({ "C/Dale/Dale.md": ["Bridge", "Mill", "Session 1"] });
		expect(vault.lazy("C/Dale/Locations/Bridge.md").campaign).toBe("[[Dale]]");
	});

	it("doesn't get in the way when either is renamed in Obsidian", async () => {
		const first = setup(notes);
		await first.renameInExplorer("C/Mill/Mill.md", "C/Mill/Dale.md");
		expect(first.members()).toEqual({ "C/Mill/Dale.md": ["Bridge", "Mill", "Session 1"] });
		const second = setup(notes);
		await second.renameInExplorer("C/Mill/Locations/Mill.md", "C/Mill/Locations/The old mill.md");
		expect(second.members()).toEqual({ "C/Mill/Mill.md": ["Bridge", "The old mill", "Session 1"] });
	});

	it("renames the campaign even if one note can't be saved, and says which", async () => {
		const { vault, model, members } = setup({ ...notes, "C/Mill/Locations/Zoo.md": child("location") });
		const mill = model("C/Mill/Mill.md");
		vault.state.failFor = "C/Dale/Locations/Mill.md";
		expect(await renameCampaign(vault.app, mill, "Dale")).toBe(true);
		expect(notices.at(-1)).toMatch(/couldn't be updated in "Mill"/);
		expect(members()).toEqual({ "C/Dale/Dale.md": ["Bridge", "Mill", "Zoo", "Session 1"] });
		expect(vault.lazy("C/Dale/Locations/Zoo.md").campaign).toBe("[[Dale]]");
	});

	it("keeps its notes when a folder above is renamed outside Obsidian", async () => {
		const { vault, model, newSession, members, moveOutside } = setup({ "C/Mill/Mill.md": campaign("c-1") });
		await createLocationNote(vault.app, model("C/Mill/Mill.md"), "Mill");
		await createPcNote(vault.app, model("C/Mill/Mill.md"), "Ann", "");
		await newSession("C/Mill/Mill.md");
		vault.rename("C/Mill/PCs/Ann.md", "People/Ann.md");
		moveOutside("C", "RPG");
		expect(vault.lazy("People/Ann.md").campaign).toBe("[[C/Mill/Mill|Mill]]");
		expect(members()).toEqual({ "RPG/Mill/Mill.md": ["Ann", "Mill", "Session 1"] });
	});
});

describe("a campaign link without quotes", () => {
	it("still leads to the campaign when that is renamed: Obsidian doesn't know it as a link", async () => {
		const { vault, model, members } = setup({
			"C/Mill/Mill.md": campaign("c-1"),
			"Elsewhere/Tilly.md": { lazy: { type: "pc", campaign: [["Mill"]] } },
			"Elsewhere/Bob.md": child("pc"),
		});
		expect(members()).toEqual({ "C/Mill/Mill.md": ["Bob", "Tilly"] });
		await renameCampaign(vault.app, model("C/Mill/Mill.md"), "Weir");
		expect(Object.values(members())).toEqual([["Bob", "Tilly"]]);
		expect(vault.lazy("Elsewhere/Tilly.md").campaign).toBe("[[Weir]]");
	});
});

describe("a note whose link leads to no campaign", () => {
	it("belongs to the one that keeps its notes there, if that is clear", () => {
		const { members } = setup({
			"C/Mill/Mill.md": campaign("c-1"),
			"C/Mill/PCs/Ann.md": child("pc", "[[Gone]]"),
			"C/Mill/Ideas/Bob.md": child("pc", "[[Gone]]"),
			"C/Mill/PCs/Carl.md": child("pc", "[[Dale]]"),
			"C/Dale/Dale.md": campaign("c-2"),
			"Two/A.md": campaign("c-3"),
			"Two/B.md": campaign("c-4"),
			"Two/PCs/Dan.md": child("pc", "[[Gone]]"),
		});
		expect(members()).toEqual({ "C/Mill/Mill.md": ["Ann"], "C/Dale/Dale.md": ["Carl"], "Two/A.md": [], "Two/B.md": [] });
	});
});

describe("two campaigns of the same name", () => {
	const notes: Notes = {
		"A/Mill/Mill.md": campaign("c-1"),
		"Long name/Mill/Mill.md": campaign("c-2"),
		"A/Mill/PCs/Ann.md": child("pc"),
		"Long name/Mill/PCs/Bob.md": child("pc"),
		"Elsewhere/Carl.md": child("pc", "[[Long name/Mill/Mill|Mill]]"),
		"Elsewhere/Dan.md": child("pc", "[[long name/mill/MILL]]"),
	};

	it("each keep their own notes", () => {
		const { store } = setup(notes);
		expect(names(store().pcsOf("A/Mill/Mill.md"))).toEqual(["Ann"]);
		expect(names(store().pcsOf("Long name/Mill/Mill.md"))).toEqual(["Bob", "Carl", "Dan"]);
	});

	it("each get their own new notes", async () => {
		const { vault, store, model, newSession } = setup(notes);
		const path = "Long name/Mill/Mill.md";
		expect((await newSession(path)).path).toBe("Long name/Mill/Sessions/Session 1.md");
		await ensureSessionZeroNote(vault.app, model(path), store());
		expect(store().sessionsOf(path)).toHaveLength(1);
		expect(store().sessionsOf("A/Mill/Mill.md")).toHaveLength(0);
		expect(store().sessionZeroOf(path)?.path).toBe("Long name/Mill/Session zero.md");
		expect(vault.lazy("Long name/Mill/Sessions/Session 1.md").campaign).toBe("[[Long name/Mill/Mill|Mill]]");
	});

	it("still belong together when one is inside the other's folder", () => {
		const { store } = setup({
			"Mill.md": campaign("c-1"),
			"Old/Mill.md": campaign("c-2"),
			"PCs/Ann.md": child("pc"),
			"Old/PCs/Bob.md": child("pc"),
		});
		expect(names(store().pcsOf("Mill.md"))).toEqual(["Ann"]);
		expect(names(store().pcsOf("Old/Mill.md"))).toEqual(["Bob"]);
	});

	it("don't swap a note whose link has an old path: the first one has it, as in 0.9.0", async () => {
		const { vault, model, store } = setup({
			"A/Long/Mill/Mill.md": campaign("c-1"),
			"B/Mill.md": campaign("c-2"),
			"People/Ann.md": child("pc", "[[Old/Mill/Mill|Mill]]"),
		});
		expect(names(store().pcsOf("A/Long/Mill/Mill.md"))).toEqual(["Ann"]);
		await renameCampaign(vault.app, model("B/Mill.md"), "Dell");
		expect(vault.lazy("People/Ann.md").campaign).toBe("[[Old/Mill/Mill|Mill]]");
	});

	it("keep their own notes when one of them is renamed", async () => {
		const { vault, model, members } = setup(notes);
		await renameCampaign(vault.app, model("A/Mill/Mill.md"), "Dale");
		expect(members()).toEqual({ "A/Dale/Dale.md": ["Ann"], "Long name/Mill/Mill.md": ["Bob", "Carl", "Dan"] });
		expect(vault.lazy("A/Dale/PCs/Ann.md").campaign).toBe("[[Dale]]");
		expect(vault.lazy("Long name/Mill/PCs/Bob.md").campaign).toBe("[[Mill]]");
	});
});

describe("a name that can't be a file name", () => {
	it("still gives notes that belong to the campaign", async () => {
		const { vault, store } = setup({});
		const name = "Mill: the #1 ruin?";
		const { file, id } = await createCampaignNote(vault.app, "C", name, "");
		await createPcNote(vault.app, { id, name, path: file.path, status: "active" }, "Ann", "");
		expect(names(store().pcsOf(file.path))).toEqual(["Ann"]);
	});
});

describe("a campaign with a # in its name, which 0.6.1 allowed", () => {
	const notes: Notes = {
		"C/Adventure #2/Adventure #2.md": campaign("c-1"),
		"C/Adventure #2/PCs/Ann.md": child("pc", "[[Adventure #2]]"),
		"C/Adventure #2/Sessions/Session 1.md": child("session", "[[Adventure #2]]", { session: 1 }),
	};

	it("has its notes, and gets new ones", async () => {
		const { newSession, members } = setup(notes);
		expect((await newSession("C/Adventure #2/Adventure #2.md")).path).toBe("C/Adventure #2/Sessions/Session 2.md");
		expect(members()).toEqual({ "C/Adventure #2/Adventure #2.md": ["Ann", "Session 2", "Session 1"] });
	});

	it("can be renamed", async () => {
		const { vault, model, members } = setup(notes);
		await renameCampaign(vault.app, model("C/Adventure #2/Adventure #2.md"), "Dale");
		expect(members()).toEqual({ "C/Dale/Dale.md": ["Ann", "Session 1"] });
		expect(vault.lazy("C/Dale/PCs/Ann.md").campaign).toBe("[[Dale]]");
	});

	it("doesn't put the # into the name of a session", async () => {
		const { newSession } = setup({ ...notes, "C/Adventure #2/Sessions/Session 2.md": { body: "Just notes" } });
		expect((await newSession("C/Adventure #2/Adventure #2.md")).path).toBe("C/Adventure #2/Sessions/Session 2 (Adventure 2).md");
	});
});

describe("New session when the note's name is taken", () => {
	const mill = { "C/Mill.md": campaign("c-1") };

	it("takes another name if the note is something else, and says so", async () => {
		for (const other of [{ body: "Just notes" }, child("session", "[[Other]]", { session: 1 }), { lazy: { type: "npc" } }]) {
			const { vault, store, newSession } = setup({ ...mill, "C/Other.md": campaign("c-2"), "C/Sessions/Session 1.md": other });
			const before = vault.text("C/Sessions/Session 1.md");
			expect((await newSession("C/Mill.md")).path).toBe("C/Sessions/Session 1 (Mill).md");
			expect(notices.at(-1)).toContain('"Session 1 (Mill)"');
			expect(vault.text("C/Sessions/Session 1.md")).toBe(before);
			expect(store().sessionsOf("C/Mill.md").map((s) => s.session)).toEqual([1]);
			expect((await newSession("C/Mill.md")).path).toBe("C/Sessions/Session 2.md");
		}
	});

	it("keeps looking until a name is free", async () => {
		const taken = { "C/Sessions/Session 1.md": { body: "" }, "C/Sessions/Session 1 (Mill).md": { body: "" } };
		const { newSession } = setup({ ...mill, ...taken });
		expect((await newSession("C/Mill.md")).path).toBe("C/Sessions/Session 1 (Mill) 2.md");
	});

	it("opens it if it is this session, which the store hasn't seen yet", async () => {
		const { vault, model, store } = setup(mill);
		const before = store();
		const first = await createNextSession(vault.app, DEFAULT_SETTINGS, model("C/Mill.md"), before);
		const second = await createNextSession(vault.app, DEFAULT_SETTINGS, model("C/Mill.md"), before);
		expect(second.path).toBe(first.path);
		expect(vault.state.writes).toBe(1);
	});

	it("doesn't open an older session that was renumbered", async () => {
		const { vault, newSession } = setup({
			...mill,
			"C/Sessions/Session 3.md": child("session", "[[Mill]]", { session: 2 }),
			"C/Sessions/Session 4.md": child("session", "[[Mill]]", { session: 3, status: "played" }),
		});
		const made = await newSession("C/Mill.md");
		expect(made.path).toBe("C/Sessions/Session 4 (Mill).md");
		expect(vault.lazy(made.path).session).toBe(4);
	});

	it("sees names and folders written in other capitals, as Windows and macOS do", async () => {
		const { newSession } = setup({ ...mill, "C/sessions/session 1.md": { body: "Just notes" } });
		expect((await newSession("C/Mill.md")).path).toBe("C/sessions/Session 1 (Mill).md");
	});
});
