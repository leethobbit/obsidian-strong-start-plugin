import { Notice, setIcon } from "obsidian";
import { renderListSectionEditor } from "./list-section-editor";
import { sectionEditorCtxFrom } from "./section-editor-ctx";
import { TASK_LIST } from "../../../sessions/bullet-list";
import { bringOverScenes, sceneCarryEnabled } from "../../../sessions/scene-carryover";
import { findNote } from "../../../lib/find-note";
import { tryFileOp } from "../../../lib/notify";
import type { SessionModel } from "../../../sessions/types";
import type { StepContext } from "../step-context";

export function renderScenesStep(container: HTMLElement, ctx: StepContext): void {
	// Off: no played toggle, no "Bring over unplayed" — the step is exactly
	// what it was before scene carry-over existed.
	const carryOn = sceneCarryEnabled(ctx.plugin.settings);
	// The session just before this one — "Bring over unplayed" pulls from it
	// (scene-carryover.ts), the manual counterpart to the carryScenes setting.
	const prior = carryOn ? ctx.prior : null;

	const headerRow = container.createDiv({ cls: "strong-start-secret-section-header" });
	headerRow.createEl("h3", { text: "Outline potential scenes" });
	const bringBtn = prior
		? headerRow.createEl("button", {
				cls: "strong-start-secret-sync-button",
				attr: { type: "button", "aria-label": `Bring over unplayed scenes from session ${prior.session}` },
			})
		: null;
	if (bringBtn) {
		setIcon(bringBtn.createSpan(), "import");
		bringBtn.createSpan({ text: " Bring over unplayed" });
	}

	renderListSectionEditor(container, sectionEditorCtxFrom(ctx), ctx.body, {
		stepId: "scenes",
		heading: "Scenes",
		placeholder: "A scene…",
		addLabel: "Add scene",
		hint: carryOn
			? "3–8 is plenty — they'll go off-script anyway. Tick a scene once it's played; unticked ones can carry to the next session."
			: "3–8 is plenty — they'll go off-script anyway.",
		// Run mode toggles scenes done one-tap (`- [ ]`/`- [x]`, M6); with scene
		// carry-over on, prep can too, so scenes played without Run mode can
		// still be marked.
		format: TASK_LIST,
		doneToggle: carryOn ? { done: "Played — mark unplayed", notDone: "Mark played" } : undefined,
		// Per-scene detail block (run-screen redesign): the indented text run
		// mode expands under the scene's chevron.
		detail: { of: "scene", placeholder: "Detail shown in run mode — read-aloud, DCs, tactics…" },
	});

	if (bringBtn && prior) ctx.registerDomEvent(bringBtn, "click", () => void bringOver(ctx, prior));
}

async function bringOver(ctx: StepContext, prior: SessionModel): Promise<void> {
	const priorBody = await tryFileOp(async () => {
		const file = findNote(ctx.app, prior.path);
		if (!file) throw new Error(`Note not found: ${prior.path}`);
		return ctx.app.vault.read(file);
	}, `Couldn't read session ${prior.session}'s note.`);
	if (priorBody === null) return;

	let isList = true;
	let added = 0;
	const saved = await ctx.editSection("Scenes", (section) => {
		const result = bringOverScenes(section, priorBody);
		isList = result !== null;
		added = result?.added ?? 0;
		return result?.section ?? null;
	});
	if (!saved) return;

	if (!isList) new Notice("Scenes were edited outside the board. Open the note to fix them first.");
	else if (added === 0) new Notice(`No unplayed scenes left to bring over from session ${prior.session}.`);
	else new Notice(`${added} scene${added === 1 ? "" : "s"} brought over from session ${prior.session}.`);
}
