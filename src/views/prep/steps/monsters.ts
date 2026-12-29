import { renderChipEditor, type NoteChoice } from "./chip-editor";
import {
	renderBenchmarkCard,
	renderBossMinionTable,
	renderLocationMonstersSection,
	renderMonsterStatsByCrTable,
} from "../../../dnd5e/dnd5e-cards";
import { openMonsterBuilder } from "../../../dnd5e/monster-builder-modal";
import { crLabel } from "../../../dnd5e/monster-build";
import { featureShown } from "../../../features";
import { noteLink } from "../../../lib/note-link";
import { addLink } from "../../../sessions/link-list";
import { renderCollapsibleSection, SectionState } from "../../panel-kit";
import { renderRollButton } from "../../roll-chip";
import { stepTableRoll } from "./step-table";
import type { StepContext } from "../step-context";

/** Collapse state for the step's 5e reference sections — module-level so it
 * survives the prep board's full rebuilds (same idea as the panels' own
 * `SectionState` fields; this step has no class instance to hang it on). They
 * start collapsed: they're deep-dive material, and the prep board should stay
 * scannable. */
const referenceSectionState = new SectionState(true);

export function renderMonstersStep(container: HTMLElement, ctx: StepContext): void {
	const ownName = ctx.plugin.store?.packSays(ctx.campaign, "monstersName");
	container.createEl("h3", { text: ownName ?? "Choose relevant monsters" });
	// Computed once per step render, not per keystroke — the suggester calls
	// `suggestions()` on every input event, and a full getMarkdownFiles() map
	// is an O(vault) allocation each time on large vaults.
	let notes: NoteChoice[] | null = null;
	const chip = renderChipEditor(container, ctx, {
		stepId: "monsters",
		fmKey: "monsters",
		placeholder: ownName ? `Add to ${ownName}…` : "Add a monster…",
		addLabel: ownName ? `Add to ${ownName}` : "Add monster",
		// Suggest from any vault note (monster notes included — they're notes
		// too), and no "Create note" affordance (createNote omitted): free-text
		// chips like "4 × goblin" stay first-class.
		ownNotes: () => ctx.plugin.store?.monstersOf(ctx.campaign.path) ?? [],
		suggestions: () => (notes ??= ctx.app.vault.getMarkdownFiles().map((f) => ({ name: f.basename, path: f.path }))),
	});

	if (ctx.plugin.stepTable(ctx.campaign, "encounterTable")) {
		renderRollButton(container, "Roll an encounter", {
			...stepTableRoll(ctx, "encounterTable", { sourceLabel: "", roll: () => null }),
			onInsert: (text) => chip.setInputValue(text),
			registerDomEvent: ctx.registerDomEvent,
		});
	}

	// 5e module (docs/plan.md M10, M18) — zero UI when the feature is off, or
	// the campaign plays another game.
	if (!featureShown(ctx.plugin.settings, "dnd5e", ctx.campaign)) return;

	container.createEl("h4", { text: "Encounter benchmark" });
	const pcs = ctx.plugin.store?.pcsOf(ctx.campaign.path) ?? [];
	renderBenchmarkCard(container, { owner: ctx, pcs });

	const buildRow = container.createDiv({ cls: "strong-start-monster-build-row" });
	const buildBtn = buildRow.createEl("button", { text: "Build a monster" });
	ctx.registerDomEvent(buildBtn, "click", () => {
		void openMonsterBuilder(ctx.app, {
			campaign: ctx.campaign,
			partyLevels: pcs.map((pc) => pc.level).filter((level): level is number => level !== undefined),
			onSaved: async (file) => {
				// Link the fresh note into this session's monster chips — the
				// chip array already accepts wikilinks (SCHEMA.md).
				const link = noteLink(ctx.app, file);
				await ctx.patchFrontmatter((fm) => ({ ...fm, monsters: addLink(fm.monsters, link) }));
				ctx.requestRerender();
			},
		});
	});
	const monsters = ctx.plugin.store?.monstersOf(ctx.campaign.path) ?? [];
	if (monsters.length > 0) {
		buildRow.createSpan({
			cls: "strong-start-hint",
			text: `${monsters.length} built: ${monsters.map((monster) => `${monster.name} (CR ${crLabel(monster.cr)})`).join(", ")}`,
		});
	}

	renderCollapsibleSection(container, ctx, referenceSectionState, "stats", "Monster stats by CR", (body) =>
		renderMonsterStatsByCrTable(body, ctx)
	);
	renderCollapsibleSection(container, ctx, referenceSectionState, "boss-minions", "Boss and minions", (body) =>
		renderBossMinionTable(body, ctx)
	);
	renderCollapsibleSection(container, ctx, referenceSectionState, "location-monsters", "Monsters by location", (body) =>
		renderLocationMonstersSection(body, ctx)
	);
}
