// Pure — no `obsidian` import. Lenient reader / strict writer for the generator
// note (SCHEMA.md "Generator"). Its lines are in the note's body, written like a
// table's entries (`tables/parse-user-table.ts`).

import type { LazyCodec } from "../lib/frontmatter";
import { asText } from "../lib/lazy-list";

export const MAKES = ["npc", "location", "quest", "treasure"] as const;
export type Makes = (typeof MAKES)[number];

export interface GeneratorFm {
	/** What a result is. Without it, the GM picks where it goes each time. */
	makes?: Makes;
}

export function readGeneratorFm(fm: unknown): GeneratorFm | null {
	if (typeof fm !== "object" || fm === null) return null;
	return { makes: readMakes((fm as Record<string, unknown>).makes) };
}

/** However it is written. */
export function readMakes(value: unknown): Makes | undefined {
	const text = asText(value)?.trim().toLowerCase();
	return MAKES.find((makes) => makes === text);
}

export function writeGeneratorFm({ makes }: GeneratorFm): Record<string, unknown> {
	return { type: "generator", makes: makes ?? "" };
}

export const GENERATOR_CODEC: LazyCodec<GeneratorFm> = { type: "generator", read: readGeneratorFm, write: writeGeneratorFm };
