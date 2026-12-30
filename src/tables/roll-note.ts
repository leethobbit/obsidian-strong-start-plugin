// Pure — no `obsidian` import. What a table's or generator's note says, read the
// same way for a note in the vault and for one of a built-in pack.

import { GENERATOR_CODEC, readGeneratorFm, type GeneratorFm } from "../generators/generator-schema";
import { slugify } from "../lib/slug";
import { parseUserTableBody } from "./parse-user-table";
import { readTableFm } from "./table-schema";
import type { RollTable } from "./types";

export interface RollNote {
	table: RollTable;
	/** It is a generator, not a table: what is in `table` is its name, place and
	 * lines. */
	generator?: GeneratorFm;
}

/** `lazy`: what is under `lazyCampaign`. `body`: the text below the properties. */
export function readRollNote(
	{ path, name, pack }: { path: string; name: string; pack: string | undefined },
	lazy: Record<string, unknown>,
	body: string
): RollNote {
	const generator = lazy.type === GENERATOR_CODEC.type ? (readGeneratorFm(lazy) ?? undefined) : undefined;
	const fm = generator ? null : readTableFm(lazy);
	return {
		table: {
			id: fm?.tableId ?? slugify(name),
			name,
			source: "user",
			category: fm?.category,
			rows: parseUserTableBody(body, generator && "list"),
			path,
			pack,
		},
		generator,
	};
}
