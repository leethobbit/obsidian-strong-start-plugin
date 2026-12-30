import { TREASURE } from "../../../generators/built-in";
import { generate } from "../../../generators/generate";
import { oneLiner } from "../../../generators/types";
import { REWARD_LIST } from "../../../sessions/rewards";
import { renderRollButton } from "../../roll-chip";
import { renderListSectionEditor } from "./list-section-editor";
import { sectionEditorCtxFrom } from "./section-editor-ctx";
import { stepTableRoll } from "./step-table";
import type { StepContext } from "../step-context";

export function renderRewardsStep(container: HTMLElement, ctx: StepContext): void {
	container.createEl("h3", { text: "Select rewards" });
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

	// The pack's treasure table, or the treasure generator's lines as one
	// (docs/plan.md M7).
	renderRollButton(container, "Roll treasure", {
		...stepTableRoll(ctx, "treasureTable", {
			sourceLabel: "Treasure generator",
			roll: () => {
				const registry = ctx.plugin.tables;
				if (!registry) return null;
				return { text: oneLiner(generate(TREASURE, registry, ctx.plugin.rng)), trace: [] };
			},
		}),
		onInsert: (text) => handle.addRow(text),
		registerDomEvent: ctx.registerDomEvent,
	});
}
