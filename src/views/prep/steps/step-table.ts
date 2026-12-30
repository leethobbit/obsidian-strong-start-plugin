import { rollTable } from "../../../tables/roll";
import { nameInPack, tableLabel, type NamedTable } from "../../../tables/packs";
import { renderRollButton, type RollChipOptions } from "../../roll-chip";
import type { RollResult } from "../../../tables/types";
import type { StepContext } from "../step-context";

// Buttons that roll on the tables that the campaign's packs name for a step. The
// table is looked up at each roll: it can have been edited since the button was
// drawn.

type Roll = Pick<RollChipOptions, "sourceLabel" | "roll">;

/** Rolls on the packs' treasure table, or does `otherwise`. */
export function treasureRoll(ctx: StepContext, otherwise: Roll): Roll {
	const named = (): NamedTable | undefined => ctx.plugin.stepTables(ctx.campaign, "treasureTable")[0];
	return {
		sourceLabel: () => {
			const now = named();
			if (now) return tableLabel(now.table);
			return typeof otherwise.sourceLabel === "string" ? otherwise.sourceLabel : otherwise.sourceLabel();
		},
		roll: () => {
			const now = named();
			return now ? rollOn(ctx, now) : otherwise.roll();
		},
	};
}

/** "Roll an encounter", if the packs have a table for it. If there are several,
 * the GM picks one, and it stays picked in this campaign. */
export function renderEncounterRoll(container: HTMLElement, ctx: StepContext, onInsert: (text: string) => void): void {
	const { plugin, campaign } = ctx;
	const named = plugin.stepTables(campaign, "encounterTables");
	const picked = plugin.encounterTable(campaign);
	if (!picked) return;
	const tables = named.map(({ table }) => table);
	renderRollButton(container, "Roll an encounter", {
		sourceLabel: () => {
			const now = plugin.encounterTable(campaign);
			return now ? tableLabel(now.table) : "";
		},
		roll: () => {
			const now = plugin.encounterTable(campaign);
			return now ? rollOn(ctx, now) : null;
		},
		onInsert,
		registerDomEvent: ctx.registerDomEvent,
		choice:
			named.length > 1
				? {
						label: "Encounter table",
						key: "encounter-table",
						options: new Map(named.map(({ name, table }) => [name, nameInPack(table, tables)])),
						value: picked.name,
						onChange: (name) => plugin.pickEncounterTable(campaign, name),
					}
				: undefined,
	});
}

function rollOn({ plugin }: StepContext, { table }: NamedTable): RollResult | null {
	return plugin.tables ? rollTable(table, plugin.tables, plugin.rng) : null;
}
