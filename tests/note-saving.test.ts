import { beforeEach, describe, expect, it, vi } from "vitest";
import { currentPath, findNote, noteRenamed } from "../src/lib/find-note";
import { updateNoteSection } from "../src/lib/note-sections";
import { PendingWrites } from "../src/lib/pending-writes";
import { SectionSaver } from "../src/lib/section-saver";
import { sectionContent } from "../src/lib/sections";
import { fakeVault } from "./support/fake-vault";
import { notices } from "./support/obsidian";

beforeEach(() => {
	notices.length = 0;
	vi.spyOn(console, "error").mockImplementation(() => {}); // tryFileOp logs what it reports
});

describe("findNote", () => {
	it("follows a note through several renames", () => {
		const vault = fakeVault({ "find/a.md": {} });
		for (const [from, to] of [["find/a.md", "find/b.md"], ["find/b.md", "find/c.md"]]) {
			vault.rename(from, to);
			noteRenamed(from, to);
		}
		expect(findNote(vault.app, "find/a.md")?.path).toBe("find/c.md");
		expect(currentPath(vault.app, "find/b.md")).toBe("find/c.md");
	});

	it("prefers the note that is at the path now", () => {
		const vault = fakeVault({ "swap/a.md": { body: "old" } });
		vault.rename("swap/a.md", "swap/b.md");
		noteRenamed("swap/a.md", "swap/b.md");
		vault.rename("swap/b.md", "swap/a.md");
		noteRenamed("swap/b.md", "swap/a.md");
		expect(currentPath(vault.app, "swap/a.md")).toBe("swap/a.md");
		expect(currentPath(vault.app, "swap/b.md")).toBe("swap/a.md");
	});

	it("gives the path back when there is no such note", () => {
		const vault = fakeVault({});
		expect(findNote(vault.app, "none.md")).toBeNull();
		expect(currentPath(vault.app, "none.md")).toBe("none.md");
	});
});

describe("updateNoteSection", () => {
	it("throws when the note is gone", async () => {
		await expect(updateNoteSection(fakeVault({}).app, "none.md", "Notes", () => "x")).rejects.toThrow("Note not found");
	});
});

describe("SectionSaver", () => {
	const BODY = "## Notes\nold\n\n## Log\n- one\n";
	const setup = (body = BODY) => {
		const vault = fakeVault({ "s.md": { body } });
		const pending = new PendingWrites();
		const saver = new SectionSaver(vault.app, pending);
		saver.draw("s.md", body);
		const outside = (from: string, to: string) => vault.app.vault.process(findNote(vault.app, "s.md") as never, (text) => text.replace(from, to));
		return { vault, pending, saver, outside, settled: () => pending.readBetweenSaves(async () => undefined) };
	};
	const notes = (text: string | null) => sectionContent(text ?? "", "Notes");

	it("saves the section and resolves to the note as it now stands", async () => {
		const { vault, saver } = setup();
		expect(notes(await saver.save("s.md", "Notes", "new"))).toBe("new");
		expect(vault.body("s.md")).toContain("- one");
	});

	it("keeps text that couldn't be saved, draws it again, and saves it on retry", async () => {
		const { vault, saver, settled } = setup();
		vault.state.failWrites = true;
		expect(await saver.save("s.md", "Notes", "typed")).toBeNull();
		expect(notices).toHaveLength(1);
		expect(notes(saver.draw("s.md", BODY))).toBe("typed");
		expect(saver.draw("other.md", BODY)).toBe(BODY);

		vault.state.failWrites = false;
		saver.retry("s.md");
		await settled();
		expect(notes(vault.body("s.md"))).toBe("typed");
		expect(saver.draw("s.md", BODY)).toBe(BODY);
	});

	it("lets newer text for the same section replace what failed", async () => {
		const { vault, saver, settled } = setup();
		vault.state.failWrites = true;
		await saver.save("s.md", "Notes", "first");
		vault.state.failWrites = false;
		await saver.save("s.md", "Notes", "second");
		saver.retry("s.md");
		await settled();
		expect(notes(vault.body("s.md"))).toBe("second");
		expect(vault.state.writes).toBe(1);
	});

	it("still belongs to the note after a rename", async () => {
		const { vault, saver, settled } = setup();
		vault.state.failWrites = true;
		await saver.save("s.md", "Notes", "older");
		vault.rename("s.md", "u.md");
		noteRenamed("s.md", "u.md");
		expect(notes(saver.draw("u.md", BODY))).toBe("older");

		vault.state.failWrites = false;
		await saver.save("u.md", "Notes", "newer");
		saver.retry();
		await settled();
		expect(notes(vault.body("u.md"))).toBe("newer");
	});

	it("saves what failed as soon as another section of the note saves", async () => {
		const { vault, saver, settled } = setup();
		vault.state.failWrites = true;
		await saver.save("s.md", "Notes", "typed");
		vault.state.failWrites = false;
		await saver.save("s.md", "Log", "- two");
		await settled();
		expect(notes(vault.body("s.md"))).toBe("typed");
		expect(sectionContent(vault.body("s.md"), "Log")).toBe("- two");
	});

	it("gives up on a note that is gone", async () => {
		const { vault, saver, settled } = setup();
		vault.state.failWrites = true;
		await saver.save("s.md", "Notes", "typed");
		vault.remove("s.md");
		saver.retry();
		saver.retry();
		await settled();
		expect(notices).toHaveLength(1);
	});

	it("keeps an edit made elsewhere since the box was drawn, on every save", async () => {
		const { vault, saver, outside } = setup("## Notes\na\nb\n");
		await saver.save("s.md", "Notes", "a\nb\nmine");
		await outside("a\n", "a\nphone\n");
		await saver.save("s.md", "Notes", "a\nb\nmine, more");
		await saver.save("s.md", "Notes", "a\nb\nmine, more still");
		expect(notes(vault.body("s.md"))).toBe("a\nphone\nb\nmine, more still");
		expect(notices).toEqual([]);
	});

	it("keeps both versions, and says so, when failed text meets an edit of the same line", async () => {
		const { vault, saver, outside, settled } = setup();
		vault.state.failWrites = true;
		await saver.save("s.md", "Notes", "mine");
		vault.state.failWrites = false;
		await outside("old", "theirs");
		notices.length = 0;
		saver.draw("s.md", vault.body("s.md"));
		saver.retry();
		await settled();
		expect(notes(vault.body("s.md"))).toBe("theirs\n\nmine");
		expect(notices).toEqual(['"Notes" was also changed outside this tab, so both versions were kept.']);
	});

	it("doesn't pile up text that is stored differently from how it was typed", async () => {
		const { vault, saver, outside } = setup("## Notes\r\na\r\nb\r\n");
		await saver.save("s.md", "Notes", "a\nb\n## Loot");
		await saver.save("s.md", "Notes", "a\nb\n## Loot\n```\ncode");
		await outside("a\r\n", "a\r\nphone\r\n");
		await saver.save("s.md", "Notes", "a\nb\n## Loot\ngold\n```\ncode");
		expect(notes(vault.body("s.md"))).toBe("a\nphone\nb\n### Loot\ngold\n```\ncode\n```");
	});

	it("keeps an edit made elsewhere when the panel is redrawn while a save is on its way", async () => {
		const { vault, saver, outside } = setup();
		vault.state.failWrites = true;
		await saver.save("s.md", "Notes", "old, typed");
		vault.state.failWrites = false;
		await outside("old\n", "old\nfrom my phone\n");

		const saved = saver.save("s.md", "Notes", "old, typed more");
		expect(notes(saver.draw("s.md", vault.body("s.md")))).toBe("old, typed more");
		expect(notes(await saved)).toBe("old, typed more\nfrom my phone");
	});

	it("saves into the note that turned up elsewhere, for one that wasn't there when it was drawn", async () => {
		const { vault, saver, settled } = setup();
		saver.draw("new/zero.md", "");
		const file = await vault.app.vault.create("synced/zero.md", "## Notes\nfrom my tablet\n");
		const prepare = async () => file;

		vault.state.failWrites = true;
		await saver.save("new/zero.md", "Notes", "mine", prepare);
		expect(notes(saver.draw("synced/zero.md", vault.body("synced/zero.md")))).toBe("mine");
		vault.state.failWrites = false;
		saver.retry();
		await settled();
		expect(notes(vault.body("synced/zero.md"))).toBe("from my tablet\n\nmine");

		await saver.save("new/zero.md", "Notes", "mine, more", prepare);
		expect(notes(vault.body("synced/zero.md"))).toBe("from my tablet\n\nmine, more");
		expect(vault.text("new/zero.md")).toBeNull();
	});

	it("knows whether the note still says what the panel shows", async () => {
		const { vault, saver, outside } = setup();
		await saver.save("s.md", "Notes", "new");
		expect(await saver.isCurrent("s.md")).toBe(true);
		expect(await saver.isCurrent("s.md", (body) => body.includes("not there"))).toBe(false);

		await outside("- one", "- one\n- two");
		expect(await saver.isCurrent("s.md")).toBe(false);
		saver.redrawn("s.md", "Log", vault.body("s.md"));
		expect(await saver.isCurrent("s.md")).toBe(true);

		await outside("new", "newer");
		expect(await saver.isCurrent("s.md")).toBe(false);
		saver.draw("s.md", vault.body("s.md"));
		expect(await saver.isCurrent("s.md")).toBe(true);

		vault.state.unreadable = "s.md"; // can't tell: the redraw says so and tries again
		expect(await saver.isCurrent("s.md")).toBe(false);
	});
});
