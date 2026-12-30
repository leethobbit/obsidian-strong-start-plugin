import { Notice, Plugin, TFile, TFolder, type WorkspaceLeaf } from "obsidian";
import { DEFAULT_SETTINGS, type LazyCampaignPluginSettings } from "./src/settings/settings";
import { LazyCampaignPluginSettingTab } from "./src/settings/settings-tab";
import { CampaignStore } from "./src/campaigns/campaign-store";
import { campaignFolderExists, CreateCampaignModal } from "./src/campaigns/create-campaign";
import { createDemoCampaign, DEMO_CAMPAIGN_NAME } from "./src/campaigns/demo-campaign";
import { createStarterCampaign } from "./src/campaigns/starter-campaign";
import { WHITESPARROW_NAME } from "./src/content/whitesparrow";
import type { CampaignModel } from "./src/campaigns/types";
import { createNextSession } from "./src/sessions/session-files";
import { buildSessionSheet } from "./src/sessions/session-sheet";
import { stepsCalled, type StepDef } from "./src/sessions/steps";
import { buildPlayerRecap } from "./src/sessions/recap-export";
import { buildSessionZeroGuide } from "./src/checklist/guide-export";
import type { SessionModel } from "./src/sessions/types";
import { currentPath, noteRenamed } from "./src/lib/find-note";
import { tryFileOp } from "./src/lib/notify";
import { readRunClocks, RunClocks, type RunClock } from "./src/lib/run-clock";
import { createRng } from "./src/lib/rng";
import { BuiltInPacks } from "./src/tables/built-in-packs";
import type { StepTable } from "./src/tables/pack-schema";
import { namedTables, type NamedTable } from "./src/tables/packs";
import { buildRegistry, listed, type LiveRegistry } from "./src/tables/registry";
import { TableStore } from "./src/tables/table-store";
import type { RollTable, TableCategory } from "./src/tables/types";
import { CORE_TABLES } from "./src/content";
import { BUILT_IN_PACKS } from "./src/content/packs";
import { featureShown, hiddenFeatures } from "./src/features";
import { canBeCard, CardModal, isCard } from "./src/views/card-modal";
import { isPack, PackModal } from "./src/views/home/pack-modal";
import { MakePackModal, PackFolderModal } from "./src/views/tables/make-pack-modal";
import { RollTableSuggestModal } from "./src/views/tables/roll-table-modal";
import { LazyCampaignView, VIEW_TYPE_LAZY } from "./src/views/lazy-view";
import type { NavMode } from "./src/views/nav-model";
import { WelcomeModal } from "./src/help/welcome-modal";

// data.json shape. Settings live under a key so future siblings (telemetry,
// caches) can be added without a migration — and so nothing ever calls
// saveData(this.settings) directly, which would wipe those siblings.
interface PersistedData {
	settings: LazyCampaignPluginSettings;
	ui: {
		lastCampaignId?: string;
		lastMode?: string;
		/** The session path Prep and Run agree on showing (docs/plan.md M6:
		 * "Run mode shows the same session the prep board has selected"). */
		lastSessionPath?: string;
		/** Run mode's text-size stepper (top-bar overflow menu), M6. */
		runTextSize?: "sm" | "md" | "lg";
		/** Run mode's bottom Log/Notes pane — open state and active tab
		 * (device preference, same tier as `runTextSize`). */
		runBottomOpen?: boolean;
		runBottomTab?: "log" | "notes";
		/** Run mode's session clocks — see `lib/run-clock.ts`. */
		runClocks?: readonly RunClock[];
		/** By campaign id: the encounter and the treasure table that Prep rolls on,
		 * of several that its pack names. As the pack's note has it. */
		encounterTables?: Record<string, string>;
		treasureTables?: Record<string, string>;
	};
	hints: {
		dismissed: string[];
	};
}

/** The slowest double-click Windows can be set to is 900 ms. */
const DOUBLE_CLICK_MS = 1000;
const DEFAULT_UI: PersistedData["ui"] = {};
const DEFAULT_HINTS: PersistedData["hints"] = { dismissed: [] };

export default class LazyCampaignPlugin extends Plugin {
	settings: LazyCampaignPluginSettings = DEFAULT_SETTINGS;
	ui: PersistedData["ui"] = { ...DEFAULT_UI };
	hints: PersistedData["hints"] = { dismissed: [] };
	/** The session note `createSession` just made, until the store has indexed
	 * it — see `selectSession`. */
	createdSession: { path: string; campaignPath: string } | null = null;
	/** When `createSession` last made one. */
	private sessionCreatedAt = 0;
	private isUnloaded = false;
	/** How long each session has been played, across restarts. */
	runClocks = new RunClocks([], () => undefined);
	readonly builtInPacks = new BuiltInPacks(BUILT_IN_PACKS, (feature, campaign) => featureShown(this.settings, feature, campaign));
	store: CampaignStore | null = null;
	/** Parses/caches `type: table` notes into the user half of the rolling
	 * registry (M5) — `refreshRegistry()` folds it into `tables` alongside
	 * `CORE_TABLES`, user tables shadowing core ones by id. */
	tableStore: TableStore | null = null;
	/** The merged core+user registry every roller reads at roll time
	 * (`plugin.tables?.get(...)`/`.all()`) — always reassigned wholesale by
	 * `refreshRegistry()`, never mutated in place, so consumers that read it
	 * fresh on each roll (never captured at construction) pick up rebuilds
	 * automatically. */
	tables: LiveRegistry | null = null;
	/** One long-lived, unseeded generator reused for every UI roll (tests
	 * build their own seeded one via `createRng(seed)` for determinism). */
	rng: () => number = createRng();

	async onload(): Promise<void> {
		// onload is a budget: settings, commands, views, post-processors only.
		await this.loadPersisted();
		this.addSettingTab(new LazyCampaignPluginSettingTab(this.app, this));

		this.registerView(VIEW_TYPE_LAZY, (leaf) => new LazyCampaignView(leaf, this));

		this.addRibbonIcon("castle", "Open Strong Start", () => {
			void this.openView("home");
		});

		this.addCommand({
			id: "open",
			// Store rule: command names must NOT include the plugin name (the UI
			// already shows it) — obsidianmd/commands/no-plugin-name-in-command-name.
			name: "Open view",
			callback: () => {
				void this.openView("home");
			},
		});

		this.addCommand({
			id: "create-campaign",
			name: "Create campaign",
			callback: () => {
				new CreateCampaignModal(this.app, this).open();
			},
		});

		this.addCommand({
			id: "new-session",
			name: "New session",
			checkCallback: (checking) => {
				const campaign = this.activeCampaign();
				if (!campaign) return false;
				if (!checking) void this.createSessionAndOpen(campaign);
				return true;
			},
		});

		this.addCommand({
			id: "roll-table",
			name: "Roll on a table",
			checkCallback: (checking) => {
				if (!this.tables) return false;
				if (!checking) new RollTableSuggestModal(this.app, this).open();
				return true;
			},
		});

		this.addCommand({
			id: "make-pack",
			name: "Make a pack from a folder",
			callback: () => {
				new PackFolderModal(this.app, this).open();
			},
		});
		this.addCommand({
			id: "reference-card",
			name: "Show this note as a reference card",
			checkCallback: (checking) => {
				const note = this.app.workspace.getActiveFile();
				if (!canBeCard(this.app, note)) return false;
				if (!checking) new CardModal(this.app, this, note).open();
				return true;
			},
		});
		this.registerEvent(
			this.app.workspace.on("file-menu", (menu, file) => {
				if (file instanceof TFolder && !file.isRoot()) {
					menu.addItem((item) =>
						item
							.setTitle("Make a pack of tables")
							.setIcon("package")
							.onClick(() => new MakePackModal(this.app, this, file.path).open())
					);
				}
				if (file instanceof TFile && canBeCard(this.app, file)) {
					menu.addItem((item) =>
						item
							.setTitle(isCard(this.app, file) ? "Change this reference card" : "Make a reference card")
							.setIcon("book-open")
							.onClick(() => new CardModal(this.app, this, file).open())
					);
				}
				if (file instanceof TFile && isPack(this.app, file)) {
					menu.addItem((item) =>
						item
							.setTitle("Edit this pack")
							.setIcon("package")
							.onClick(() => new PackModal(this.app, this, file).open())
					);
				}
			})
		);

		this.addCommand({
			id: "create-starter-campaign",
			name: "Create starter campaign",
			callback: () => {
				void this.createStarterCampaignAndOpen();
			},
		});

		this.addCommand({
			id: "create-demo-campaign",
			name: "Create demo campaign",
			callback: () => {
				void (async () => {
					// Re-running mid-way through an existing copy would build a
					// half-duplicated hybrid (disambiguated entity notes whose
					// [[links]] resolve to the OLD campaign, then a throw on the
					// fixed-name session file) — refuse instead.
					if (campaignFolderExists(this.app, this.settings.campaignRoot, DEMO_CAMPAIGN_NAME)) {
						new Notice(`${DEMO_CAMPAIGN_NAME} already exists — delete its folder first to recreate it.`);
						return;
					}
					const created = await tryFileOp(
						() => createDemoCampaign(this.app, this.settings.campaignRoot),
						"Couldn't create the demo campaign — check the console for details."
					);
					if (!created) return;
					this.runClocks.resetIn(created.file.parent?.path ?? "");
					new Notice("Demo campaign created — delete its folder to remove it.");
					if (await this.selectNewCampaign(created.id)) await this.openView("home");
				})();
			},
		});

		this.addCommand({
			id: "show-welcome",
			name: "Show welcome",
			callback: () => {
				new WelcomeModal(this.app, this).open();
			},
		});

		this.addCommand({
			id: "copy-player-recap",
			name: "Copy player recap",
			checkCallback: (checking) => {
				const campaign = this.activeCampaign();
				const store = this.store;
				if (!campaign || !store) return false;
				if (store.sessionsOf(campaign.path).length === 0) return false;
				if (!checking) void this.copyPlayerRecap(campaign);
				return true;
			},
		});

		this.addCommand({
			id: "copy-session-zero-guide",
			name: "Copy session zero guide",
			checkCallback: (checking) => {
				const campaign = this.activeCampaign();
				if (!campaign) return false;
				if (!checking) void this.copySessionZeroGuide(campaign);
				return true;
			},
		});

		this.addCommand({
			id: "copy-session-sheet",
			name: "Copy session sheet",
			checkCallback: (checking) => {
				const campaign = this.activeCampaign();
				const store = this.store;
				if (!campaign || !store) return false;
				const sessions = store.sessionsOf(campaign.path);
				if (sessions.length === 0) return false;
				if (!checking) void this.copySessionSheet(campaign, sessions);
				return true;
			},
		});

		// Anything that scans the vault or attaches vault file-event listeners
		// belongs here — vault.on("create") fires per file during startup.
		this.app.workspace.onLayoutReady(() => {
			// Ahead of the store: what it tells the panels about a rename has
			// them looking for the open session under its new path.
			this.registerEvent(
				this.app.vault.on("rename", (file, oldPath) => {
					noteRenamed(oldPath, file.path);
					if (this.createdSession) this.createdSession.path = currentPath(this.app, this.createdSession.path);
					this.runClocks.renamed(oldPath, file.path);
					if (this.ui.lastSessionPath !== oldPath) return;
					this.ui.lastSessionPath = file.path;
					void this.persist();
				})
			);
			const store = this.addChild(new CampaignStore(this.app, this.builtInPacks));
			this.store = store;
			// Ahead of any view, so none of them waits for a note that is here.
			store.subscribe(() => {
				const created = this.createdSession;
				if (created && store.sessionsOf(created.campaignPath).some((s) => s.path === created.path)) this.createdSession = null;
			});
			this.tableStore = this.addChild(new TableStore(this.app, store));
			this.refreshRegistry();

			this.tableStore.setOnRefresh(() => {
				this.refreshRegistry();
				for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_LAZY)) {
					if (leaf.view instanceof LazyCampaignView) leaf.view.notifyTablesChanged();
				}
			});
			// The campaign store's initial scan already ran (synchronously,
			// inside its own `onload()` above) by the time `tableStore` subscribed
			// to it — this kicks the first parse of whatever table notes already
			// exist, same as any later `ensureFresh()` call from that subscription.
			void this.tableStore.ensureFresh();

			// First-run flow (docs/plan.md): shown once, ever, then replayable via
			// the command above and the Help panel's "Replay welcome" link.
			if (!this.hints.dismissed.includes("welcome")) {
				new WelcomeModal(this.app, this).open();
			}
		});
	}

	onunload(): void {
		this.isUnloaded = true;
		// Never detach leaves here — Obsidian owns leaf lifecycle. The view's
		// own onClose() tears down its store subscription.
	}

	/** Shared entry for the "Create starter campaign" command and the
	 * no-campaign CTAs (Dashboard empty state, wizard step 1): builds
	 * Whitesparrow, makes it active, and lands on Home. Returns false when
	 * creation failed (`tryFileOp` has already surfaced the Notice) so the
	 * wizard knows not to close itself. */
	async createStarterCampaignAndOpen(): Promise<boolean> {
		// Same re-run refusal as the demo command: a second run would
		// half-duplicate the folder and then throw on "Sessions/Session 1.md".
		if (campaignFolderExists(this.app, this.settings.campaignRoot, WHITESPARROW_NAME)) {
			new Notice(`${WHITESPARROW_NAME} already exists — delete or rename its folder to start fresh.`);
			return false;
		}
		const created = await tryFileOp(
			() => createStarterCampaign(this.app, this.settings.campaignRoot),
			"Couldn't create the starter campaign — check the console for details."
		);
		if (!created) return false;
		this.runClocks.resetIn(created.file.parent?.path ?? "");
		new Notice("Whitesparrow is ready — session 1 is fully prepped; swap the sample party for your own.");
		if (await this.selectNewCampaign(created.id)) await this.openView("home");
		return true;
	}

	/** The campaign to act on for global entry points (ribbon/command "New
	 * session"): the last one the GM looked at, falling back to the first
	 * campaign alphabetically. Null when the store isn't ready yet or there
	 * are no campaigns. */
	activeCampaign(): CampaignModel | null {
		const store = this.store;
		if (!store) return null;
		const campaigns = store.campaigns();
		if (campaigns.length === 0) return null;
		const remembered = this.ui.lastCampaignId
			? campaigns.find((c) => c.id === this.ui.lastCampaignId)
			: undefined;
		return remembered ?? campaigns[0] ?? null;
	}

	/** Make a campaign that was just created the active one. Resolves when the
	 * store lists it: a panel opened before that would show another one. False
	 * if there is nothing to open any more: another campaign was picked, or the
	 * plugin switched off. */
	async selectNewCampaign(campaignId: string): Promise<boolean> {
		this.ui.lastCampaignId = campaignId; // first: the store's news redraws the header
		await this.persist();
		await this.store?.whenListed(campaignId);
		return !this.isUnloaded && this.ui.lastCampaignId === campaignId;
	}

	/** Create the next session note and make it the one every panel shows. The
	 * store indexes it a moment later; Prep waits for that (`selectSession`).
	 * Null if that failed, or if it is the second half of a double click. */
	async createSession(campaign: CampaignModel): Promise<TFile | null> {
		const store = this.store;
		if (!store || Date.now() - this.sessionCreatedAt < DOUBLE_CLICK_MS) return null;

		this.sessionCreatedAt = Infinity; // not another one while this one is being made
		const file = await tryFileOp(
			() => createNextSession(this.app, this.settings, campaign, store),
			"Couldn't create the session note — check the console for details."
		);
		this.sessionCreatedAt = file ? Date.now() : 0;
		if (!file) return null;

		const indexed = store.sessionsOf(campaign.path).some((s) => s.path === file.path);
		this.createdSession = indexed ? null : { path: file.path, campaignPath: campaign.path };
		if (!indexed) this.runClocks.reset(file.path); // one from a deleted session of that name
		this.ui.lastSessionPath = file.path;
		void this.persist();
		return file;
	}

	/** Unless another campaign was opened meanwhile: Prep would show that one. */
	async createSessionAndOpen(campaign: CampaignModel): Promise<void> {
		const created = await this.createSession(campaign);
		if (created && this.activeCampaign()?.path === campaign.path) await this.openView("prep");
	}

	/** The "Copy session sheet" command's global entry point (Prep's toolbar
	 * overflow action calls the pure builder directly, since it already has the
	 * open session's cached body in hand) — resolves the same "current
	 * session" Run mode and the Generators panel use: whichever session Prep
	 * has selected, falling back to the latest. */
	async copySessionSheet(campaign: CampaignModel, sessions: SessionModel[]): Promise<void> {
		const target = sessions.find((s) => s.path === this.ui.lastSessionPath) ?? sessions[0];
		const file = this.app.vault.getFileByPath(target.path);
		if (!(file instanceof TFile)) return;

		const body = await this.readForCopy(file);
		if (body === null) return;
		const sheet = buildSessionSheet(campaign.name, target, body, this.store?.packSays(campaign, "monstersName"));
		const copied = await tryFileOp(
			() => navigator.clipboard.writeText(sheet),
			"Couldn't copy the session sheet to the clipboard."
		);
		if (copied !== null) new Notice("Session sheet copied.");
	}

	/** The player-facing recap export (docs/plan.md M15): every played
	 * session's `## Recap` + revealed secrets only — the pure builder
	 * (`sessions/recap-export.ts`) excludes everything else by construction. */
	async copyPlayerRecap(campaign: CampaignModel): Promise<void> {
		const store = this.store;
		if (!store) return;

		const sessions = store.sessionsOf(campaign.path);
		const sources = [];
		for (const session of sessions) {
			const file = this.app.vault.getFileByPath(session.path);
			if (!(file instanceof TFile)) continue;
			const body = await this.readForCopy(file);
			if (body === null) return; // a recap with a session missing looks complete
			sources.push({ session, body });
		}

		const recap = buildPlayerRecap(campaign.name, sources);
		if (recap === null) {
			new Notice("Nothing played yet — recaps come from ended sessions.");
			return;
		}
		const copied = await tryFileOp(
			() => navigator.clipboard.writeText(recap),
			"Couldn't copy the recap to the clipboard."
		);
		if (copied !== null) new Notice("Player recap copied — unrevealed secrets stayed home.");
	}

	/** The session-zero one-page guide export (docs/plan.md M15): pitch +
	 * truths + expectations + lines/veils as a hand-to-players note. */
	async copySessionZeroGuide(campaign: CampaignModel): Promise<void> {
		const campaignFile = this.app.vault.getFileByPath(campaign.path);
		if (!(campaignFile instanceof TFile)) return;
		const campaignBody = await this.readForCopy(campaignFile);
		if (campaignBody === null) return;

		const zero = this.store?.sessionZeroOf(campaign.path) ?? null;
		let sessionZero: { lines: readonly string[]; veils: readonly string[]; body: string } | undefined;
		if (zero) {
			const zeroFile = this.app.vault.getFileByPath(zero.path);
			if (zeroFile instanceof TFile) {
				const body = await this.readForCopy(zeroFile);
				if (body === null) return;
				sessionZero = { lines: zero.lines, veils: zero.veils, body };
			}
		}

		const guide = buildSessionZeroGuide({ campaignName: campaign.name, campaignBody, sessionZero });
		if (guide === null) {
			new Notice("Nothing to hand out yet — write a pitch or some truths first.");
			return;
		}
		const copied = await tryFileOp(
			() => navigator.clipboard.writeText(guide),
			"Couldn't copy the guide to the clipboard."
		);
		if (copied !== null) new Notice("Session zero guide copied.");
	}

	private readForCopy(file: TFile): Promise<string | null> {
		return tryFileOp(() => this.app.vault.cachedRead(file), `Couldn't read "${file.basename}", so nothing was copied.`);
	}

	/** Rebuild `this.tables` from `CORE_TABLES` + whatever `tableStore` has
	 * currently parsed — the single seam every registry rebuild goes through
	 * (initial build and every later table-store invalidation alike). Which
	 * tables it lists follows the settings and the open campaign by itself. */
	refreshRegistry(): void {
		this.tables = this.registryFor(() => this.packsInUse());
	}

	/** The registry of a campaign that uses these packs (paths). */
	registryFor(packs: () => readonly string[]): LiveRegistry {
		return buildRegistry(CORE_TABLES, this.tableStore?.userTables() ?? [], () => this.hiddenFeatures(), packs);
	}

	/** Paths of the open campaign's packs. Without a campaign there is nothing
	 * to go by, so all of the vault's, and the built-in ones that are on by
	 * themselves. */
	packsInUse(): string[] {
		const { store } = this;
		const campaign = this.activeCampaign();
		if (!store) return [];
		return campaign ? store.packsOf(campaign) : store.withThoseOn(store.packs(), {});
	}

	/** Those of the vault: nobody misses a built-in pack that they never picked. */
	unusedPacks(): string[] {
		const inUse = this.packsInUse();
		return (this.store?.packs() ?? []).filter((pack) => !inUse.includes(pack));
	}

	/** The tables that the campaign's packs name for a roll button in Prep. */
	stepTables(campaign: CampaignModel, what: StepTable): NamedTable[] {
		const { store, tables } = this;
		return store && tables ? namedTables(store.packNotes(store.packsOf(campaign)), what, tables) : [];
	}

	/** Of several of those, the one that was picked last in this campaign; the first
	 * one until then. */
	stepTable(campaign: CampaignModel, what: StepTable): NamedTable | undefined {
		const tables = this.stepTables(campaign, what);
		return tables.find(({ name }) => name === this.ui[what]?.[campaign.id]) ?? tables[0];
	}

	pickStepTable(campaign: CampaignModel, what: StepTable, name: string): void {
		this.ui[what] = { ...this.ui[what], [campaign.id]: name };
		void this.persist();
	}

	/** The eight steps as this campaign calls them. */
	stepsOf(campaign: CampaignModel | null): readonly StepDef[] {
		return stepsCalled(campaign ? this.store?.packSays(campaign, "monstersName") : undefined);
	}

	private hiddenFeatures(): Set<string> {
		return hiddenFeatures(this.settings, this.activeCampaign());
	}

	/** The built-in tables that show in the open campaign, shadowed ones
	 * included. */
	coreTables(): RollTable[] {
		return listed(CORE_TABLES, this.hiddenFeatures());
	}

	/** The categories whose built-in tables the open campaign doesn't list. */
	hiddenBuiltIns(): ReadonlySet<TableCategory> {
		return new Set(this.activeCampaign()?.hiddenBuiltIns);
	}

	/** Called by the settings tab after any feature toggle: re-render open
	 * views so feature-gated UI appears/disappears without a mode switch. */
	notifyFeaturesChanged(): void {
		for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_LAZY)) {
			if (leaf.view instanceof LazyCampaignView) leaf.view.notifyTablesChanged();
		}
	}

	/** Single funnel to the host view: reuse the existing leaf if one is open,
	 * otherwise create it — only one instance ever (AGENTS.md). */
	async openView(mode: NavMode, subtab?: string): Promise<void> {
		const existing = this.app.workspace.getLeavesOfType(VIEW_TYPE_LAZY);
		const leaf: WorkspaceLeaf = existing[0] ?? this.app.workspace.getLeaf(true);
		if (existing.length === 0) {
			await leaf.setViewState({ type: VIEW_TYPE_LAZY, active: true });
		}
		await this.app.workspace.revealLeaf(leaf);

		// A leaf restored with the workspace holds a DeferredView until it's
		// first shown — without materializing it here, the instanceof check
		// silently skips the mode/subtab jump the caller asked for.
		await leaf.loadIfDeferred();

		if (leaf.view instanceof LazyCampaignView) {
			leaf.view.setMode(mode, subtab);
		}
	}

	async loadPersisted(): Promise<void> {
		const data = ((await this.loadData()) ?? {}) as Partial<PersistedData>;
		this.settings = { ...DEFAULT_SETTINGS, ...data.settings };
		this.ui = { ...DEFAULT_UI, ...data.ui };
		this.hints = { dismissed: [...(data.hints?.dismissed ?? DEFAULT_HINTS.dismissed)] };
		this.runClocks = new RunClocks(readRunClocks(this.ui.runClocks), (clocks) => {
			this.ui.runClocks = clocks;
			void this.persist();
		});
	}

	/** Obsidian calls this when a sync has replaced `data.json`. Without it the
	 * next save here would put the other device's changes back. Which session is
	 * open, the text size and the like stay this device's own. Nothing is saved
	 * in reply, or two devices would go on answering each other. */
	async onExternalSettingsChange(): Promise<void> {
		// Unreadable while the sync is still writing it: there will be another call.
		const data = (await this.loadData().catch(() => null)) as Partial<PersistedData> | null;
		if (!data) return;
		const before = JSON.stringify(this.settings);
		this.settings = { ...DEFAULT_SETTINGS, ...data.settings };
		this.hints.dismissed = [...new Set([...this.hints.dismissed, ...(data.hints?.dismissed ?? [])])];
		this.ui.runClocks = this.runClocks.adopt(readRunClocks(data.ui?.runClocks));
		// A running clock is saved every minute. A redraw each time would close the
		// dice popover and take a rolled idea away.
		if (JSON.stringify(this.settings) !== before) this.notifyFeaturesChanged();
	}

	async persist(): Promise<void> {
		const data: PersistedData = { settings: this.settings, ui: this.ui, hints: this.hints };
		await this.saveData(data);
	}
}
