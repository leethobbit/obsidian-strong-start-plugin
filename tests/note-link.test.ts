import { describe, expect, it } from "vitest";
import type { App, TFile } from "obsidian";
import { noteLink, resolveLink } from "../src/lib/note-link";

const OURS = { name: "Ireena", path: "Group A/NPCs/Ireena.md" };
const THEIRS = "B/NPCs/Ireena.md";

/** A vault in which Obsidian takes `dests` for where links lead. */
function appWith(dests: Record<string, string>): App {
	const note = (path: string | undefined) => (path === undefined ? null : { path });
	return {
		metadataCache: { getFirstLinkpathDest: (target: string) => note(dests[target]) },
		vault: { getFileByPath: (path: string) => note(path) },
	} as unknown as App;
}

describe("resolveLink", () => {
	const app = appWith({ Ireena: THEIRS, "B/NPCs/Ireena": THEIRS, Elba: "Elba.md" });
	const lead = (link: string, own?: Array<{ name: string; path: string }>) => resolveLink(app, link, "S.md", own)?.path;

	it("prefers the campaign's own note for a bare name", () => {
		expect(lead("[[Ireena]]")).toBe(THEIRS);
		expect(lead("[[Ireena]]", [OURS])).toBe(OURS.path);
		expect(lead("[[ireena#Secrets|Her secrets]]", [OURS])).toBe(OURS.path);
	});

	it("follows a path to where it says", () => {
		expect(lead("[[B/NPCs/Ireena|Ireena]]", [OURS])).toBe(THEIRS);
	});

	it("knows its own link to a note in the vault's root for a path", () => {
		const root = appWith({ Goblin: "Goblin.md" });
		const own = [{ name: "Goblin", path: "Camp/Monsters/Goblin.md" }];
		expect(resolveLink(root, "[[Goblin|Goblin]]", "S.md", own)?.path).toBe("Goblin.md");
		expect(resolveLink(root, "[[Goblin]]", "S.md", own)?.path).toBe(own[0].path);
		expect(resolveLink(root, "[[Goblin|The goblin]]", "S.md", own)?.path).toBe(own[0].path);
		// Nothing in the root is called that: it is only a name.
		expect(lead("[[Ireena|Ireena]]", [OURS])).toBe(OURS.path);
	});

	it("leaves the choice among the campaign's own to Obsidian", () => {
		expect(lead("[[Ireena]]", [OURS, { name: "Ireena", path: THEIRS }])).toBe(THEIRS);
	});

	it("goes elsewhere when the campaign has no such note", () => {
		expect(lead("[[Elba]]", [OURS])).toBe("Elba.md");
		expect(lead("[[Nobody]]", [OURS])).toBeUndefined();
	});
});

describe("noteLink", () => {
	const file = (path: string): TFile => ({ path, basename: path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/, "") }) as TFile;
	const link = (note: string, shownAs?: string, others: string[] = []): string => {
		const app = { vault: { getMarkdownFiles: () => [note, ...others].map(file) } } as unknown as App;
		return noteLink(app, file(note), "", shownAs);
	};

	it("is by name, or by path if another note is called the same", () => {
		expect(link("NPCs/Tilly.md")).toBe("[[Tilly]]");
		expect(link("NPCs/Tilly.md", undefined, ["Old/tilly.md"])).toBe("[[NPCs/Tilly|Tilly]]");
	});

	it("says another name if the file has one for computers", () => {
		expect(link("5e/goblin-warrior-xmm.md", "Goblin Warrior")).toBe("[[goblin-warrior-xmm|Goblin Warrior]]");
		expect(link("DS/2/rival-fury.md", "Rival Fury", ["DS/5/rival-fury.md"])).toBe("[[DS/2/rival-fury|Rival Fury]]");
		expect(link("5e/goblin.md", "Goblin")).toBe("[[goblin|Goblin]]");
		expect(link("5e/Goblin.md", "Goblin")).toBe("[[Goblin]]");
	});

	it("keeps the file's name for a note in the vault's root that shares it, else it is no path", () => {
		expect(link("goblin.md", "Goblin", ["Camp/Monsters/Goblin.md"])).toBe("[[goblin|goblin]]");
	});

	it("goes without a name that would break the link", () => {
		expect(link("5e/ogre.md", "Ogre [big]")).toBe("[[ogre]]");
	});
});
