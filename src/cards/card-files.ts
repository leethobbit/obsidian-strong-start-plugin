import type { App } from "obsidian";
import { patchOrDropLazyFrontmatter } from "../lib/frontmatter";
import { CARD_CODEC, cardPlaces, type CardPlace } from "./card-schema";

/**
 * Show the note in the places that are true in `choices`, and not in those that
 * are false; any other place stays as the note has it. That makes an ordinary
 * note a reference card, and a card that shows nowhere any more an ordinary
 * note. Returns where it shows now.
 */
export async function setCardPlaces(app: App, path: string, choices: ReadonlyMap<CardPlace, boolean>): Promise<readonly CardPlace[]> {
	const wanted = [...choices].filter(([, show]) => show).map(([place]) => place);
	const card = await patchOrDropLazyFrontmatter(app, path, CARD_CODEC, (fm) => {
		const kept = (fm ? cardPlaces(fm) : []).filter((place) => choices.get(place) !== false);
		const showIn = [...kept, ...wanted.filter((place) => !kept.includes(place))];
		return showIn.length > 0 ? { showIn } : null;
	});
	return card?.showIn ?? [];
}
