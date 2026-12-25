import { Notice, normalizePath, type App, type TFolder } from "obsidian";
import { FormModal } from "../lib/form-modal";
import { textField } from "../lib/form-fields";
import { tryFileOp } from "../lib/notify";
import { findNote } from "../lib/find-note";
import { patchLazyFrontmatter } from "../lib/frontmatter";
import { toSafeFilename } from "../lib/slug";
import { renameNote } from "./campaign-link";
import { CAMPAIGN_CODEC } from "./campaign-schema";
import type { CampaignModel } from "./types";

/**
 * Rename a campaign: the note first (so that every `campaign: "[[...]]"` link
 * is updated), then the folder-note's folder when it shares the campaign's
 * name, keeping the `<Name>/<Name>.md` convention.
 * Collisions abort with a Notice rather than overwrite.
 */
export async function renameCampaign(app: App, campaign: CampaignModel, newName: string): Promise<boolean> {
	// Found by whatever it is called now: an earlier try may have renamed it.
	const file = findNote(app, campaign.path);
	if (!file) return false;

	const safeName = toSafeFilename(newName);
	if (safeName.length === 0) {
		new Notice("Give the campaign a name first.");
		return false;
	}
	if (safeName === file.basename) return true;

	const folder = file.parent;
	const folderIsCampaignFolder = folder !== null && folder.name === file.basename;

	const newNotePath = normalizePath(`${folder ? folder.path : ""}/${safeName}.md`);
	if (app.vault.getFileByPath(newNotePath)) {
		new Notice(`A note named "${safeName}" already exists there.`);
		return false;
	}
	await renameNote(app, file, newNotePath, async () => {
		if (folderIsCampaignFolder) await renameCampaignFolder(app, folder, safeName);
	});
	return true;
}

async function renameCampaignFolder(app: App, folder: TFolder, name: string): Promise<void> {
	if (!folder.parent) return;
	const newPath = normalizePath(`${folder.parent.path}/${name}`);
	if (app.vault.getFolderByPath(newPath) || app.vault.getFileByPath(newPath)) {
		new Notice(`Renamed the note, but a folder named "${name}" already exists — the campaign folder kept its old name.`);
		return;
	}
	await app.fileManager.renameFile(folder, newPath);
}

/** Toggle archived state through the campaign codec ("cleared = deleted":
 * active is the absent default, so unarchiving removes the key). */
export async function setCampaignStatus(
	app: App,
	campaign: CampaignModel,
	status: CampaignModel["status"]
): Promise<void> {
	await patchLazyFrontmatter(app, campaign.path, CAMPAIGN_CODEC, (fm) => ({ ...fm, status }));
}

export class RenameCampaignModal extends FormModal {
	private name: string;

	constructor(
		app: App,
		private readonly campaign: CampaignModel
	) {
		super(app);
		this.name = campaign.name;
	}

	protected render(): void {
		this.setTitle("Rename campaign");

		const nameInput = textField(this.contentEl, {
			name: "Name",
			value: this.campaign.name,
			onChange: (value) => {
				this.name = value;
			},
		});
		this.registerFirstInput(nameInput);

		this.bindEnterToSubmit(this.contentEl, () => this.handleSubmit());
		this.renderButtons(this.contentEl, {
			ctaText: "Rename",
			onSubmit: () => this.handleSubmit(),
		});
	}

	private async handleSubmit(): Promise<void> {
		const renamed = await tryFileOp(
			() => renameCampaign(this.app, this.campaign, this.name.trim()),
			"Couldn't rename the campaign — check the console for details."
		);
		if (renamed) this.close();
	}
}
