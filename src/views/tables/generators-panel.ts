import { Menu, Notice, setIcon, type Component } from "obsidian";
import { GENERATORS } from "../../generators/built-in";
import { canReroll, caughtUp, generate, missingHint, rerollLine } from "../../generators/generate";
import { saveAsNote, sendToStep, stepsFor } from "../../generators/insert";
import { renderMarkdown, type GeneratedLine, type GeneratedResult, type Generator } from "../../generators/types";
import { announce } from "../../lib/announce";
import { currentPath } from "../../lib/find-note";
import { preserveFocus } from "../../lib/focus-preserve";
import { tryFileOp } from "../../lib/notify";
import { renderHint } from "../../help/hint";
import { isBuiltIn } from "../../tables/packs";
import { renderEmptyState, RenderScopes, showMenu } from "../panel-kit";
import { GeneratorEditorModal } from "./generator-editor-modal";
import { openNoteAt, renderGroupHeader, renderNewButton, renderPackHeader, renderUnusedPacks } from "./table-groups";
import type { TableRegistry } from "../../tables/registry";
import type { CampaignModel } from "../../campaigns/types";
import type { SessionModel } from "../../sessions/types";
import type { LazyCampaignView } from "../lazy-view";

const spoken = ({ label, text }: GeneratedLine): string => (label.length > 0 ? `${label}: ${text}` : text);

/**
 * Tables panel's Generators sub-tab (docs/plan.md M7): the GM's own generators,
 * those of each pack that the open campaign uses, and the built-in ones, one card
 * each with a Generate button; once rolled, a composed result
 * card offers a per-line reroll die, Copy, Save as note, and a "Send to
 * prep ▾" menu targeting whichever session Prep currently has selected.
 * Keeps one result per generator across re-renders
 * (mirrors `TablesPanel`'s own `stack` field) — session-only, never persisted.
 */
export class GeneratorsPanel {
	/** By the generator's id. */
	private readonly results = new Map<string, GeneratedResult>();
	private mountEl: HTMLElement | null = null;
	private readonly renderScopes: RenderScopes;
	private scope: Component;

	constructor(private readonly view: LazyCampaignView) {
		this.renderScopes = new RenderScopes(view);
		this.scope = view;
	}

	private readonly onClick = (el: HTMLElement, cb: (evt: MouseEvent) => void): void => {
		this.scope.registerDomEvent(el, "click", cb);
	};

	/** `containerEl` is a fresh mount every call (the parent `TablesPanel`
	 * rebuilds its whole DOM on every `render()`) — only `this.results` persists
	 * across calls, exactly like `TablesPanel`'s own `stack` field. */
	render(containerEl: HTMLElement): void {
		const { plugin } = this.view;
		this.mountEl = containerEl;
		this.scope = this.renderScopes.next("generators");
		const registry = plugin.tables?.snapshot();
		const shell = containerEl.createDiv({ cls: "strong-start-generators-shell" });

		if (!registry) {
			renderEmptyState(shell, "Tables aren't ready yet.");
			return;
		}

		renderHint(
			shell,
			this.view,
			plugin,
			"generators",
			"Every line of a result rerolls on its own — keep the good parts, reroll the rest."
		);

		this.followRenames();
		const own = plugin.tableStore?.generators() ?? [];
		this.renderGroup(shell, registry, own, undefined);
		for (const pack of plugin.packsInUse()) this.renderGroup(shell, registry, own, pack);
		const unused = plugin.unusedPacks().filter((pack) => own.some((generator) => generator.pack === pack));
		renderUnusedPacks(shell, this.view, unused, this.onClick);

		renderGroupHeader(shell, "Built-in generators");
		this.renderCards(shell, registry, GENERATORS);
	}

	/** A result stays with its generator when the note gets another name or place. */
	private followRenames(): void {
		for (const [id, result] of [...this.results]) {
			const now = currentPath(this.view.app, id);
			if (now === id) continue;
			this.results.delete(id);
			this.results.set(now, result);
		}
	}

	/** The generators of one pack, or the GM's own. */
	private renderGroup(shell: HTMLElement, registry: TableRegistry, own: readonly Generator[], pack: string | undefined): void {
		const { app, plugin } = this.view;
		const generators = own.filter((generator) => generator.pack === pack);
		if (generators.length === 0 && isBuiltIn(pack ?? "")) return;
		const open = (): void => new GeneratorEditorModal(app, plugin, undefined, pack).open();
		if (pack === undefined) renderNewButton(renderGroupHeader(shell, "My generators"), "generator", pack, this.onClick, open);
		else renderPackHeader(shell, this.view, pack, "generator", this.onClick, open);
		if (generators.length > 0) this.renderCards(shell, registry, generators);
		else renderEmptyState(shell, pack === undefined ? "Make your own from any tables, with a line for each." : "No generators in this pack's folder yet.");
	}

	private renderCards(shell: HTMLElement, registry: TableRegistry, generators: readonly Generator[]): void {
		const grid = shell.createDiv({ cls: "strong-start-generators-grid" });
		for (const generator of generators) this.renderCard(grid, registry, generator);
	}

	private rerender(): void {
		const mountEl = this.mountEl;
		if (!mountEl) return;
		preserveFocus(mountEl, () => {
			mountEl.empty();
			this.render(mountEl);
		});
	}

	private say(text: string): void {
		if (this.mountEl) announce(this.mountEl, text);
	}

	private renderCard(grid: HTMLElement, registry: TableRegistry, generator: Generator): void {
		const card = grid.createDiv({ cls: "strong-start-generator-card", attr: { "data-key": `generator-${generator.id}` } });
		const header = card.createDiv({ cls: "strong-start-generator-card-header" });
		const iconEl = header.createSpan({ cls: "strong-start-generator-card-icon" });
		setIcon(iconEl, generator.icon);
		header.createSpan({ cls: "strong-start-generator-card-label", text: generator.label });
		if (generator.source === "user" && !isBuiltIn(generator.id)) this.renderNoteButtons(header, generator);

		const resultEl = card.createDiv({ cls: "strong-start-generator-card-result" });
		const missing = missingHint(generator, registry);
		if (missing.length > 0) card.createDiv({ cls: "strong-start-hint", text: missing });

		if (generator.lines.length === 0) {
			renderEmptyState(resultEl, "No lines in its note yet.");
			return;
		}
		const generateBtn = header.createEl("button", { cls: "mod-cta", text: "Generate", attr: { "aria-label": `Generate ${generator.label}`, type: "button" } });
		this.onClick(generateBtn, () => {
			const tables = this.view.plugin.tables;
			if (!tables) return;
			const result = generate(generator, tables, this.view.plugin.rng);
			this.results.set(generator.id, result);
			this.rerender();
			this.say([result.title, ...result.lines.map(spoken)].join(". "));
		});

		const result = this.results.get(generator.id);
		if (result) this.renderResult(resultEl, generator, caughtUp(generator, result));
		else renderEmptyState(resultEl, "Nothing generated yet.");
	}

	private renderNoteButtons(header: HTMLElement, generator: Generator): void {
		const { app, plugin } = this.view;
		const add = (icon: string, label: string, run: () => void): void => {
			const button = header.createEl("button", { cls: "strong-start-icon-button", attr: { "aria-label": label, type: "button" } });
			setIcon(button, icon);
			this.onClick(button, run);
		};
		add("pencil", `Edit ${generator.label}`, () => {
			const note = plugin.tableStore?.generatorNote(generator.id);
			if (note) new GeneratorEditorModal(app, plugin, note, generator.pack).open();
		});
		add("external-link", `Open the note of ${generator.label}`, () => void openNoteAt(app, generator.path));
	}

	private renderResult(resultEl: HTMLElement, generator: Generator, result: GeneratedResult): void {
		resultEl.createEl("h4", { text: result.title });
		const list = resultEl.createDiv({ cls: "strong-start-generator-lines" });

		result.lines.forEach((line, index) => {
			const row = list.createDiv({ cls: "strong-start-generator-line" });
			if (line.label.length > 0) row.createSpan({ cls: "strong-start-generator-line-label", text: `${line.label}:` });
			row.createSpan({ cls: "strong-start-generator-line-text", text: line.text });

			if (!canReroll(line)) return;
			const rerollBtn = row.createEl("button", {
				cls: "strong-start-icon-button",
				attr: { "aria-label": `Reroll ${line.label || `line ${index + 1}`}`, type: "button", "data-key": `reroll-${index}-${generator.id}` },
			});
			setIcon(rerollBtn, "dices");
			this.onClick(rerollBtn, () => {
				const tables = this.view.plugin.tables;
				if (!tables) return;
				const next = rerollLine(generator, result, index, tables, this.view.plugin.rng);
				this.results.set(generator.id, next);
				this.rerender();
				this.say(spoken(next.lines[index]));
			});
		});

		const actions = resultEl.createDiv({ cls: "strong-start-generator-actions" });

		const addAction = (text: string, label: string): HTMLButtonElement =>
			actions.createEl("button", { text, attr: { "aria-label": label, type: "button" } });

		const copyBtn = addAction("Copy", `Copy ${generator.label}`);
		this.onClick(copyBtn, () =>
			void tryFileOp(() => navigator.clipboard.writeText(renderMarkdown(result)), "Couldn't copy that to the clipboard.")
		);

		const saveBtn = addAction("Save as note", `Save as note: ${generator.label}`);
		this.onClick(saveBtn, () => void this.handleSave(generator, result));

		const sendBtn = addAction("Send to prep ▾", `Send to prep: ${generator.label}`);
		this.onClick(sendBtn, (evt) => this.showSendMenu(evt, generator, result));
	}

	private async handleSave(generator: Generator, result: GeneratedResult): Promise<void> {
		const campaign = this.view.plugin.activeCampaign();
		if (!campaign) {
			new Notice("Pick a campaign first.");
			return;
		}
		const saved = await tryFileOp(
			() => saveAsNote(this.view.app, campaign, generator.makes, result),
			"Couldn't save that note — check the console for details."
		);
		if (saved) new Notice(`Saved ${saved.basename}.`);
	}

	private showSendMenu(evt: MouseEvent, generator: Generator, result: GeneratedResult): void {
		const { app, plugin } = this.view;
		const campaign = plugin.activeCampaign();
		const session = campaign ? this.currentSessionOf(campaign) : null;

		const menu = new Menu();
		for (const step of stepsFor(generator.makes, plugin.stepsOf(campaign))) {
			menu.addItem((item) =>
				item.setTitle(`${step.shortLabel} step`).onClick(async () => {
					if (!session) {
						new Notice("Prep a session first.");
						return;
					}
					const sent = await tryFileOp(
						() => sendToStep(app, session, step, result).then(() => true),
						"Couldn't send that to prep — check the console for details."
					);
					if (sent) new Notice("Sent to prep.");
				})
			);
		}
		showMenu(menu, evt);
	}

	/** The session Prep currently has selected, falling back to the latest —
	 * same resolution `plugin.ui.lastSessionPath` already drives for Run mode. */
	private currentSessionOf(campaign: CampaignModel): SessionModel | null {
		const store = this.view.plugin.store;
		if (!store) return null;
		const sessions = store.sessionsOf(campaign.path);
		if (sessions.length === 0) return null;
		const rememberedPath = this.view.plugin.ui.lastSessionPath;
		const remembered = rememberedPath ? sessions.find((s) => s.path === rememberedPath) : undefined;
		return remembered ?? sessions[0];
	}
}
