import { Notice, setIcon, type App } from "obsidian";
import { FormModal } from "../../../lib/form-modal";
import { textField } from "../../../lib/form-fields";
import { tryFileOp } from "../../../lib/notify";
import { patchLazyFrontmatter } from "../../../lib/frontmatter";
import { createPcNote } from "../../../roster/entity-files";
import { campaignHas5e, is5e } from "../../../campaigns/game-system";
import { featureShown } from "../../../features";
import { MAX_LEVEL, PC_CODEC } from "../../../roster/entity-schema";
import { renderEmptyState, renderStepper } from "../../panel-kit";
import { openEntityEditor } from "../../home/entity-editor-modal";
import { renderSinceLastTime } from "./since-last-time";
import type { StepContext } from "../step-context";
import type { CampaignModel } from "../../../campaigns/types";
import type { PcModel } from "../../../roster/types";

const LEVELS_5E = { min: 1, max: 20 };
const ANY_LEVEL = { min: 0, max: MAX_LEVEL };

/** Levels on their way into their notes, by note. Until the store has read such
 * a note again, a redraw would show the level before, and the next click would
 * go on from that. */
const asked = new Map<string, { level: number; saves: number; forget?: number }>();
const FORGET_MS = 3000;

function levelOf(pc: PcModel): number {
	const level = pc.level ?? LEVELS_5E.min;
	const latest = asked.get(pc.path);
	if (latest?.saves === 0 && latest.level === level) {
		window.clearTimeout(latest.forget); // or it would forget the next click
		asked.delete(pc.path);
	}
	return latest?.level ?? level;
}

/**
 * Roster from a store scan for `type: pc` notes of this campaign. Nothing
 * beyond the master-list "done" tick persists per session (SCHEMA.md: "Step
 * 1 stores nothing per-session"). Resolves when it is drawn to the end.
 */
export function renderCharactersStep(container: HTMLElement, ctx: StepContext): Promise<void> {
	container.createEl("h3", { text: "Review the characters" });

	const pcs = ctx.plugin.store?.pcsOf(ctx.campaign.path) ?? [];
	const levelName = ctx.plugin.store?.packSays(ctx.campaign, "levelName");
	const maxLevel = ctx.plugin.store?.packSays(ctx.campaign, "maxLevel");
	// Hiding the 5e tools doesn't make it another game.
	const gameHasLevels =
		levelName !== undefined || maxLevel !== undefined || campaignHas5e(ctx.campaign) || is5e(ctx.campaign.system ?? "");
	const range = featureShown(ctx.plugin.settings, "dnd5e", ctx.campaign) ? LEVELS_5E : ANY_LEVEL;

	if (pcs.length === 0) {
		renderEmptyState(
			container,
			"No player characters yet. Add them during session zero — or create notes with lazyCampaign.type: pc."
		);
	} else {
		const list = container.createEl("ul", { cls: "strong-start-roster-list" });
		for (const pc of pcs) {
			const item = list.createEl("li", { cls: "strong-start-roster-row", attr: { "data-key": `roster-${pc.path}` } });
			const label = pc.player ? `${pc.name} (${pc.player})` : pc.name;
			const link = item.createEl("a", { cls: "strong-start-session-link", text: label, attr: { href: "#" } });
			ctx.registerDomEvent(link, "click", (evt) => {
				evt.preventDefault();
				void ctx.openNote(pc.path);
			});

			// M10: inline level edit (SCHEMA.md "pc" level, optional) — a stepper
			// writing straight to that PC's own note, not the session's frontmatter
			// (level is per-character, not per-session state). Not every game has
			// levels: unless it's 5e or a pack says so, only for a character who has
			// one (set in the entity editor).
			if (gameHasLevels || pc.level !== undefined) {
				const level = levelOf(pc);
				const levelRow = item.createSpan({ cls: "strong-start-roster-level" });
				levelRow.createSpan({ cls: "strong-start-roster-level-label", text: levelName ?? "Lv" });
				renderStepper(levelRow, ctx, {
					value: level,
					// A level beyond the range goes one step at a time as well.
					min: Math.min(range.min, level),
					max: Math.max(maxLevel ?? range.max, level),
					label: `${pc.name}'s ${levelName ?? "level"}`,
					onChange: (next) => void setPcLevel(ctx, pc, next),
				});
			}

			// M17: full in-plugin editing — the name link keeps opening the raw
			// note; the pencil opens the entity editor (player/role/level/body).
			const editBtn = item.createEl("button", {
				cls: "strong-start-icon-button",
				attr: { "aria-label": `Edit ${pc.name}`, type: "button" },
			});
			setIcon(editBtn, "pencil");
			ctx.registerDomEvent(editBtn, "click", () => {
				void openEntityEditor(ctx.plugin, { kind: "pc", campaign: ctx.campaign, existingPath: pc.path });
			});
		}
	}

	const createBtn = container.createEl("button", { cls: "mod-cta", text: "Create character note" });
	ctx.registerDomEvent(createBtn, "click", () => {
		new CreatePcModal(ctx.app, ctx.campaign, () => ctx.requestRerender()).open();
	});

	return renderSinceLastTime(container, ctx);
}

/** Writes straight to `pc`'s own note frontmatter (never the session's). The
 * stepper shows the new level already. A redraw here would take it back for a
 * moment: the store hasn't read the note again yet, and tells when it has. */
async function setPcLevel(ctx: StepContext, pc: PcModel, level: number): Promise<void> {
	const latest = asked.get(pc.path) ?? { level, saves: 0 };
	latest.level = level;
	latest.saves++;
	window.clearTimeout(latest.forget);
	asked.set(pc.path, latest);
	const saved = await tryFileOp(
		() => patchLazyFrontmatter(ctx.app, pc.path, PC_CODEC, (fm) => ({ ...fm, level })),
		"Couldn't save that character's level — check the console for details."
	);
	latest.saves--;
	if (saved === null) {
		asked.delete(pc.path);
		ctx.requestRerender();
	} else if (latest.saves === 0) {
		latest.forget = window.setTimeout(() => forgetLevel(ctx, pc.path), FORGET_MS);
	}
}

/** The note says something else by now, from another device: show that. */
function forgetLevel(ctx: StepContext, path: string): void {
	const latest = asked.get(path);
	if (!latest) return;
	asked.delete(path);
	const now = ctx.plugin.store?.pcsOf(ctx.campaign.path).find((pc) => pc.path === path);
	if (now && now.level !== latest.level) ctx.requestRerender();
}

class CreatePcModal extends FormModal {
	private name = "";
	private player = "";

	constructor(
		app: App,
		private readonly campaign: CampaignModel,
		private readonly onCreated: () => void
	) {
		super(app);
	}

	protected render(): void {
		this.setTitle("Create character note");

		const nameInput = textField(this.contentEl, {
			name: "Name",
			placeholder: "Kara Windrunner",
			onChange: (value) => {
				this.name = value;
			},
		});
		this.registerFirstInput(nameInput);

		textField(this.contentEl, {
			name: "Player",
			placeholder: "Sarah",
			onChange: (value) => {
				this.player = value;
			},
		});

		this.bindEnterToSubmit(this.contentEl, () => this.handleSubmit());
		this.renderButtons(this.contentEl, { ctaText: "Create", onSubmit: () => this.handleSubmit() });
	}

	private async handleSubmit(): Promise<void> {
		const name = this.name.trim();
		if (name.length === 0) {
			new Notice("Give the character a name first.");
			return;
		}

		const file = await tryFileOp(
			() => createPcNote(this.app, this.campaign, name, this.player.trim()),
			"Couldn't create the character note — check the console for details."
		);
		if (!file) return;

		this.close();
		this.onCreated();
	}
}
