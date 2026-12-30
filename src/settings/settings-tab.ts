import { normalizePath, Notice, type App, PluginSettingTab, Setting, type SettingDefinitionItem } from "obsidian";
import type LazyCampaignPlugin from "../../main";
import { DEFAULT_SETTINGS } from "./settings";
import { FEATURES, featureEnabled } from "../features";
import { sceneCarryEnabled } from "../sessions/scene-carryover";
import {
	ATTRIBUTION_TEXT,
	ATTRIBUTION_URL,
	MONSTER_BUILDER_ATTRIBUTION_TEXT,
	MONSTER_BUILDER_ATTRIBUTION_URL,
} from "../content/attribution";
import { creditOf } from "../tables/built-in-packs";

/** Prefix of a feature toggle's control key; the rest is the feature's id. */
const FEATURE_KEY = "feature:";

type RowControl =
	| { type: "text"; key: string; placeholder: string }
	| { type: "toggle"; key: string; disabled?: () => boolean };

/** One setting, in the shape Obsidian's declarative settings take (1.13+). */
type SettingRow = { name: string; desc: string | DocumentFragment } & (
	| { control: RowControl }
	| { render: (setting: Setting) => void }
	| object
);

interface SettingSection {
	heading?: string;
	rows: SettingRow[];
}

/** Every setting is listed once, in `sections()`. Obsidian 1.13+ draws and
 * searches that list itself; older versions get it from `display()`. */
export class LazyCampaignPluginSettingTab extends PluginSettingTab {
	plugin: LazyCampaignPlugin;

	constructor(app: App, plugin: LazyCampaignPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	// Store rules: no top-level "Settings" heading, sentence case throughout.
	private sections(): SettingSection[] {
		return [
			{
				rows: [
					{
						name: "Campaign folder",
						desc: "Where new campaigns are created, relative to the vault root.",
						control: { type: "text", key: "campaignRoot", placeholder: DEFAULT_SETTINGS.campaignRoot },
					},
					{
						name: "Carry unplayed scenes",
						desc: "New sessions start with the latest session's unchecked scenes, the same way unrevealed secrets carry over. Needs the Scene carry-over feature below.",
						control: {
							type: "toggle",
							key: "carryScenes",
							disabled: () => !sceneCarryEnabled(this.plugin.settings),
						},
					},
					{
						name: "Reset tips and welcome",
						desc: "Clears every dismissed tip and shows the welcome guide again next time you open the view.",
						render: (setting) => {
							setting.addButton((button) =>
								button.setButtonText("Reset").onClick(async () => {
									this.plugin.hints.dismissed = [];
									await this.plugin.persist();
									new Notice("Tips and welcome reset.");
								})
							);
						},
					},
				],
			},
			{
				heading: "Features",
				rows: FEATURES.map((feature) => ({
					name: feature.label,
					desc: feature.description,
					control: { type: "toggle", key: FEATURE_KEY + feature.id },
				})),
			},
			{
				heading: "About",
				rows: [
					{
						name: "Built-in tables and generators",
						desc: attribution(ATTRIBUTION_TEXT, "Lazy GM's Resource Document", ATTRIBUTION_URL),
					},
					{
						name: "Monster builder",
						desc: attribution(
							MONSTER_BUILDER_ATTRIBUTION_TEXT,
							"Lazy GM's 5e Monster Builder Resource Document",
							MONSTER_BUILDER_ATTRIBUTION_URL
						),
					},
					// Also those whose feature is off: they are in the plugin all the same.
					...this.plugin.builtInPacks.all().map(({ name, licence }) => ({
						name: `${name} pack`,
						desc: attribution(creditOf(licence), licence.title, licence.url),
					})),
				],
			},
		];
	}

	getSettingDefinitions(): SettingDefinitionItem[] {
		return this.sections().flatMap(({ heading, rows }): SettingDefinitionItem[] =>
			heading ? [{ type: "group", heading, items: rows }] : rows
		);
	}

	getControlValue(key: string): unknown {
		const { settings } = this.plugin;
		if (key.startsWith(FEATURE_KEY)) return featureEnabled(settings, key.slice(FEATURE_KEY.length));
		return key === "carryScenes" ? settings.carryScenes : settings.campaignRoot;
	}

	/** Must stay overridden: Obsidian's own version saves `plugin.settings` as
	 * the whole of data.json, which would drop the clocks and dismissed tips. */
	async setControlValue(key: string, value: unknown): Promise<void> {
		const { settings } = this.plugin;
		if (key.startsWith(FEATURE_KEY)) {
			const id = key.slice(FEATURE_KEY.length);
			const disabled = new Set(settings.disabledFeatures);
			if (value) disabled.delete(id);
			else disabled.add(id);
			settings.disabledFeatures = [...disabled];
			await this.plugin.persist();
			// Feature-gated UI (5e reference, solo tables, session-zero tab) must
			// follow the toggle while the view is open.
			this.plugin.notifyFeaturesChanged();
			return;
		}
		if (key === "carryScenes") settings.carryScenes = value === true;
		else if (key === "campaignRoot" && typeof value === "string") {
			settings.campaignRoot = normalizePath(value.trim() || DEFAULT_SETTINGS.campaignRoot);
		}
		await this.plugin.persist();
	}

	/** Obsidian before 1.13 only; newer versions never call this. */
	display(): void {
		const { containerEl } = this;
		containerEl.empty();
		const refreshers: (() => void)[] = [];
		const save = async (key: string, value: unknown): Promise<void> => {
			await this.setControlValue(key, value);
			for (const refresh of refreshers) refresh();
		};

		for (const { heading, rows } of this.sections()) {
			if (heading) new Setting(containerEl).setName(heading).setHeading();
			for (const row of rows) {
				const setting = new Setting(containerEl).setName(row.name).setDesc(row.desc);
				if ("render" in row) row.render(setting);
				else if ("control" in row) this.addControl(setting, row.control, save, refreshers);
			}
		}
		for (const refresh of refreshers) refresh();
	}

	private addControl(
		setting: Setting,
		control: RowControl,
		save: (key: string, value: unknown) => Promise<void>,
		refreshers: (() => void)[]
	): void {
		const value = this.getControlValue(control.key);
		if (control.type === "text") {
			setting.addText((text) =>
				text
					.setPlaceholder(control.placeholder)
					.setValue(String(value))
					.onChange((typed) => save(control.key, typed))
			);
			return;
		}
		const { disabled } = control;
		setting.addToggle((toggle) => {
			toggle.setValue(value === true).onChange((on) => save(control.key, on));
			if (disabled) {
				refreshers.push(() => {
					toggle.setDisabled(disabled());
				});
			}
		});
	}
}

/** The required credit with a link to its source document. */
function attribution(text: string, title: string, url: string): DocumentFragment {
	return createFragment((fragment) => {
		fragment.appendText(`${text} `);
		// Document title, not a sentence — keep the source's own capitalization.
		fragment.createEl("a", { text: title, href: url, attr: { target: "_blank", rel: "noopener" } });
	});
}
