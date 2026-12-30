import { rollTable } from "../../../tables/roll";
import { nameInPack, tableLabel } from "../../../tables/packs";
import type { StepTable } from "../../../tables/pack-schema";
import { renderRollButton, type RollChipOptions, type RollChoice } from "../../roll-chip";
import type { RollResult } from "../../../tables/types";
import type { StepContext } from "../step-context";

// Buttons that roll on the tables that the campaign's packs name for a step. The
// table is looked up at each roll: it can have been edited since the button was
// drawn.

interface Roll {
	sourceLabel: () => string;
	roll: () => RollResult | null;
}

const CHOICE: Record<StepTable, Pick<RollChoice, "label" | "key">> = {
	encounterTables: { label: "Encounter table", key: "encounter-table" },
	treasureTables: { label: "Treasure table", key: "treasure-table" },
};

/** Rolls on the table that the packs name, or does `otherwise`. If they name
 * several, the GM picks one, and it stays picked in this campaign. */
function stepRoll({ plugin, campaign }: StepContext, what: StepTable, otherwise: Roll): Roll & { choice?: RollChoice } {
	const picked = plugin.stepTable(campaign, what);
	const named = plugin.stepTables(campaign, what);
	const tables = named.map(({ table }) => table);
	return {
		sourceLabel: () => {
			const now = plugin.stepTable(campaign, what);
			return now ? tableLabel(now.table) : otherwise.sourceLabel();
		},
		roll: () => {
			const now = plugin.stepTable(campaign, what);
			if (!now) return otherwise.roll();
			return plugin.tables ? rollTable(now.table, plugin.tables, plugin.rng) : null;
		},
		choice:
			picked && named.length > 1
				? {
						...CHOICE[what],
						options: new Map(named.map(({ name, table }) => [name, nameInPack(table, tables)])),
						value: picked.name,
						onChange: (name) => plugin.pickStepTable(campaign, what, name),
					}
				: undefined,
	};
}

type Insert = Pick<RollChipOptions, "onInsert">;

/** "Roll treasure": the packs' tables, or `otherwise`. */
export function renderTreasureRoll(container: HTMLElement, ctx: StepContext, { onInsert, ...otherwise }: Roll & Insert): void {
	renderRollButton(container, "Roll treasure", { ...stepRoll(ctx, "treasureTables", otherwise), onInsert, registerDomEvent: ctx.registerDomEvent });
}

/** "Roll an encounter", if the packs have a table for it. */
export function renderEncounterRoll(container: HTMLElement, ctx: StepContext, onInsert: Insert["onInsert"]): void {
	if (!ctx.plugin.stepTable(ctx.campaign, "encounterTables")) return;
	const nothing: Roll = { sourceLabel: () => "", roll: () => null };
	renderRollButton(container, "Roll an encounter", { ...stepRoll(ctx, "encounterTables", nothing), onInsert, registerDomEvent: ctx.registerDomEvent });
}
