import { Notice, SearchComponent, setIcon, type Component } from "obsidian";
import { parseDice } from "../../tables/dice";
import { rollTable, tableSize } from "../../tables/roll";
import { packName, tableKey } from "../../tables/packs";
import { withoutHidden, type TableRegistry } from "../../tables/registry";
import { CATEGORY_LABELS, TABLE_CATEGORIES, type RollResult, type RollTable } from "../../tables/types";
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
import { isNamed, matchesId, matchesSearch } from "../../lib/text-search";
import { markChosen, renderEmptyState, RenderScopes } from "../panel-kit";
import { renderHint } from "../../help/hint";
import { BuiltInsModal } from "./built-ins-modal";
import { TableEditorModal } from "./table-editor-modal";
import { GeneratorsPanel } from "./generators-panel";
import type { LazyCampaignView } from "../lazy-view";

type TablesSubtab = "roll" | "generators";

/** What opens a table, one in each row of the list. */
const ROW_BUTTON = ":is(.strong-start-tables-row, .strong-start-tables-row-name)";

/** With "list 2" before "list 10". */
function byName(a: RollTable, b: RollTable): number {
	return a.name.localeCompare(b.name, undefined, { numeric: true });
}

interface StackEntry {
	/** `tableKey` of the table. */
	key: string;
	result: RollResult;
}

/**
 * The Tables panel: a Roll/Generators sub-tab strip up top. Roll shows a
 * left list with a search field, a "My tables" group (M5's user-authored
 * tables, with New/Edit/Open-note affordances and a shadowing indicator for
 * ones that replace a core table by id), a group for each pack the open
 * campaign uses, and the core tables by category, less those that the campaign hides; right pane
 * with the selected table's roll button and a result stack. Generators
 * delegates to `GeneratorsPanel` (docs/plan.md M7). In a narrow pane the list
 * and the selected table take turns, and the page scrolls instead of the two
 * panes. Rebuilds its whole DOM on every `render()` but keeps `selectedKey`/`stack`/`generatorsPanel` as instance
 * fields so their state survives that rebuild — session-only, never
 * persisted. Scroll positions survive the rebuild the same way: the list's
 * scrollTop always, the detail pane's only while the selected table is
 * unchanged (a new selection should start at the top).
 */
export class TablesPanel {
	private subtab: TablesSubtab = "roll";
	/** `tableKey` of the selected table. */
	private selectedKey: string | null = null;
	/** True when `selectedKey` is a core id whose table is currently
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
	/** The built-ins of this campaign, replaced or not, listed or not. */
	private coreIds: ReadonlySet<string> = new Set();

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

		const registry = this.view.plugin.tables?.snapshot();
		// Nothing replaces it any more: its note or pack is gone, or another
		// campaign was opened.
		if (this.peekingShadowedCore && registry?.get(this.selectedKey ?? "")?.source === "core") this.peekingShadowedCore = false;
		// Renamed, deleted or switched off: back to the list.
		if (registry && !this.selectedTable(registry)) this.showDetail = false;
		const board = shell.createDiv({ cls: `strong-start-tables-board${this.showDetail ? " is-detail" : ""}` });
		const side = board.createDiv({ cls: "strong-start-tables-side" });
		if (registry) this.renderSearch(side);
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
		const { plugin } = this.view;
		const tables = this.peekingShadowedCore ? plugin.coreTables() : registry.all();
		return withoutHidden(tables, plugin.hiddenBuiltIns()).find((table) => tableKey(table) === this.selectedKey);
	}

	private detailKey(): string {
		return `${this.selectedKey ?? ""}|${this.peekingShadowedCore}`;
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

	private renderSearch(side: HTMLElement): void {
		const label = "Search tables…";
		const search = new SearchComponent(side.createDiv({ cls: "strong-start-tables-search" }));
		search.setPlaceholder(label).setValue(this.search);
		search.inputEl.setAttribute("aria-label", label);
		search.inputEl.setAttribute("data-key", "tables-search");
		search.onChange((value) => {
			this.search = value;
			const listEl = this.containerEl.querySelector<HTMLElement>(".strong-start-tables-list");
			const registry = this.view.plugin.tables?.snapshot();
			if (!listEl || !registry) return;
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
		const coreTables = this.view.plugin.coreTables();
		this.coreIds = new Set(coreTables.map(({ id }) => id));
		this.renderMyTables(listEl, registry);
		for (const pack of this.view.plugin.packsInUse()) this.renderPack(listEl, registry, pack);
		this.renderUnusedPacks(listEl);

		this.renderBuiltIns(listEl, registry, coreTables);

		const count = listEl.querySelectorAll(ROW_BUTTON).length;
		if (count === 0) renderEmptyState(listEl, "No table with that name.");
		return count;
	}

	/** Whether the search finds it; `more` is what else it can be found by. */
	private isFound(table: RollTable, ...more: string[]): boolean {
		return matchesSearch(this.search, [table.name, ...more].join(" ")) || matchesId(this.search, table.id);
	}

	private renderBuiltIns(listEl: HTMLElement, registry: TableRegistry, coreTables: readonly RollTable[]): void {
		const { plugin } = this.view;
		const campaign = plugin.activeCampaign();
		const shown = withoutHidden(coreTables, plugin.hiddenBuiltIns());
		const hidden = TABLE_CATEGORIES.filter((category) => coreTables.some((t) => t.category === category && !shown.includes(t)));
		const found = TABLE_CATEGORIES.map((category) => ({
			category,
			tables: shown.filter((t) => t.category === category && this.isFound(t, CATEGORY_LABELS[category])).sort(byName),
		})).filter(({ tables }) => tables.length > 0);
		// Also when a search finds none of them: they may be among the hidden ones.
		if (found.length === 0 && hidden.length === 0) return;

		const header = this.renderGroupHeader(listEl, "Built-in tables");
		if (campaign) {
			const choose = header.createEl("button", {
				cls: "strong-start-tables-new-button",
				text: "Choose…",
				attr: { type: "button", "aria-label": "Choose which built-in tables this campaign lists", "data-key": "tables-choose-built-ins" },
			});
			this.onRowClick(choose, () => new BuiltInsModal(this.view.app, campaign, coreTables).open());
		}
		if (hidden.length > 0) {
			const names = hidden.map((category) => CATEGORY_LABELS[category]).join(", ");
			const text = shown.length === 0 ? "All hidden in this campaign." : `Hidden in this campaign: ${names}.`;
			listEl.createDiv({ cls: "strong-start-hint strong-start-tables-hidden", text });
		}
		for (const { category, tables } of found) {
			listEl.createEl("h5", { cls: "strong-start-tables-pack-category", text: CATEGORY_LABELS[category] });
			for (const core of tables) this.renderCoreRow(listEl, registry, core);
		}
	}

	/** The heading of a group of tables, with room for a button beside it. */
	private renderGroupHeader(listEl: HTMLElement, text: string): HTMLElement {
		const header = listEl.createDiv({ cls: "strong-start-tables-mytables-header" });
		header.createEl("h4", { cls: "strong-start-tables-category", text });
		return header;
	}

	/** `pack`: the one to put it in, or none for one of the GM's own. */
	private renderNewButton(header: HTMLElement, pack?: string): void {
		const newBtn = header.createEl("button", {
			cls: "strong-start-tables-new-button",
			text: "New table",
			attr: { type: "button" },
		});
		if (pack !== undefined) newBtn.setAttribute("aria-label", `New table in ${packName(pack)}`);
		this.onRowClick(newBtn, () => new TableEditorModal(this.view.app, this.view.plugin, undefined, pack).open());
	}

	private onRowClick(el: HTMLElement, cb: () => void): void {
		(this.rowScope ?? this.view).registerDomEvent(el, "click", cb);
	}

	private select(key: string, peekingShadowedCore = false): void {
		const page = this.containerEl.closest(".strong-start-body");
		if (page && !this.showDetail) this.listPageTop = page.scrollTop;
		this.selectedKey = key;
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
			const isActive = this.selectedKey === core.id && this.peekingShadowedCore;
			const row = listEl.createEl("button", {
				cls: "strong-start-tables-row strong-start-tables-row-shadowed",
				attr: { type: "button" },
			});
			this.markRow(row, row, isActive);
			row.createSpan({ text: core.name });
			const by = resolved.pack === undefined ? "your table" : packName(resolved.pack);
			row.createSpan({ cls: "strong-start-tables-shadowed-label", text: ` hidden — replaced by ${by}` });
			this.onRowClick(row, () => this.select(core.id, true));
			return;
		}

		const isActive = this.selectedKey === core.id && !this.peekingShadowedCore;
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
			.filter((t) => t.source === "user" && t.pack === undefined && this.isFound(t))
			.sort(byName);
		if (userTables.length === 0 && this.search.trim().length > 0) return;

		this.renderNewButton(this.renderGroupHeader(listEl, "My tables"));

		if (userTables.length === 0) {
			renderEmptyState(listEl, "No custom tables yet.");
			return;
		}
		for (const table of userTables) {
			this.renderUserRow(listEl, registry, table);
		}
	}

	/** Its tables without a category first, then by category. The pack's name
	 * finds all of them. */
	private renderPack(listEl: HTMLElement, registry: TableRegistry, pack: string): void {
		const inPack = registry.all().filter((table) => table.pack === pack);
		const found = inPack
			.filter((t) => this.isFound(t, packName(pack), t.category ? CATEGORY_LABELS[t.category] : ""))
			.sort(byName);
		if (found.length === 0 && this.search.trim().length > 0) return;

		this.renderNewButton(this.renderGroupHeader(listEl, packName(pack)), pack);
		if (inPack.length === 0) renderEmptyState(listEl, "No tables in this pack's folder yet.");
		for (const category of [undefined, ...TABLE_CATEGORIES]) {
			const tables = found.filter((table) => table.category === category);
			if (tables.length === 0) continue;
			if (category) listEl.createEl("h5", { cls: "strong-start-tables-pack-category", text: CATEGORY_LABELS[category] });
			for (const table of tables) this.renderUserRow(listEl, registry, table);
		}
	}

	/** A table that is in a pack goes from every campaign that doesn't use it:
	 * say where it went. */
	private renderUnusedPacks(listEl: HTMLElement): void {
		if (this.search.trim().length > 0) return;
		const inUse = new Set(this.view.plugin.packsInUse());
		const unused = (this.view.plugin.store?.packs() ?? []).filter((pack) => !inUse.has(pack));
		if (unused.length === 0) return;
		const line = listEl.createDiv({ cls: "strong-start-hint strong-start-tables-unused-packs" });
		line.createSpan({ text: unused.length === 1 ? `${packName(unused[0])} isn't used in this campaign.` : `${unused.length} packs aren't used in this campaign.` });
		const choose = line.createEl("button", { text: "Choose packs", attr: { type: "button", "data-key": "tables-choose-packs" } });
		this.onRowClick(choose, () => this.view.setMode("home", "foundation"));
	}

	private renderUserRow(listEl: HTMLElement, registry: TableRegistry, table: RollTable): void {
		const key = tableKey(table);
		const isActive = this.selectedKey === key && !this.peekingShadowedCore;
		const row = listEl.createDiv({ cls: "strong-start-tables-user-row", attr: { "data-key": `table-${key}` } });

		const nameBtn = row.createEl("button", {
			cls: "strong-start-tables-row-name",
			text: table.name,
			attr: { type: "button" },
		});
		this.markRow(row, nameBtn, isActive);
		this.onRowClick(nameBtn, () => this.select(key));

		if (this.coreIds.has(table.id) && registry.get(table.id) === table) {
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
			const { path, name, rows, category, pack } = table;
			new TableEditorModal(this.view.app, this.view.plugin, { path, name, rows, category }, pack).open();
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
			this.renderShadowedCorePeek(detailEl, table, registry.get(table.id)?.pack);
			return;
		}

		detailEl.createEl("h3", { text: table.name });
		detailEl.createEl("p", {
			cls: "strong-start-hint",
			text: `${table.pack === undefined ? "" : `${packName(table.pack)} · `}${tableSize(table.rows)}`,
		});
		this.renderToken(detailEl, table, registry.get(table.id) === table);

		const rollBtn = detailEl.createEl("button", {
			cls: "mod-cta strong-start-tables-roll-button",
			text: "Roll",
			attr: { "data-key": "tables-do-roll" },
		});
		this.reg(rollBtn, "click", () => this.rollAndPush(tableKey(table)));

		const stackEl = detailEl.createDiv({ cls: "strong-start-tables-result-stack" });
		const entries = this.stack.filter((e) => e.key === tableKey(table));
		if (entries.length === 0) {
			renderEmptyState(stackEl, "No rolls yet this session.");
		}
		for (const entry of entries) {
			this.renderStackEntry(stackEl, entry);
		}
	}

	/** What to write in another table's entry to roll on this one there.
	 * `everywhere`: not only in its own pack, where its id counts first. */
	private renderToken(detailEl: HTMLElement, table: RollTable, everywhere: boolean): void {
		const line = detailEl.createDiv({ cls: "strong-start-hint strong-start-tables-token" });
		// "d20 1" isn't dice, though its id "d20-1" is. A table is found by its name too.
		const written = parseDice(table.id) !== null ? table.name : table.id;
		const token = `{{${written}}}`;
		if (parseDice(written) !== null) {
			line.setText(`In other tables ${token} is dice or a number, not this table. Rename its note to roll on it from there.`);
			return;
		}
		line.createSpan({ text: everywhere ? "In other tables:" : `In other tables of ${packName(table.pack ?? "")}:` });
		line.createEl("code", { text: token });
		const copyBtn = line.createEl("button", {
			cls: "strong-start-icon-button",
			attr: { "aria-label": `Copy ${token}`, type: "button", "data-key": "tables-copy-token" },
		});
		setIcon(copyBtn, "copy");
		this.reg(copyBtn, "click", () => {
			void this.copyText(token).then((copied) => {
				if (copied) new Notice(`Copied ${token}.`);
			});
		});
	}

	/** Read-only view of a shadowed core table's own rows — the GM peeked at
	 * it from the muted "hidden" row (docs/plan.md's shadowing indicator). No
	 * roll button here: rolling `table.id` would hit the registry's live
	 * (shadowing) entry, not this one, which would silently roll the wrong
	 * table while displaying the other one's rows. `pack`: whose table it is
	 * that took its place, if not the GM's own. */
	private renderShadowedCorePeek(detailEl: HTMLElement, core: RollTable, pack: string | undefined): void {
		detailEl.createEl("h3", { text: core.name });
		detailEl.createDiv({
			cls: "strong-start-tables-shadow-banner",
			text:
				pack === undefined
					? "Hidden — replaced by your table. Delete or rename your table to restore the built-in."
					: `Hidden — replaced by a table of ${packName(pack)}, in the campaigns that use this pack.`,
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

	/** The table as it is by now: its note can have changed since it was drawn. */
	private roll(key: string): RollResult | null {
		const registry = this.view.plugin.tables;
		const table = registry?.all().find((listed) => tableKey(listed) === key);
		return registry && table ? rollTable(table, registry, this.view.plugin.rng) : null;
	}

	private rollAndPush(key: string): void {
		const result = this.roll(key);
		if (!result) {
			new Notice("That table has no rows to roll.");
			return;
		}
		this.stack.unshift({ key, result });
		this.render();
		announce(this.containerEl, result.text);
	}

	private rerollEntry(entry: StackEntry): void {
		const result = this.roll(entry.key);
		if (!result) return;
		entry.result = result;
		this.render();
		announce(this.containerEl, result.text);
	}

	private async copyText(text: string): Promise<boolean> {
		return (await tryFileOp(() => navigator.clipboard.writeText(text), "Couldn't copy that to the clipboard.")) !== null;
	}
}
