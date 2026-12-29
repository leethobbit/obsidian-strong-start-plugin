import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CampaignStore } from "../src/campaigns/campaign-store";
import { setCardPlaces } from "../src/cards/card-files";
import { CARD_PLACES, cardPlaces, readCardFm, type CardPlace } from "../src/cards/card-schema";
import { cardsIn, cardText } from "../src/cards/cards";
import { markAsTables } from "../src/tables/make-pack";
import { SectionState } from "../src/views/panel-kit";
import { fakeVault } from "./support/fake-vault";

beforeEach(() => void vi.stubGlobal("window", globalThis));
afterEach(() => void vi.unstubAllGlobals());

const places = (fm: Record<string, unknown>) => cardPlaces(readCardFm({ type: "card", ...fm }) ?? { showIn: [] });

describe("where a card shows", () => {
	it("is Run, unless its note says otherwise", () => {
		expect(places({})).toEqual(["run"]);
		expect(places({ showIn: ["monsters", "run"] })).toEqual(["monsters", "run"]);
		expect(places({ showIn: "Rewards" })).toEqual(["rewards"]);
		expect(places({ showIn: ["npcs", null] })).toEqual(["run"]);
	});

	it("lists the GM's own first, then each pack's in the campaign's order, by name", () => {
		const run: CardPlace[] = ["run"];
		const cards = [
			{ path: "P/Sea/Tides.md", places: run, pack: "P/Sea/Sea.md" },
			{ path: "P/Dark/10 Torches.md", places: run, pack: "P/Dark/Dark.md" },
			{ path: "P/Dark/2 Dying.md", places: run, pack: "P/Dark/Dark.md" },
			{ path: "P/Dark/Danger.md", places: ["monsters"] as CardPlace[], pack: "P/Dark/Dark.md" },
			{ path: "P/Other/Hidden.md", places: run, pack: "P/Other/Other.md" },
			{ path: "House rules.md", places: run },
		];
		const packs = ["P/Sea/Sea.md", "P/Dark/Dark.md"];
		expect(cardsIn("run", cards, packs).map(({ label }) => label)).toEqual(["House rules", "Tides", "2 Dying", "10 Torches"]);
		expect(cardsIn("monsters", cards, packs)).toEqual([{ path: "P/Dark/Danger.md", label: "Danger" }]);
		expect(cardsIn("rewards", cards, packs)).toEqual([]);
	});

	it("names the pack where two cards have the same name", () => {
		const card = (path: string, pack?: string) => ({ path, places: ["run"] as CardPlace[], pack });
		const cards = [card("Dying.md"), card("P/Dark/Dying.md", "P/Dark/Dark.md"), card("P/Sea/Dying.md", "P/Sea/Sea.md")];
		expect(cardsIn("run", cards, ["P/Dark/Dark.md"]).map(({ label }) => label)).toEqual(["Dying", "Dying (Dark)"]);
		expect(cardsIn("run", cards.slice(1), ["P/Dark/Dark.md"]).map(({ label }) => label)).toEqual(["Dying"]);
		expect(cardsIn("run", [card("dying.md"), cards[1]], ["P/Dark/Dark.md"]).map(({ label }) => label)).toEqual(["dying", "Dying (Dark)"]);
	});

	it("names the folder where that isn't enough", () => {
		const card = (path: string, pack?: string) => ({ path, places: ["run"] as CardPlace[], pack });
		const cards = [card("Dying.md"), card("C/Mill/Dying.md"), card("P/Dark/Dying.md", "P/Dark/Dark.md"), card("P/Dark/Old/Dying.md", "P/Dark/Dark.md")];
		expect(cardsIn("run", cards, ["P/Dark/Dark.md"]).map(({ label }) => label)).toEqual([
			"Dying (C/Mill)",
			"Dying",
			"Dying (P/Dark)",
			"Dying (P/Dark/Old)",
		]);
	});
});

describe("a card's text", () => {
	it("leaves out a first heading that is the note's name", () => {
		expect(cardText("\n# Dying\n\nRoll a d20.\n", "Dying")).toBe("Roll a d20.");
		expect(cardText("# dying #\r\nRoll.", "Dying")).toBe("Roll.");
		expect(cardText("# Dying", "Dying")).toBe("");
		expect(cardText("# Dying and death\nRoll.", "Dying")).toBe("# Dying and death\nRoll.");
		expect(cardText("## Dying\nRoll.", "Dying")).toBe("## Dying\nRoll.");
		expect(cardText("#\nDying\nRoll.", "Dying")).toBe("#\nDying\nRoll.");
		expect(cardText("Roll.\n# Dying\nMore.", "Dying")).toBe("Roll.\n# Dying\nMore.");
	});

	it("keeps the indent of code in the first line", () => {
		expect(cardText("\n  \n    a\n    b\n\n", "Dying")).toBe("    a\n    b");
		expect(cardText("# Dying\r\n\r\n\ta\n\tb", "Dying")).toBe("\ta\n\tb");
		expect(cardText(" \n ", "Dying")).toBe("");
	});
});

describe("making a card", () => {
	const set = (vault: ReturnType<typeof fakeVault>, ...choices: [CardPlace, boolean][]) => setCardPlaces(vault.app, "Dying.md", new Map(choices));

	it("changes nothing else in the note", async () => {
		const vault = fakeVault({ "Dying.md": { body: "Roll a d20." } });
		await set(vault, ["run", true], ["monsters", false], ["rewards", true]);
		expect([vault.lazy("Dying.md"), vault.body("Dying.md")]).toEqual([{ type: "card", showIn: ["run", "rewards"] }, "Roll a d20."]);
	});

	it("keeps Run when another place is added to a note that doesn't name any", async () => {
		const vault = fakeVault({ "Dying.md": { lazy: { type: "card" } } });
		await set(vault, ["monsters", true]);
		expect(vault.lazy("Dying.md")).toEqual({ type: "card", showIn: ["run", "monsters"] });
	});

	it("changes only the places that were chosen, and can be done twice", async () => {
		const vault = fakeVault({ "Dying.md": { lazy: { type: "card", showIn: ["Rewards", "npcs", "run"], color: "red" } } });
		for (let i = 0; i < 2; i++) await set(vault, ["run", false], ["monsters", true]);
		expect(vault.lazy("Dying.md")).toEqual({ type: "card", showIn: ["Rewards", "npcs", "monsters"], color: "red" });
	});

	it("refuses a note that is something else of the plugin's", async () => {
		const vault = fakeVault({ "Dying.md": { lazy: { type: "table" } } });
		await expect(set(vault, ["run", true])).rejects.toThrow();
		await expect(set(vault, ["run", false])).rejects.toThrow();
		expect(vault.lazy("Dying.md")).toEqual({ type: "table" });
	});

	it("can be undone, but for what the plugin doesn't know", async () => {
		const vault = fakeVault({ "Dying.md": { lazy: { type: "card", showIn: ["run"] }, body: "Roll." }, "B.md": { lazy: { type: "card", color: "red" } }, "C.md": { body: "Plain." } });
		const nowhere = new Map(CARD_PLACES.map((place) => [place, false]));
		// Twice: another device can be first.
		for (const path of ["Dying.md", "B.md", "C.md", "Dying.md", "B.md"]) expect(await setCardPlaces(vault.app, path, nowhere)).toEqual([]);
		expect([vault.lazy("Dying.md"), vault.body("Dying.md"), vault.lazy("B.md"), vault.body("C.md")]).toEqual([undefined, "Roll.", { color: "red" }, "Plain."]);
		await expect(setCardPlaces(vault.app, "Gone.md", nowhere)).rejects.toThrow();
	});

	it("goes by the note as it is, not as the dialog was opened with", async () => {
		const vault = fakeVault({ "Dying.md": { lazy: { type: "card", showIn: ["run", "rewards"] } } });
		expect(await set(vault, ["run", false])).toEqual(["rewards"]);
		expect(vault.lazy("Dying.md")).toEqual({ type: "card", showIn: ["rewards"] });
		// Nor by the metadata cache, which can be behind.
		vault.staleCache("Dying.md", { type: "card", showIn: ["run", "monsters"] });
		expect(await set(vault, ["run", false])).toEqual(["rewards"]);
		// Not back in Run, as a card without a place would be.
		expect(await set(vault, ["rewards", false])).toEqual([]);
		expect(vault.lazy("Dying.md")).toBeUndefined();
		expect(await set(vault, ["rewards", false])).toEqual([]);
		expect(vault.lazy("Dying.md")).toBeUndefined();
	});

	it("leaves a note alone that starts with text between two lines", async () => {
		for (const text of ['---\n"Roll a d20."\n---\nMore.', '---\n["one"]\n---\nMore.', "---\nnull\n---\nMore."]) {
			const vault = fakeVault({ "Dying.md": { body: text } });
			await expect(set(vault, ["run", true])).rejects.toThrow(/would get lost/);
			expect(await markAsTables(vault.app, ["Dying.md"])).toEqual(["Dying.md"]);
			expect(vault.text("Dying.md")).toBe(text);
		}
	});
});

describe("which sections are open", () => {
	it("starts as asked, and each changes on its own", () => {
		for (const startsCollapsed of [false, true]) {
			const sections = new SectionState(startsCollapsed);
			sections.toggle("a");
			expect([sections.isCollapsed("a"), sections.isCollapsed("b")]).toEqual([!startsCollapsed, startsCollapsed]);
			sections.toggle("a");
			expect(sections.isCollapsed("a")).toBe(startsCollapsed);
		}
	});
});

describe("a campaign's cards", () => {
	it("are the GM's own and those of its packs", () => {
		const { app } = fakeVault({
			"C/Mill/Mill.md": { lazy: { type: "campaign", id: "c-1", packs: ["[[P/Dark/Dark|Dark]]"] } },
			"C/Bay/Bay.md": { lazy: { type: "campaign", id: "c-2" } },
			"P/Dark/Dark.md": { lazy: { type: "pack" } },
			"P/Dark/Rules/Dying.md": { lazy: { type: "card" } },
			"P/Sea/Sea.md": { lazy: { type: "pack" } },
			"P/Sea/Tides.md": { lazy: { type: "card" } },
			"House rules.md": { lazy: { type: "card", showIn: ["run", "rewards"] } },
			"Plain.md": { body: "No card." },
		});
		const store = new CampaignStore(app);
		store.onload();
		const shown = (id: string, place: CardPlace) => store.cardsOf(store.campaignById(id) ?? { path: "" }, place).map(({ label }) => label);
		expect(shown("c-1", "run")).toEqual(["House rules", "Dying"]);
		expect(shown("c-2", "run")).toEqual(["House rules"]);
		expect(shown("c-1", "rewards")).toEqual(["House rules"]);
		expect(shown("c-1", "monsters")).toEqual([]);
	});
});
