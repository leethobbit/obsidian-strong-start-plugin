import { MONUMENT } from "../../../generators/built-in";
import { generate } from "../../../generators/generate";
import { oneLiner } from "../../../generators/types";
import { tryFileOp } from "../../../lib/notify";
import { createLocationNote } from "../../../roster/entity-files";
import { renderRollButton } from "../../roll-chip";
import { openEntityEditor } from "../../home/entity-editor-modal";
import { renderChipEditor } from "./chip-editor";
import type { StepContext } from "../step-context";

export function renderLocationsStep(container: HTMLElement, ctx: StepContext): void {
	container.createEl("h3", { text: "Develop fantastic locations" });
	const chip = renderChipEditor(container, ctx, {
		stepId: "locations",
		fmKey: "locations",
		placeholder: "Add a location…",
		addLabel: "Add location",
		suggestions: () => ctx.plugin.store?.locationNotesOf(ctx.campaign.path) ?? [],
		offerFrom: ctx.prior,
		createNote: async (name) => {
			const file = await tryFileOp(
				() => createLocationNote(ctx.app, ctx.campaign, name),
				"Couldn't create the location note — check the console for details."
			);
			return file ? { file } : null;
		},
		onEdit: (path) => void openEntityEditor(ctx.plugin, { kind: "location", campaign: ctx.campaign, existingPath: path }),
	});

	// "Roll a monument" rolls the monument generator into a chip; insert only
	// fills the add-input above (never creates a note) — same pattern as the
	// NPCs step's "Roll a name" (docs/plan.md M7).
	renderRollButton(container, "Roll a monument", {
		sourceLabel: "Monument generator",
		roll: () => {
			const registry = ctx.plugin.tables;
			if (!registry) return null;
			return { text: oneLiner(generate(MONUMENT, registry, ctx.plugin.rng)), trace: [] };
		},
		onInsert: (text) => chip.setInputValue(text),
		registerDomEvent: ctx.registerDomEvent,
	});
}
