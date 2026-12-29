import { Notice, SearchComponent, setIcon, type Component } from "obsidian";
import { rollTable, tableSize } from "../../tables/roll";
import type { TableRegistry } from "../../tables/registry";
import type { RollResult, RollTable, TableCategory } from "../../tables/types";
import {
	ATTRIBUTION_TEXT,
	ATTRIBUTION_URL,
	MONSTER_BUILDER_ATTRIBUTION_TEXT,
	MONSTER_BUILDER_ATTRIBUTION_URL,
} from "../../content/attribution";
import { announce } from "../../lib/announce";
import { focusKey, preserveFocus } from "../../lib/focus-preserve";
import { tryFileOp } from "../../lib/notify";
import { isPhone } from "../../lib/platform";
import { isNamed, matchesSearch } from "../../lib/text-search";
import { markChosen, renderEmptyState, RenderScopes } from "../panel-kit";
import { renderHint } from "../../help/hint";
import { TableEditorModal } from "./table-editor-modal";
import { GeneratorsPanel } from "./generators-panel";
import type { LazyCampaignView } from "../lazy-view";

type TablesSubtab = "roll" | "generators";

const CATEGORY_ORDER: readonly TableCategory[] = ["characters", "places", "plots", "items", "monsters"];
const CATEGORY_LABELS: Record<TableCategory, string> = {
	characters: "Characters",
	places: "Places",
	plots: "Plots",
	items: "Items",
	monsters: "Monsters",
};

/** What opens a table, one in each row of the list. */
const ROW_BUTTON = ":is(.strong-start-tables-row, .strong-start-tables-row-name)";

/** With "list 2" before "list 10". */
function byName(a: RollTable, b: RollTable): number {
	return a.name.localeCompare(b.name, undefined, { numeric: true });
}

interface StackEntry {
	tableId: string;
	result: RollResult;
}

/**
 * The Tables panel: a Roll/Generators sub-tab strip up top. Roll shows a
 * left list with a search field, a "My tables" group (M5's user-authored
 * tables, with New/Edit/Open-note affordances and a shadowing indicator for
 * ones that replace a core table by id) and every core table by category;
 * right pane
 * with the selected table's roll button and a result stack. Generators
 * delegates to `GeneratorsPanel` (docs/plan.md M7). In a narrow pane the list
 * and the selected table take turns, and the page scrolls instead of the two
 * panes. Rebuilds its whole DOM on every `render()` but keeps `selectedTableId`/`stack`/`generatorsPanel` as instance
 * fields so their state survives that rebuild — session-only, never
 * persisted. Scroll positions survive the rebuild the same way: the list's
 * scrollTop always, the detail pane's only while the selected table is
 * unchanged (a new selection should start at the top).
 */
export class TablesPanel {
	private subtab: TablesSubtab = "roll";
	private selectedTableId: string | null = null;
	/** True when `selectedTableId` is a core id whose table is currently
	 * shadowed by a user table of the same id, and the GM clicked the muted
	 * "hidden" row to peek at the built-in's own rows (docs/plan.md's
	 * shadowing indicator). Reset by any other row's click handler. */
	private peekingShadowedCore = false;
	/** Which of the two a narrow pane shows. */
	private showDetail = false;
	/** How far the page was scrolled when a table was picked from the list. */
	private listPageTop = 0;
	private stack: StackEntry[] = [];
	private search = "";
	private listScrollTop = 0;
	private detailScrollTop = 0;
	/** Selection the last-rendered detail pane showed — detail scrollTop is
	 * only restored while this matches, so switching tables starts at the top
	 * but rolling/rerolling stays put. */
	private lastDetailKey: string | null = null;
	private readonly generatorsPanel: GeneratorsPanel;
	/** Per-render listener scope (panel-kit) — this panel rebuilds its whole
	 * DOM on every store/table notification, and view-lifetime registrations
	 * would pin each superseded tree until the view closes. */
	private readonly renderScopes: RenderScopes;
	private domScope: Component | null = null;
	/** The rows of the list have their own: they are drawn again at each letter
	 * in the search field. */
	private rowScope: Component | null = null;

	private reg = <K extends keyof HTMLElementEventMap>(
		el: HTMLElement,
		type: K,
		cb: (evt: HTMLElementEventMap[K]) => void
	): void => {
		(this.domScope ?? this.view).registerDomEvent(el, type, cb);
	};

	constructor(
		private readonly view: LazyCampaignView,
		private readonly containerEl: HTMLElement
	) {
		this.generatorsPanel = new GeneratorsPanel(view);
		this.renderScopes = new RenderScopes(view);
	}

	render(): void {
		preserveFocus(this.containerEl, () => this.draw());
	}

	private draw(): void {
		this.captureScroll();
		this.domScope = this.renderScopes.next("shell");
		this.containerEl.empty();

		const shell = this.containerEl.createDiv({ cls: "strong-start-tables-shell" });
		this.renderSubtabRow(shell);

		if (this.subtab === "roll") {
			renderHint(
				shell,
				this.view,
				this.view.plugin,
				"tables",
				"Your own table notes shadow built-ins with the same id — that's how you customize."
			);
		}

		if (this.subtab === "generators") {
			this.generatorsPanel.render(shell.createDiv());
			this.renderFooter(shell);
			return;
		}

		const registry = this.view.plugin.tables;
		// Renamed, deleted or switched off: back to the list.
		if (registry && !this.selectedTable(registry)) this.showDetail = false;
		const board = shell.createDiv({ cls: `strong-start-tables-board${this.showDetail ? " is-detail" : ""}` });
		const side = board.createDiv({ cls: "strong-start-tables-side" });
		if (registry) this.renderSearch(side, registry);
		const listEl = side.createDiv({ cls: "strong-start-tables-list" });
		const detailEl = board.createDiv({ cls: "strong-start-tables-detail" });

		if (!registry) {
			renderEmptyState(listEl, "Tables aren't ready yet.");
			renderEmptyState(detailEl, "Pick a table, then roll.");
		} else {
			this.renderList(listEl, registry);
			this.renderDetail(detailEl, registry);
		}

		listEl.scrollTop = this.listScrollTop;
		detailEl.scrollTop = this.detailScrollTop;
		this.lastDetailKey = this.detailKey();

		this.renderFooter(shell);
	}

	private selectedTable(registry: TableRegistry): RollTable | undefined {
		const id = this.selectedTableId;
		if (id === null) return undefined;
		if (this.peekingShadowedCore) return this.view.plugin.coreTables().find((t) => t.id === id);
		// `get` also finds the built-ins that don't show in this campaign.
		const table = registry.get(id);
		return table && registry.all().includes(table) ? table : undefined;
	}

	private detailKey(): string {
		return `${this.selectedTableId ?? ""}|${this.peekingShadowedCore}`;
	}

	/** Read the outgoing DOM's scroll positions before `render()` tears it
	 * down. Instance fields (not locals) so the positions also survive a
	 * round-trip through the Generators subtab, where neither pane exists. */
	private captureScroll(): void {
		const list = this.containerEl.querySelector<HTMLElement>(".strong-start-tables-list");
		if (list?.isShown()) this.listScrollTop = list.scrollTop;
		const detail = this.containerEl.querySelector<HTMLElement>(".strong-start-tables-detail");
		if (detail?.isShown()) this.detailScrollTop = this.lastDetailKey === this.detailKey() ? detail.scrollTop : 0;
	}

	private renderSubtabRow(shell: HTMLElement): void {
		const row = shell.createDiv({ cls: "strong-start-tables-subtabs" });
		for (const [id, label] of [
			["roll", "Roll"],
			["generators", "Generators"],
		] as const) {
			const btn = row.createEl("button", {
				cls: "strong-start-tables-subtab",
				text: label,
				attr: { type: "button", "data-key": `tables-${id}` },
			});
			markChosen(btn, this.subtab === id);
			this.reg(btn, "click", () => {
				this.subtab = id;
				this.render();
			});
		}
	}

	private renderSearch(side: HTMLElement, registry: TableRegistry): void {
		const label = "Search tables…";
		const search = new SearchComponent(side.createDiv({ cls: "strong-start-tables-search" }));
		search.setPlaceholder(label).setValue(this.search);
		search.inputEl.setAttribute("aria-label", label);
		search.inputEl.setAttribute("data-key", "tables-search");
		search.onChange((value) => {
			this.search = value;
			const listEl = this.containerEl.querySelector<HTMLElement>(".strong-start-tables-list");
			if (!listEl) return;
			listEl.empty();
			const count = this.renderList(listEl, registry);
			listEl.scrollTop = 0;
			announce(this.containerEl, count === 1 ? "1 table" : `${count} tables`);
		});
		this.reg(search.inputEl, "keydown", (evt) => {
			if (evt.isComposing || this.search.trim().length === 0) return;
			if (evt.key === "Enter") {
				evt.preventDefault();
				this.openFound(search.inputEl);
			} else if (evt.key === "Escape") {
				evt.preventDefault();
				search.setValue("").onChanged();
			}
		});
	}

	/** The table with exactly that name, or else the first one. */
	private openFound(field: HTMLInputElement): void {
		const rows = Array.from(this.containerEl.querySelectorAll<HTMLElement>(`.strong-start-tables-list ${ROW_BUTTON}`));
		const named = rows.find((row) => isNamed(this.search, row.firstChild?.textContent ?? ""));
		// A phone's "search" key means "show me": a table would cover the others found.
		if (!named && rows.length > 1 && isPhone(this.view.app)) field.blur();
		else (named ?? rows[0])?.click();
	}

	/** How many tables it lists. */
	private renderList(listEl: HTMLElement, registry: TableRegistry): number {
		this.rowScope = this.renderScopes.next("rows");
		this.renderMyTables(listEl, registry);

		const coreTables = this.view.plugin.coreTables();
		for (const category of CATEGORY_ORDER) {
			const inCategory = coreTables
				.filter((t) => t.category === category && matchesSearch(this.search, `${t.name} ${CATEGORY_LABELS[category]}`))
				.sort(byName);
			if (inCategory.length === 0) continue;

			listEl.createEl("h4", { cls: "strong-start-tables-category", text: CATEGORY_LABELS[category] });
			for (const core of inCategory) {
				this.renderCoreRow(listEl, registry, core);
			}
		}

		const count = listEl.querySelectorAll(ROW_BUTTON).length;
		if (count === 0) renderEmptyState(listEl, "No table with that name.");
		return count;
	}

	private onRowClick(el: HTMLElement, cb: () => void): void {
		(this.rowScope ?? this.view).registerDomEvent(el, "click", cb);
	}

	private select(id: string, peekingShadowedCore = false): void {
		const page = this.containerEl.closest(".strong-start-body");
		if (page && !this.showDetail) this.listPageTop = page.scrollTop;
		this.selectedTableId = id;
		this.peekingShadowedCore = peekingShadowedCore;
		this.showDetail = true;
		this.render();

		const row = this.containerEl.querySelector<HTMLElement>(".strong-start-tables-list");
		if (row?.isShown()) return; // room for both
		if (page) page.scrollTop = 0;
		focusKey(this.containerEl, peekingShadowedCore ? "tables-back" : "tables-do-roll");
	}

	private backToList(): void {
		this.showDetail = false;
		this.render();
		if (!focusKey(this.containerEl, "tables-selected")) focusKey(this.containerEl, "tables-search");
		const page = this.containerEl.closest(".strong-start-body");
		if (page) page.scrollTop = this.listPageTop;
	}

	private renderCoreRow(listEl: HTMLElement, registry: TableRegistry, core: RollTable): void {
		const resolved = registry.get(core.id);
		const shadowed = resolved?.source === "user";

		if (shadowed) {
			const isActive = this.selectedTableId === core.id && this.peekingShadowedCore;
			const row = listEl.createEl("button", {
				cls: "strong-start-tables-row strong-start-tables-row-shadowed",
				attr: { type: "button" },
			});
			this.markRow(row, row, isActive);
			row.createSpan({ text: core.name });
			row.createSpan({ cls: "strong-start-tables-shadowed-label", text: " hidden — replaced by your table" });
			this.onRowClick(row, () => this.select(core.id, true));
			return;
		}

		const isActive = this.selectedTableId === core.id && !this.peekingShadowedCore;
		const row = listEl.createEl("button", { cls: "strong-start-tables-row", text: core.name, attr: { type: "button" } });
		this.markRow(row, row, isActive);
		this.onRowClick(row, () => this.select(core.id));
	}

	private markRow(row: HTMLElement, button: HTMLElement, selected: boolean): void {
		row.toggleClass("is-active", selected);
		button.setAttribute("aria-current", String(selected));
		if (selected) button.setAttribute("data-key", "tables-selected");
	}

	private renderMyTables(listEl: HTMLElement, registry: TableRegistry): void {
		const userTables = registry
			.all()
			.filter((t) => t.source === "user" && matchesSearch(this.search, t.name))
			.sort(byName);
		if (userTables.length === 0 && this.search.trim().length > 0) return;

		const header = listEl.createDiv({ cls: "strong-start-tables-mytables-header" });
		header.createEl("h4", { cls: "strong-start-tables-category", text: "My tables" });
		const newBtn = header.createEl("button", {
			cls: "strong-start-tables-new-button",
			text: "New table",
			attr: { type: "button" },
		});
		this.onRowClick(newBtn, () => new TableEditorModal(this.view.app, this.view.plugin).open());

		if (userTables.length === 0) {
			renderEmptyState(listEl, "No custom tables yet.");
			return;
		}
		for (const table of userTables) {
			this.renderUserRow(listEl, table);
		}
	}

	private renderUserRow(listEl: HTMLElement, table: RollTable): void {
		const isActive = this.selectedTableId === table.id && !this.peekingShadowedCore;
		const row = listEl.createDiv({ cls: "strong-start-tables-user-row", attr: { "data-key": `table-${table.id}` } });

		const nameBtn = row.createEl("button", {
			cls: "strong-start-tables-row-name",
			text: table.name,
			attr: { type: "button" },
		});
		this.markRow(row, nameBtn, isActive);
		this.onRowClick(nameBtn, () => this.select(table.id));

		if (this.view.plugin.coreTables().some((c) => c.id === table.id)) {
			row.createSpan({ cls: "strong-start-tables-badge", text: "replaces built-in" });
		}

		const actions = row.createDiv({ cls: "strong-start-tables-user-row-actions" });

		const editBtn = actions.createEl("button", {
			cls: "strong-start-icon-button",
			attr: { "aria-label": "Edit table", type: "button" },
		});
		setIcon(editBtn, "pencil");
		this.onRowClick(editBtn, () => {
			if (!table.path) return;
			new TableEditorModal(this.view.app, this.view.plugin, { path: table.path, name: table.name, rows: table.rows }).open();
		});

		const openBtn = actions.createEl("button", {
			cls: "strong-start-icon-button",
			attr: { "aria-label": "Open note", type: "button" },
		});
		setIcon(openBtn, "external-link");
		this.onRowClick(openBtn, () => void this.openNote(table.path));
	}

	private renderDetail(detailEl: HTMLElement, registry: TableRegistry): void {
		const table = this.selectedTable(registry);
		if (!table) {
			renderEmptyState(detailEl, "Pick a table, then roll.");
			return;
		}

		const backBtn = detailEl.createEl("button", {
			cls: "strong-start-tables-back",
			attr: { type: "button", "data-key": "tables-back" },
		});
		setIcon(backBtn.createSpan(), "arrow-left");
		backBtn.createSpan({ text: "All tables" });
		this.reg(backBtn, "click", () => this.backToList());

		if (this.peekingShadowedCore) {
			this.renderShadowedCorePeek(detailEl, table);
			return;
		}

		detailEl.createEl("h3", { text: table.name });
		detailEl.createEl("p", {
			cls: "strong-start-hint",
			text: tableSize(table.rows),
		});

		const rollBtn = detailEl.createEl("button", {
			cls: "mod-cta strong-start-tables-roll-button",
			text: "Roll",
			attr: { "data-key": "tables-do-roll" },
		});
		this.reg(rollBtn, "click", () => this.rollAndPush(table.id));

		const stackEl = detailEl.createDiv({ cls: "strong-start-tables-result-stack" });
		const entries = this.stack.filter((e) => e.tableId === table.id);
		if (entries.length === 0) {
			renderEmptyState(stackEl, "No rolls yet this session.");
		}
		for (const entry of entries) {
			this.renderStackEntry(stackEl, entry);
		}
	}

	/** Read-only view of a shadowed core table's own rows — the GM peeked at
	 * it from the muted "hidden" row (docs/plan.md's shadowing indicator). No
	 * roll button here: rolling `table.id` would hit the registry's live
	 * (shadowing) entry, not this one, which would silently roll the wrong
	 * table while displaying the other one's rows. */
	private renderShadowedCorePeek(detailEl: HTMLElement, core: RollTable): void {
		detailEl.createEl("h3", { text: core.name });
		detailEl.createDiv({
			cls: "strong-start-tables-shadow-banner",
			text: "Hidden — replaced by your table. Delete or rename your table to restore the built-in.",
		});
		detailEl.createEl("p", {
			cls: "strong-start-hint",
			text: tableSize(core.rows),
		});
		const list = detailEl.createEl("ul", { cls: "strong-start-tables-peek-list" });
		for (const row of core.rows) {
			list.createEl("li", { text: row.text });
		}
	}

	private async openNote(path?: string): Promise<void> {
		if (!path) return;
		const file = this.view.app.vault.getFileByPath(path);
		if (!file) {
			new Notice("That note couldn't be found — it may have been moved or deleted.");
			return;
		}
		const leaf = this.view.app.workspace.getLeaf(true);
		await leaf.openFile(file);
	}

	private renderStackEntry(stackEl: HTMLElement, entry: StackEntry): void {
		const card = stackEl.createDiv({ cls: "strong-start-tables-result-card" });
		card.createDiv({ cls: "strong-start-tables-result-text", text: entry.result.text });

		const buttons = card.createDiv({ cls: "strong-start-tables-result-buttons" });

		const copyBtn = buttons.createEl("button", { text: "Copy" });
		this.reg(copyBtn, "click", () => void this.copyText(entry.result.text));

		const rerollBtn = buttons.createEl("button", { text: "Reroll" });
		this.reg(rerollBtn, "click", () => this.rerollEntry(entry));

		if (entry.result.trace.length > 1) {
			const details = card.createEl("details", { cls: "strong-start-tables-trace" });
			details.createEl("summary", { text: "How this rolled" });
			const list = details.createEl("ul");
			for (const step of entry.result.trace) {
				const label = step.tableId ?? step.dice ?? "";
				list.createEl("li", { text: `${label} → ${step.result}` });
			}
		}
	}

	private renderFooter(shell: HTMLElement): void {
		const footer = shell.createDiv({ cls: "strong-start-tables-footer" });
		footer.createSpan({ text: `${ATTRIBUTION_TEXT} ` });
		footer.createEl("a", {
			text: "Read the source document",
			href: ATTRIBUTION_URL,
			attr: { target: "_blank", rel: "noopener" },
		});
		// attribution.ts's invariant: the Monster Builder line renders
		// everywhere ATTRIBUTION_TEXT renders.
		footer.createSpan({ text: ` ${MONSTER_BUILDER_ATTRIBUTION_TEXT} ` });
		footer.createEl("a", {
			text: "Read the monster builder document",
			href: MONSTER_BUILDER_ATTRIBUTION_URL,
			attr: { target: "_blank", rel: "noopener" },
		});
	}

	private rollAndPush(tableId: string): void {
		const registry = this.view.plugin.tables;
		if (!registry) return;
		const result = rollTable(tableId, registry, this.view.plugin.rng);
		if (!result) {
			new Notice("That table has no rows to roll.");
			return;
		}
		this.stack.unshift({ tableId, result });
		this.render();
		announce(this.containerEl, result.text);
	}

	private rerollEntry(entry: StackEntry): void {
		const registry = this.view.plugin.tables;
		if (!registry) return;
		const result = rollTable(entry.tableId, registry, this.view.plugin.rng);
		if (!result) return;
		entry.result = result;
		this.render();
		announce(this.containerEl, result.text);
	}

	private async copyText(text: string): Promise<void> {
		await tryFileOp(() => navigator.clipboard.writeText(text), "Couldn't copy that to the clipboard.");
	}
}
