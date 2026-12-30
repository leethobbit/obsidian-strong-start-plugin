import { FuzzySuggestModal, Notice, type App } from "obsidian";
import { parseDice } from "../../tables/dice";
import { nameInPack, tableLabel, withLastingId } from "../../tables/packs";
import { withoutHidden } from "../../tables/registry";
import { nameInBraces, rollTable } from "../../tables/roll";
import type { RollTable } from "../../tables/types";
import type LazyCampaignPlugin from "../../../main";

/**
 * "Roll on a table" command surface — fuzzy-pick any registered table (core,
 * or a core table shadowed by a user one from M5) and roll it once, showing
 * the result as a Notice. Deliberately simple: no insert target, no copy —
 * that's what the Tables panel is for.
 */
export class RollTableSuggestModal extends FuzzySuggestModal<RollTable> {
	constructor(
		app: App,
		private readonly plugin: LazyCampaignPlugin
	) {
		super(app);
		this.setPlaceholder("Roll on a table…");
	}

	getItems(): RollTable[] {
		return withoutHidden(this.plugin.tables?.all() ?? [], this.plugin.hiddenBuiltIns());
	}

	getItemText(item: RollTable): string {
		return tableLabel(item);
	}

	onChooseItem(item: RollTable): void {
		const registry = this.plugin.tables;
		if (!registry) return;
		const result = rollTable(item, registry, this.plugin.rng);
		if (!result) {
			new Notice("That table has no rows to roll.");
			return;
		}
		new Notice(result.text);
	}
}

/** Pick a table to name in a generator of `pack`, or in one of the GM's own. */
export class PickTableModal extends FuzzySuggestModal<RollTable> {
	/** What is listed, each with its label. */
	private readonly labels: ReadonlyMap<RollTable, string>;

	constructor(
		app: App,
		plugin: LazyCampaignPlugin,
		pack: string | undefined,
		private readonly onPick: (table: RollTable) => void
	) {
		super(app);
		this.setPlaceholder("Pick a table to roll on…");
		const tables = tablesToName(plugin, pack);
		this.labels = new Map(
			tables.map((table) => {
				const shelf = tables.filter((other) => other.pack === table.pack);
				return [table, tableLabel({ ...table, name: nameInPack(table, shelf) })];
			})
		);
	}

	getItems(): RollTable[] {
		return [...this.labels.keys()];
	}

	getItemText(item: RollTable): string {
		return this.labels.get(item) ?? item.name;
	}

	onChooseItem(item: RollTable): void {
		this.onPick(item);
	}
}

/** The tables that a note of `pack`, or one of the GM's own, can name in braces,
 * that pack's first. Not one whose name leads to another table from there, or
 * only as long as no other table comes. */
function tablesToName(plugin: LazyCampaignPlugin, pack: string | undefined): RollTable[] {
	const registry = plugin.tables?.snapshot();
	if (!registry) return [];
	const offered = withoutHidden(registry.all(), plugin.hiddenBuiltIns()).filter(
		(table) => registry.get(nameInBraces(table), { pack }) === table && parseDice(nameInBraces(table)) === null
	);
	const tables = withLastingId(offered, plugin.tableStore?.userTables() ?? []);
	return pack === undefined ? tables : [...tables.filter((table) => table.pack === pack), ...tables.filter((table) => table.pack !== pack)];
}
