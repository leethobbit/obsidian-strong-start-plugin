// Pure — no `obsidian` import. A reference card is any note of the GM's, shown
// where they need to look something up (SCHEMA.md "Reference card").

import type { LazyCodec } from "../lib/frontmatter";
import { readTextList } from "../lib/lazy-list";

/** Run's drawer, or the prep step of that id. */
export const CARD_PLACES = ["run", "monsters", "rewards"] as const;
export type CardPlace = (typeof CARD_PLACES)[number];

export interface CardFm {
	/** As the note has it, so empty if it doesn't say. Ask `cardPlaces`. */
	showIn: CardPlace[];
}

export function readCardFm(fm: unknown): CardFm | null {
	if (typeof fm !== "object" || fm === null) return null;
	const names = readTextList((fm as Record<string, unknown>).showIn).map((text) => text.trim().toLowerCase());
	return { showIn: names.flatMap((name) => CARD_PLACES.find((place) => place === name) ?? []) };
}

export const CARD_CODEC: LazyCodec<CardFm> = {
	type: "card",
	read: readCardFm,
	write: ({ showIn }) => ({ type: "card", showIn }),
};

/** Where a card shows. In Run unless its note says otherwise. */
export function cardPlaces({ showIn }: CardFm): readonly CardPlace[] {
	return showIn.length > 0 ? showIn : ["run"];
}
