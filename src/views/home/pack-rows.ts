import { canLinkByPath } from "../../lib/note-link";
import { packName } from "../../tables/packs";
import { renderBoxRow } from "../panel-kit";
import type LazyCampaignPlugin from "../../../main";

// The boxes for a campaign's packs, on Foundation and in the wizard.

export interface PackChoice {
	path: string;
	name: string;
	hint: string;
	/** Another pack has its name, and its folder can't be named in a link: a link
	 * would lead to either. */
	cannotLink: boolean;
}

/** The packs in the vault, by name. */
export function packChoices(plugin: LazyCampaignPlugin): PackChoice[] {
	const tables = plugin.tableStore?.userTables() ?? [];
	const cards = plugin.store?.cards() ?? [];
	const paths = plugin.store?.packs() ?? [];
	return paths.map((path) => {
		const name = packName(path);
		const contents = [
			counted(tables.filter((table) => table.pack === path).length, "table"),
			counted(cards.filter((card) => card.pack === path).length, "reference card"),
		].filter((part) => part !== null);
		const isShared = paths.some((other) => other !== path && packName(other).toLowerCase() === name.toLowerCase());
		const cannotLink = isShared && !canLinkByPath(path);
		const folder = path.slice(0, path.lastIndexOf("/"));
		const size = contents.length > 0 ? contents.join(", ") : "No tables";
		return {
			path,
			name,
			cannotLink,
			hint: !path.includes("/")
				? "Not in a folder. Move this note into the folder with the pack's tables."
				: cannotLink
					? `In ${folder}. Rename this pack's note to use it: another pack has the same name, and links can't have # ^ | [ ] in them.`
					: isShared || contents.length === 0
						? `${size} in ${folder}`
						: size,
		};
	});
}

function counted(count: number, what: string): string | null {
	return count === 0 ? null : `${count} ${what}${count === 1 ? "" : "s"}`;
}

export function renderPackIntro(container: HTMLElement): void {
	container.createEl("h4", { cls: "strong-start-foundation-packs-title", text: "Packs" });
	container.createEl("p", { cls: "strong-start-hint", text: "Tables and reference cards from a pack show only in the campaigns that use it." });
}

export function renderPackRow(
	container: HTMLElement,
	row: { key: string } & Pick<PackChoice, "name" | "hint">
): HTMLInputElement {
	return renderBoxRow(container, row).box;
}
