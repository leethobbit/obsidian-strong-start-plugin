import { generateTreasure } from "../../../generators/treasure";
import { oneLiner } from "../../../generators/types";
import { REWARD_LIST } from "../../../sessions/rewards";
import { mountRollChip } from "../../roll-chip";
import { renderListSectionEditor } from "./list-section-editor";
import { sectionEditorCtxFrom } from "./section-editor-ctx";
import type { StepContext } from "../step-context";

export function renderRewardsStep(container: HTMLElement, ctx: StepContext): void {
	container.createEl("h3", { text: "Select magic item rewards" });
	const handle = renderListSectionEditor(container, sectionEditorCtxFrom(ctx), ctx.body, {
		stepId: "rewards",
		heading: "Rewards",
		placeholder: "A reward…",
		addLabel: "Add reward",
		hint: "What will they be excited to find? Tick what has been handed out: the next session's prep shows the rest again.",
		format: REWARD_LIST,
		detail: { of: "reward", placeholder: "Detail shown in run mode — properties, value, where it lies…" },
		doneToggle: { done: "Handed out — mark not handed out", notDone: "Mark handed out" },
	});

	// "Roll treasure" composes the treasure generator's lines into one
	// one-liner chip (docs/plan.md M7) — reuses the uniform roll-chip
	// component directly (not `renderInspireControl`, which is keyed to a
	// single core-table id and doesn't fit a multi-table generator).
	const chipMount = container.createDiv({ cls: "strong-start-roll-chip-mount" });
	const rollBtn = container.createEl("button", {
		cls: "strong-start-inspire-button",
		attr: { type: "button" },
		text: "Roll treasure",
	});
	ctx.registerDomEvent(rollBtn, "click", () => {
		mountRollChip({
			container: chipMount,
			sourceLabel: "Treasure generator",
			roll: () => {
				const registry = ctx.plugin.tables;
				if (!registry) return null;
				return { text: oneLiner(generateTreasure(registry, ctx.plugin.rng)), trace: [] };
			},
			onInsert: (text) => handle.addRow(text),
			registerDomEvent: ctx.registerDomEvent,
		});
	});
}
