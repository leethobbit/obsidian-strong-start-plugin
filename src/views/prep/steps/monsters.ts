import type { App, TFile } from "obsidian";
import { renderChipEditor } from "./chip-editor";
import {
	renderBenchmarkCard,
	renderBossMinionTable,
	renderLocationMonstersSection,
	renderMonsterStatsByCrTable,
} from "../../../dnd5e/dnd5e-cards";
import { openMonsterBuilder } from "../../../dnd5e/monster-builder-modal";
import { crLabel } from "../../../dnd5e/monster-build";
import { readMonsterFm } from "../../../dnd5e/monster-schema";
import { featureShown } from "../../../features";
import { asLazy } from "../../../lib/frontmatter";
import { noteLink } from "../../../lib/note-link";
import { readToolNote } from "../../../lib/tool-notes";
import { addLink } from "../../../sessions/link-list";
import type { NoteChoice } from "../../../sessions/note-choice";
import { renderCollapsibleSection, SectionState } from "../../panel-kit";
import { renderEncounterRoll } from "./step-table";
import type { StepContext } from "../step-context";

/** Collapse state for the step's 5e reference sections — module-level so it
 * survives the prep board's full rebuilds (same idea as the panels' own
 * `SectionState` fields; this step has no class instance to hang it on). They
 * start collapsed: they're deep-dive material, and the prep board should stay
 * scannable. */
const referenceSectionState = new SectionState(true);

/** How long the list of the vault's notes is good for. A tool can put a book into
 * the vault while the field has the focus, and Obsidian takes a moment to read it. */
const LIST_MS = 1000;

/** By the name that the game has for it, if it is from a tool that names files
 * its own way. */
function choiceOf(app: App, file: TFile, showsCr: boolean): NoteChoice {
	const { basename, path } = file;
	const frontmatter = app.metadataCache.getFileCache(file)?.frontmatter;
	const note = readToolNote(basename, frontmatter);
	if (note) {
		const { name, isRenamed, monster } = note;
		return { name, path, ...monster, fromTool: isRenamed ? undefined : monster ? "monster" : "other", isNoMonster: !monster };
	}
	const lazy = asLazy(frontmatter);
	const own = showsCr && lazy?.type === "monster" ? readMonsterFm(lazy) : null;
	const isBuilt = lazy?.type === "monster"; // with the 5e monster builder
	const isNoMonster = typeof lazy?.type === "string" && !isBuilt;
	return { name: basename, path, level: own ? `CR ${crLabel(own.cr)}` : undefined, game: isBuilt ? "5e" : undefined, isNoMonster };
}

export function renderMonstersStep(container: HTMLElement, ctx: StepContext): void {
	const ownName = ctx.plugin.store?.packSays(ctx.campaign, "monstersName");
	container.createEl("h3", { text: ownName ?? "Choose relevant monsters" });
	// Kept for a moment: the suggester calls `suggestions()` on every input
	// event, and a full getMarkdownFiles() map is an O(vault) allocation each
	// time on large vaults.
	let notes: NoteChoice[] = [];
	let listedAt = -Infinity;
	// 5e module (docs/plan.md M10, M18) — zero UI when the feature is off, or
	// the campaign plays another game.
	const is5e = featureShown(ctx.plugin.settings, "dnd5e", ctx.campaign);
	const chip = renderChipEditor(container, ctx, {
		stepId: "monsters",
		fmKey: "monsters",
		placeholder: ownName ? `Add to ${ownName}…` : "Add a monster…",
		addLabel: ownName ? `Add to ${ownName}` : "Add monster",
		// Suggest from any vault note (monster notes included — they're notes
		// too), and no "Create note" affordance (createNote omitted): free-text
		// chips like "4 × goblin" stay first-class.
		ownNotes: () => ctx.plugin.store?.monstersOf(ctx.campaign.path) ?? [],
		suggestions: () => {
			if (Date.now() - listedAt > LIST_MS) {
				notes = ctx.app.vault.getMarkdownFiles().map((file) => choiceOf(ctx.app, file, is5e));
				listedAt = Date.now();
			}
			return notes;
		},
	});

	renderEncounterRoll(container, ctx, (text, pack) =>
		chip.insertEncounter({ text, source: pack === undefined ? undefined : ctx.plugin.store?.monstersIn(pack) })
	);

	if (!is5e) return;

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
