import { Notice, type App } from "obsidian";
import { isBuiltIn, packName, packTitle } from "../../tables/packs";
import { renderCopyPackButton } from "./copy-pack-modal";
import type { LazyCampaignView } from "../lazy-view";

// What the Roll and Generators tabs have in common: groups for the GM's own, for
// each pack in use, and for the built-ins.

type OnClick = (el: HTMLElement, cb: () => void) => void;

/** The heading of a group, with room for a button beside it. */
export function renderGroupHeader(container: HTMLElement, text: string): HTMLElement {
	const header = container.createDiv({ cls: "strong-start-tables-mytables-header" });
	header.createEl("h4", { cls: "strong-start-tables-category", text });
	return header;
}

/** "New table" beside a heading. `pack`: the one to put it in, or none for one
 * of the GM's own. */
export function renderNewButton(header: HTMLElement, what: string, pack: string | undefined, onClick: OnClick, open: () => void): void {
	const button = header.createEl("button", {
		cls: "strong-start-tables-new-button",
		text: `New ${what}`,
		attr: { type: "button", "data-key": `new-${what}-${pack ?? ""}` },
	});
	if (pack !== undefined) button.setAttribute("aria-label", `New ${what} in ${packName(pack)}`);
	onClick(button, open);
}

/** The heading of a pack's group. Nothing can be added to a built-in pack, only
 * to a copy of it. `what`: "table". `open`: the dialog for a new one. */
export function renderPackHeader(container: HTMLElement, view: LazyCampaignView, pack: string, what: string, onClick: OnClick, open: () => void): void {
	const { plugin } = view;
	const header = renderGroupHeader(container, packTitle(pack));
	if (isBuiltIn(pack)) renderCopyPackButton(header, plugin, pack, () => plugin.activeCampaign(), onClick);
	else renderNewButton(header, what, pack, onClick, open);
}

/** What is in a pack goes from every campaign that doesn't use it: say where it
 * went. `packs`: the ones that aren't used. */
export function renderUnusedPacks(container: HTMLElement, view: LazyCampaignView, packs: readonly string[], onClick: OnClick): void {
	if (packs.length === 0) return;
	const line = container.createDiv({ cls: "strong-start-hint strong-start-tables-unused-packs" });
	line.createSpan({ text: packs.length === 1 ? `${packName(packs[0])} isn't used in this campaign.` : `${packs.length} packs aren't used in this campaign.` });
	const choose = line.createEl("button", { text: "Choose packs", attr: { type: "button", "data-key": "tables-choose-packs" } });
	onClick(choose, () => view.setMode("home", "foundation"));
}

export async function openNoteAt(app: App, path?: string): Promise<void> {
	if (!path) return;
	const file = app.vault.getFileByPath(path);
	if (!file) {
		new Notice("That note couldn't be found — it may have been moved or deleted.");
		return;
	}
	await app.workspace.getLeaf(true).openFile(file);
}
