import { describe, expect, it } from "vitest";
import { createLazyNote, lazyFromText } from "../src/lib/frontmatter";
import { pruneEmpty } from "../src/lib/lazy-list";
import { fakeVault } from "./support/fake-vault";

// pruneEmpty is the pure heart of "cleared = deleted" (SCHEMA.md).
describe("pruneEmpty", () => {
	it("strips false booleans, empty strings, empty arrays and empty objects", () => {
		expect(
			pruneEmpty({
				id: "c-1",
				status: false,
				system: "",
				stepsDone: [],
				secrets: [],
				nested: {},
			})
		).toEqual({ id: "c-1" });
	});

	it("keeps zero and non-empty values", () => {
		expect(pruneEmpty({ session: 0, name: "Greenhollow" })).toEqual({ session: 0, name: "Greenhollow" });
	});

	it("recurses into arrays of objects, pruning each element", () => {
		expect(
			pruneEmpty({
				secrets: [
					{ id: "s-1", text: "hi", revealed: false, note: "" },
					{ id: "s-2", text: "bye", revealed: true },
				],
			})
		).toEqual({
			secrets: [
				{ id: "s-1", text: "hi" },
				{ id: "s-2", text: "bye", revealed: true },
			],
		});
	});

	it("never drops an id-bearing row down to nothing: id alone survives as a non-empty object", () => {
		// A tombstone whose only other truthy field is `archived` still keeps
		// both keys — pruneEmpty only removes an object entirely when EVERY
		// leaf, including `id`, is falsey, which the id format (SCHEMA.md:
		// short random base36, always non-empty) never produces in practice.
		expect(pruneEmpty({ id: "s-x", text: "", revealed: false, note: "", archived: true })).toEqual({
			id: "s-x",
			archived: true,
		});
	});
});

// M2 — unknown-key passthrough: a sibling key under `lazyCampaign` that the
// writing codec doesn't own (e.g. written by a newer plugin version) must
// survive a write from an older codec (SCHEMA.md 1.0 is additive-only).
describe("createLazyNote", () => {
	it("writes data and text together, and leaves nothing behind when it fails", async () => {
		const vault = fakeVault({});
		vault.state.failWrites = true;
		await expect(createLazyNote(vault.app, "a.md", { type: "npc", role: "smith" }, "Hi\n")).rejects.toThrow("locked");
		expect(vault.text("a.md")).toBeNull();

		vault.state.failWrites = false;
		await createLazyNote(vault.app, "a.md", { type: "npc", role: "smith", location: "" }, "Hi\n");
		expect(vault.lazy("a.md")).toEqual({ type: "npc", role: "smith" });
		expect(vault.body("a.md")).toBe("Hi\n");
		expect(vault.state.writes).toBe(1);
	});
});

describe("lazyFromText", () => {
	it("reads the plugin's data, or null when there is none to read", () => {
		expect(lazyFromText('---\n{"lazyCampaign":{"type":"npc"}}\n---\nHi')).toEqual({ type: "npc" });
		expect(lazyFromText("Hi")).toBeNull();
		expect(lazyFromText("---\nnot: [valid\n---\nHi")).toBeNull();
	});
});
