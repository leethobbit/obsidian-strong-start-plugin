import { describe, expect, it } from "vitest";
import { renameCampaign } from "../src/campaigns/campaign-actions";
import { dropPackLink, setPackUsed } from "../src/campaigns/campaign-files";
import { CampaignStore } from "../src/campaigns/campaign-store";
import { createCampaignNote } from "../src/campaigns/create-campaign";
import { renameEntityNote } from "../src/roster/entity-files";
import { fakeVault } from "./support/fake-vault";
import { notices } from "./support/obsidian";

const DARK = "Packs/Dark/Dark.md";
const SEA = "Packs/Sea/Sea.md";
const MILL = "C/Mill/Mill.md";

const pack = { lazy: { type: "pack" } };
const campaign = (packs?: unknown) => ({ lazy: { type: "campaign", id: "c-1", ...(packs === undefined ? {} : { packs }) }, body: "Text" });

function setup(notes: Parameters<typeof fakeVault>[0]) {
	const vault = fakeVault({ [DARK]: pack, [SEA]: pack, ...notes });
	const store = (): CampaignStore => {
		const fresh = new CampaignStore(vault.app);
		fresh.onload();
		return fresh;
	};
	const model = (path = MILL) => store().campaigns().find((c) => c.path === path)!;
	const packsOf = (path = MILL) => store().packsOf(model(path));
	const use = (path: string, on: boolean) => setPackUsed(vault.app, store(), model(), path, on);
	return { vault, store, model, packsOf, use };
}

describe("a campaign's packs", () => {
	it("are what its links lead to, in its own order, each once", () => {
		const packsOf = (packs: unknown) => setup({ [MILL]: campaign(packs) }).packsOf();
		expect(packsOf(["[[Sea]]", "[[Dark]]"])).toEqual([SEA, DARK]);
		expect(packsOf(["[[Dark]]", "[[Packs/Dark/Dark|Dark]]", "[[Gone]]"])).toEqual([DARK]);
		expect(packsOf("[[Dark]]")).toEqual([DARK]);
		expect(packsOf([["Dark"]])).toEqual([DARK]);
		expect(packsOf(undefined)).toEqual([]);
	});

	it("aren't the campaign, or a place, of the same name", () => {
		const { packsOf } = setup({ "C/Dark/Dark.md": campaign(["[[Dark]]"]), "C/Dark/Locations/Sea.md": { lazy: { type: "location", campaign: "[[Dark]]" } } });
		expect(packsOf("C/Dark/Dark.md")).toEqual([DARK]);
		// What Obsidian makes of that link when a third note called Dark is renamed.
		expect(setup({ "C/Dark/Dark.md": campaign(["[[C/Dark/Dark|Dark]]"]) }).packsOf("C/Dark/Dark.md")).toEqual([DARK]);
	});

	it("aren't guessed: a path that leads nowhere isn't another pack of that name", () => {
		const { vault, packsOf } = setup({ [MILL]: campaign(["[[Packs/Daggerheart/Pack|Pack]]"]), "Packs/Shadowdark/Pack.md": pack });
		expect(packsOf()).toEqual([]);
		vault.rename("Packs/Shadowdark/Pack.md", "Packs/Daggerheart/Pack.md");
		expect(packsOf()).toEqual(["Packs/Daggerheart/Pack.md"]);
	});

	it("aren't guessed either while the pack's own note can't be read as one", () => {
		for (const broken of [{ body: "No frontmatter" }, { lazy: { type: "pakc" } }]) {
			const notes = { [MILL]: campaign(["[[Packs/Daggerheart/Pack|Pack]]"]), "Packs/Daggerheart/Pack.md": broken, "Packs/Shadowdark/Pack.md": pack };
			expect(setup(notes).packsOf()).toEqual([]);
		}
	});

	it("work without quotes, also with a path", () => {
		expect(setup({ [MILL]: campaign([["Packs/Dark/Dark|Dark"]]) }).packsOf()).toEqual([DARK]);
	});
});

describe("ticking a pack", () => {
	it("off takes every link to it away, however they are written", async () => {
		const { vault, use } = setup({ [MILL]: campaign(["[[Dark]]", "[[Sea]]", "[[Packs/Dark/Dark|Dark]]", "Dark"]) });
		await use(DARK, false);
		expect(vault.lazy(MILL).packs).toEqual(["[[Sea]]"]);
	});

	it("adds one link, and unticking removes the field with the last one", async () => {
		const { vault, packsOf, use } = setup({ [MILL]: campaign() });
		await use(DARK, true);
		await use(SEA, true);
		await use(DARK, true);
		expect(vault.lazy(MILL)).toEqual({ type: "campaign", id: "c-1", packs: ["[[Packs/Dark/Dark|Dark]]", "[[Packs/Sea/Sea|Sea]]"] });
		await use(DARK, false);
		expect(packsOf()).toEqual([SEA]);
		await use(SEA, false);
		expect(vault.lazy(MILL)).toEqual({ type: "campaign", id: "c-1" });
		expect(vault.body(MILL)).toBe("Text");
	});

	it("leaves the other entries as they are written", async () => {
		const mine = ["[[Gone]]", { odd: { very: true } }, "[[Packs/Dark/Dark|my dark one]]"];
		const { vault, use } = setup({ [MILL]: campaign(mine) });
		await use(SEA, true);
		expect(vault.lazy(MILL).packs).toEqual([...mine, "[[Packs/Sea/Sea|Sea]]"]);
		await use(DARK, false);
		expect(vault.lazy(MILL).packs).toEqual([mine[0], mine[1], "[[Packs/Sea/Sea|Sea]]"]);
	});

	it("writes the path, so that a second pack of that name changes nothing", async () => {
		const { vault, packsOf, use } = setup({ [MILL]: campaign() });
		await use(SEA, true);
		await vault.app.vault.create("S/Sea.md", `---\n${JSON.stringify({ lazyCampaign: pack.lazy })}\n---\n`);
		expect(packsOf()).toEqual([SEA]);
	});

	it("can drop a link that leads to no pack", async () => {
		const { vault, model } = setup({ [MILL]: campaign(["[[Gone]]", "[[Sea]]"]) });
		await dropPackLink(vault.app, model(), "[[Gone]]");
		expect(vault.lazy(MILL).packs).toEqual(["[[Sea]]"]);
	});
});

describe("a new campaign with packs", () => {
	it("has links to them by path: it can be called the same itself", async () => {
		const { vault, store } = setup({});
		const { file } = await createCampaignNote(vault.app, "C", "Dark", "Dark", { packs: [SEA, DARK] });
		expect(vault.text(file.path)).toContain("[[Packs/Dark/Dark|Dark]]");
		expect(vault.text(file.path)).toContain("[[Packs/Sea/Sea|Sea]]");
		expect(store().packs()).toEqual([DARK, SEA]);
	});
});

describe("renaming", () => {
	it("a campaign called like its pack keeps the pack", async () => {
		const { vault, model, packsOf } = setup({ "C/Dark/Dark.md": campaign(["[[Sea]]", "[[Dark]]"]) });
		await renameCampaign(vault.app, model("C/Dark/Dark.md"), "Dale");
		expect(packsOf("C/Dale/Dale.md")).toEqual([SEA, DARK]);
		expect(vault.lazy("C/Dale/Dale.md").packs).toEqual(["[[Sea]]", "[[Packs/Dark/Dark|Dark]]"]);
	});

	it("a place called like a pack does so too", async () => {
		const { vault, packsOf } = setup({
			[MILL]: campaign(["[[Dark]]"]),
			"C/Mill/Locations/Dark.md": { lazy: { type: "location", campaign: "[[Mill]]" } },
		});
		await renameEntityNote(vault.app, "C/Mill/Locations/Dark.md", "Cellar");
		expect(packsOf()).toEqual([DARK]);
	});

	it("one of two places called like a pack leaves it alone, though Obsidian writes the other's path in the link", async () => {
		const place = { lazy: { type: "location", campaign: "[[Mill]]" } };
		const { vault, packsOf } = setup({ [MILL]: campaign(["[[Sea]]"]), "C/Mill/Locations/Sea.md": place, "C/Sun/Locations/Sea.md": place });
		await renameEntityNote(vault.app, "C/Sun/Locations/Sea.md", "Cove");
		expect(vault.lazy(MILL).packs).toEqual(["[[Packs/Sea/Sea|Sea]]"]);
		expect(packsOf()).toEqual([SEA]);
		await renameEntityNote(vault.app, "C/Mill/Locations/Sea.md", "Bay");
		expect(vault.lazy(MILL).packs).toEqual(["[[Packs/Sea/Sea|Sea]]"]);
		expect(packsOf()).toEqual([SEA]);
	});

	it("a place leaves another campaign's pack alone, though Obsidian takes its link for a table of that name", async () => {
		for (const [path, name] of [[SEA, "Sea"], ["Packs/Scroll #1/Fog.md", "Fog"]]) {
			const { vault, packsOf } = setup({
				[MILL]: campaign([`[[${name}]]`]),
				[path]: pack,
				[`T/${name}.md`]: { lazy: { type: "table" } },
				"C/Sun/Sun.md": campaign(),
				[`C/Sun/Locations/${name}.md`]: { lazy: { type: "location", campaign: "[[Sun]]" } },
			});
			expect(packsOf()).toEqual([path]);
			await renameEntityNote(vault.app, `C/Sun/Locations/${name}.md`, "Storm");
			expect(packsOf()).toEqual([path]);
		}
	});

	it("a place keeps the campaign with the same one of two packs of that name", async () => {
		const place = { lazy: { type: "location", campaign: "[[Mill]]" } };
		for (const other of ["Old/Dark/Dark.md", "Zoo/Dark/Dark.md"]) {
			const { vault, packsOf } = setup({ [MILL]: campaign(["[[Dark]]"]), "C/Mill/Locations/Dark.md": place, [other]: pack });
			const before = packsOf();
			await renameEntityNote(vault.app, "C/Mill/Locations/Dark.md", "Cellar");
			expect(packsOf()).toEqual(before);
		}
	});

	it("a place overwrites no other entry if the list has changed since Obsidian read it", async () => {
		const place = { lazy: { type: "location", campaign: "[[Mill]]" } };
		const now = ["[[Dark]]", "[[Packs/Moon/Moon|Moon]]"];
		const { vault } = setup({ [MILL]: campaign(now), "Packs/Moon/Moon.md": pack, "C/Mill/Locations/Dark.md": place, "C/Mill/Locations/Inn.md": place });
		vault.staleCache(MILL, { type: "campaign", id: "c-1", packs: ["[[Sea]]", "[[Dark]]"] });
		await renameEntityNote(vault.app, "C/Mill/Locations/Inn.md", "Tavern");
		expect(vault.lazy(MILL).packs).toEqual(now);
	});

	it("says once which campaign couldn't be saved", async () => {
		const place = { lazy: { type: "location", campaign: "[[Mill]]" } };
		const { vault } = setup({ [MILL]: campaign(["[[Dark]]", "[[Sea]]"]), "C/Mill/Locations/Dark.md": place, "C/Mill/Locations/Sea.md": place, "C/Mill/Locations/Inn.md": place });
		const { renameFile } = vault.app.fileManager;
		vault.app.fileManager.renameFile = async (...args) => {
			await renameFile(...args);
			vault.state.failWrites = true;
		};
		notices.length = 0;
		await renameEntityNote(vault.app, "C/Mill/Locations/Inn.md", "Tavern");
		expect(notices).toEqual([expect.stringMatching(/in "Mill"\.$/)]);
	});

	it("a pack in Obsidian takes the campaigns along", async () => {
		const { vault, packsOf } = setup({ [MILL]: campaign(["[[Dark]]", "[[Sea]]"]) });
		await vault.app.fileManager.renameFile(vault.app.vault.getFileByPath(DARK)!, "Packs/Dark/Darker.md");
		expect(packsOf()).toEqual(["Packs/Dark/Darker.md", SEA]);
	});
});
