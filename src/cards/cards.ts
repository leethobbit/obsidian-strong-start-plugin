// Pure — no `obsidian` import. Which reference cards show where.

import { isBuiltIn, packName, packTitle } from "../tables/packs";
import type { CardPlace } from "./card-schema";

export interface CardNote {
	/** Of its note. There is none at the path of a built-in pack's (`isBuiltIn`). */
	path: string;
	places: readonly CardPlace[];
	/** Path of the note of the pack it is in. */
	pack?: string;
	/** Of a built-in pack or a copy of one: the GM didn't choose this card by
	 * itself, so it is a closed line until they open it. */
	startsClosed?: boolean;
}

export interface ShownCard extends Pick<CardNote, "path" | "startsClosed"> {
	label: string;
}

export function cardName(path: string): string {
	return path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/, "");
}

/** The cards in one place of a campaign that uses `packsInUse`: the GM's own,
 * which every campaign shows, then those of each pack, by name. */
export function cardsIn(place: CardPlace, cards: readonly CardNote[], packsInUse: readonly string[]): ShownCard[] {
	const there = cards
		.filter(({ places }) => places.includes(place))
		.sort((a, b) => cardName(a.path).localeCompare(cardName(b.path), undefined, { numeric: true }) || (a.path < b.path ? -1 : 1));
	const shown = [undefined, ...packsInUse].flatMap((pack) => there.filter((card) => card.pack === pack));
	// Headings show in lower case.
	const names = shown.map(({ path }) => cardName(path).toLowerCase());
	return shown.map((card, i) => {
		const name = cardName(card.path);
		const others = shown.filter((_, j) => j !== i && names[j] === names[i]);
		const isPackShared = !isBuiltIn(card.path) && others.some((other) => packOfCard(other).toLowerCase() === packOfCard(card).toLowerCase());
		const from = isPackShared ? card.path.slice(0, Math.max(0, card.path.lastIndexOf("/"))) : packOfCard(card);
		return { path: card.path, label: others.length > 0 && from.length > 0 ? `${name} (${from})` : name, startsClosed: card.startsClosed };
	});
}

/** The name of its pack, empty for one of the GM's own. */
function packOfCard({ pack }: CardNote): string {
	return pack === undefined ? "" : isBuiltIn(pack) ? packTitle(pack) : packName(pack);
}

/** The note's text without a first heading that only repeats its name: the
 * card's own heading says it already. */
export function cardText(body: string, name: string): string {
	const text = withoutBlankEnds(body);
	const heading = /^#[^\S\n]+(.*?)(?:[^\S\n]+#+)?[^\S\n]*(?:\n|$)/.exec(text);
	return heading?.[1].trim().toLowerCase() === name.toLowerCase() ? withoutBlankEnds(text.slice(heading[0].length)) : text;
}

/** The first line keeps its indent: it can be code. */
function withoutBlankEnds(text: string): string {
	return text.replace(/^(?:[^\S\n]*\n)+/, "").trimEnd();
}
