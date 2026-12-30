import { canLinkByPath } from "../../lib/note-link";
import { creditOf, type PackLicence } from "../../tables/built-in-packs";
import { STEP_TABLES, type StepTable } from "../../tables/pack-schema";
import { packName, packTitle, tablesSaid, type PackNote } from "../../tables/packs";
import type { TableRegistry } from "../../tables/registry";
import { renderBoxRow } from "../panel-kit";
import type LazyCampaignPlugin from "../../../main";

// The boxes for a campaign's packs, on Foundation and in the wizard.

export interface PackChoice {
	path: string;
	name: string;
	/** The name, with the folder if another pack has it too. */
	fullName: string;
	hint: string;
	/** Another pack has its name, and its folder can't be named in a link: a link
	 * would lead to either. */
	cannotLink: boolean;
	/** Of a built-in pack. */
	licence?: PackLicence;
}

const TABLE_FOR: Record<StepTable, string> = { encounterTables: "encounter table", treasureTables: "treasure table" };

/** The packs to pick from: those in the vault by name, then the built-in ones. */
export function packChoices(plugin: LazyCampaignPlugin): PackChoice[] {
	const registry = plugin.tables;
	const notes = plugin.store?.packNotes() ?? [];
	const paths = notes.map(({ path }) => path);
	const contentsOf = packContents(plugin);
	const inVault = notes.map((note): PackChoice => {
		const { path } = note;
		const name = packName(path);
		const contents = contentsOf(path);
		const isShared = paths.some((other) => other !== path && packName(other).toLowerCase() === name.toLowerCase());
		const cannotLink = isShared && !canLinkByPath(path);
		const folder = path.slice(0, path.lastIndexOf("/"));
		const size = contents.length > 0 ? contents.join(", ") : "No tables";
		const missing = registry ? missingTables(note, registry) : "";
		return {
			path,
			name,
			fullName: isShared && path.includes("/") ? `${name} in ${folder}` : name,
			cannotLink,
			hint: !path.includes("/")
				? "Not in a folder. Move this note into the folder with the pack's tables."
				: cannotLink
					? `In ${folder}. Rename this pack's note to use it: another pack has the same name, and links can't have # ^ | [ ] in them.`
					: isShared || contents.length === 0
						? `${size} in ${folder}${missing}`
						: `${size}${missing}`,
		};
	});
	const builtIn = plugin.builtInPacks.paths().map((path): PackChoice => {
		const name = packTitle(path);
		return { path, name, fullName: name, cannotLink: false, hint: contentsOf(path).join(", "), licence: plugin.builtInPacks.at(path)?.licence };
	});
	return [...inVault, ...builtIn];
}

/** What is in a pack, by its path: "3 tables", "1 generator". */
export function packContents(plugin: LazyCampaignPlugin): (pack: string) => string[] {
	const kinds = [
		{ what: "table", all: plugin.tableStore?.userTables() ?? [] },
		{ what: "generator", all: plugin.tableStore?.generators() ?? [] },
		{ what: "reference card", all: plugin.store?.cards() ?? [] },
	];
	return (pack) => kinds.flatMap(({ what, all }) => counted(all.filter((each) => each.pack === pack).length, what) ?? []);
}

/** The tables it names for the steps that aren't there. */
function missingTables(note: PackNote, registry: TableRegistry): string {
	return STEP_TABLES.flatMap((what) => {
		const names = tablesSaid(note.says, what).filter((name) => !registry.inPack(name, note.path));
		if (names.length === 0) return [];
		return names.length === 1
			? `. Its ${TABLE_FOR[what]}, ${names[0]}, isn't there`
			: `. ${names.length} of its ${TABLE_FOR[what]}s aren't there: ${names.join(", ")}`;
	}).join("");
}

function counted(count: number, what: string): string | null {
	return count === 0 ? null : `${count} ${what}${count === 1 ? "" : "s"}`;
}

export function renderPackIntro(container: HTMLElement): void {
	container.createEl("h4", { cls: "strong-start-foundation-packs-title", text: "Packs" });
	container.createEl("p", { cls: "strong-start-hint", text: "Tables, generators and reference cards from a pack show only in the campaigns that use it." });
}

export interface PackRow {
	box: HTMLInputElement;
	/** The box and what is about it, with room for a button beside them. */
	el: HTMLElement;
	/** Say why the box is as it is; "" if there is nothing to say. */
	explain: (text: string) => void;
}

export function renderPackRow(
	container: HTMLElement,
	{ licence, ...row }: { key: string } & Pick<PackChoice, "name" | "hint" | "licence">
): PackRow {
	const el = container.createDiv({ cls: "strong-start-foundation-pack" });
	const { box, nameEl } = renderBoxRow(el, row);
	const why = nameEl.createDiv({ cls: "strong-start-hint" });
	// Not in the label: a screen reader would read all of it out with the box.
	if (licence) {
		const noticeEl = container.createDiv({ cls: "strong-start-hint strong-start-foundation-pack-licence", text: `${creditOf(licence)} ` });
		noticeEl.createEl("a", { text: licence.title, href: licence.url, attr: { target: "_blank", rel: "noopener" } });
	}
	return { box, el, explain: (text) => why.setText(text) };
}
