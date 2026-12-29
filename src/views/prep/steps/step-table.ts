import { rollTable } from "../../../tables/roll";
import { tableLabel } from "../../../tables/packs";
import type { StepTable } from "../../../tables/pack-schema";
import type { RollChipOptions } from "../../roll-chip";
import type { StepContext } from "../step-context";

type Roll = Pick<RollChipOptions, "sourceLabel" | "roll">;

/** Rolls on the table that the campaign's packs name for this, or does
 * `otherwise`. The table is looked up at each roll: it can have been edited
 * since the button was drawn. */
export function stepTableRoll(ctx: StepContext, what: StepTable, otherwise: Roll): Roll {
	const { plugin, campaign } = ctx;
	return {
		sourceLabel: () => {
			const table = plugin.stepTable(campaign, what);
			if (table) return tableLabel(table);
			return typeof otherwise.sourceLabel === "string" ? otherwise.sourceLabel : otherwise.sourceLabel();
		},
		roll: () => {
			const table = plugin.stepTable(campaign, what);
			return table && plugin.tables ? rollTable(table, plugin.tables, plugin.rng) : otherwise.roll();
		},
	};
}
