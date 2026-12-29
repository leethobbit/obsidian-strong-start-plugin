import { describe, expect, it } from "vitest";
import { FEATURES, featureEnabled, featureShown, hiddenFeatures } from "../src/features";
import { DEFAULT_SETTINGS } from "../src/settings/settings";

describe("features registry", () => {
	it("registers session-zero and dnd5e", () => {
		const ids = FEATURES.map((f) => f.id);
		expect(ids).toContain("session-zero");
		expect(ids).toContain("dnd5e");
	});

	it("has no duplicate ids", () => {
		const ids = FEATURES.map((f) => f.id);
		expect(new Set(ids).size).toBe(ids.length);
	});

	it("every feature is on by default", () => {
		for (const feature of FEATURES) {
			expect(featureEnabled(DEFAULT_SETTINGS, feature.id), feature.id).toBe(true);
		}
	});

	it("disabling a feature round-trips through the settings model", () => {
		const disabled = { ...DEFAULT_SETTINGS, disabledFeatures: ["dnd5e"] };
		expect(featureEnabled(disabled, "dnd5e")).toBe(false);
		expect(featureEnabled(disabled, "session-zero")).toBe(true);

		const reEnabled = { ...disabled, disabledFeatures: disabled.disabledFeatures.filter((id) => id !== "dnd5e") };
		expect(featureEnabled(reEnabled, "dnd5e")).toBe(true);
	});

	it("an unrecognized id is treated as enabled rather than throwing", () => {
		expect(featureEnabled(DEFAULT_SETTINGS, "not-a-real-feature")).toBe(true);
	});
});

describe("features per campaign", () => {
	const off = (...ids: string[]) => ({ ...DEFAULT_SETTINGS, disabledFeatures: ids });

	it("hides only what is for 5e in a campaign of another game", () => {
		expect([...hiddenFeatures(DEFAULT_SETTINGS, { system: "Shadowdark" })].sort()).toEqual(["dnd5e", "solo5e"]);
		expect(hiddenFeatures(DEFAULT_SETTINGS, { system: "5e" }).size).toBe(0);
	});

	it("goes by the settings where no system is named, and without a campaign", () => {
		for (const campaign of [{}, { system: "" }, { system: "  " }, null]) {
			expect(featureShown(DEFAULT_SETTINGS, "dnd5e", campaign)).toBe(true);
			expect(featureShown(off("dnd5e"), "dnd5e", campaign)).toBe(false);
			expect(featureShown(off("dnd5e"), "solo5e", campaign)).toBe(true);
		}
	});

	it("lets the campaign's own choice win over its system, but not over the settings", () => {
		expect(featureShown(DEFAULT_SETTINGS, "dnd5e", { system: "Homebrew", dnd5e: "show" })).toBe(true);
		expect(featureShown(DEFAULT_SETTINGS, "dnd5e", { system: "5e", dnd5e: "hide" })).toBe(false);
		expect(featureShown(off("dnd5e"), "dnd5e", { system: "5e", dnd5e: "show" })).toBe(false);
	});
});
