import { canLinkByPath } from "../../lib/note-link";
import { packName } from "../../tables/packs";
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
	const paths = plugin.store?.packs() ?? [];
	return paths.map((path) => {
		const name = packName(path);
		const count = tables.filter((table) => table.pack === path).length;
		const isShared = paths.some((other) => other !== path && packName(other).toLowerCase() === name.toLowerCase());
		const cannotLink = isShared && !canLinkByPath(path);
		const folder = path.slice(0, path.lastIndexOf("/"));
		const size = count > 0 ? `${count} ${count === 1 ? "table" : "tables"}` : "No tables";
		return {
			path,
			name,
			cannotLink,
			hint: !path.includes("/")
				? "Not in a folder. Move this note into the folder with the pack's tables."
				: cannotLink
					? `In ${folder}. Rename this pack's note to use it: another pack has the same name, and links can't have # ^ | [ ] in them.`
					: isShared || count === 0
						? `${size} in ${folder}`
						: size,
		};
	});
}

export function renderPackIntro(container: HTMLElement): void {
	container.createEl("h4", { cls: "strong-start-foundation-packs-title", text: "Packs" });
	container.createEl("p", { cls: "strong-start-hint", text: "Tables from a pack show only in the campaigns that use it." });
}

export function renderPackRow(
	container: HTMLElement,
	row: { key: string } & Pick<PackChoice, "name" | "hint">
): HTMLInputElement {
	const label = container.createEl("label", { cls: "strong-start-foundation-tools-row" });
	const box = label.createEl("input", { type: "checkbox", attr: { "data-key": row.key } });
	label.createDiv({ text: row.name }).createDiv({ cls: "strong-start-hint", text: row.hint });
	return box;
}
