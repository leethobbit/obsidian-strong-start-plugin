import { Component, DropdownComponent, ItemView, Menu, setIcon, TFile, type WorkspaceLeaf } from "obsidian";
import type LazyCampaignPlugin from "../../main";
import { RenameCampaignModal, setCampaignStatus } from "../campaigns/campaign-actions";
import type { CampaignModel } from "../campaigns/types";
import { tryFileOp } from "../lib/notify";
import { PointerHold } from "../lib/pointer-hold";
import { isMobile } from "../lib/platform";
import { focusRegion, preserveFocus } from "../lib/focus-preserve";
import { markChosen, RenderScopes, showMenu } from "./panel-kit";
import { RollTableSuggestModal } from "./tables/roll-table-modal";
import { DESTINATIONS, type NavDestination, type NavGroup, type NavMode } from "./nav-model";
import { PhoneShell } from "./phone/phone-shell";
import { openMoreSheet } from "./phone/more-sheet";
import { KeyboardWatcher } from "./phone/keyboard-watch";
import { HomePanel, type HomeSubtab } from "./home/home-panel";
import { PrepPanel } from "./prep/prep-panel";
import { RunPanel } from "./run/run-panel";
import { TablesPanel } from "./tables/tables-panel";
import { SecretsPanel } from "./secrets/secrets-panel";
import { HelpPanel } from "./help-panel";

export const VIEW_TYPE_LAZY = "strong-start";

interface Panel {
	/** `changedPaths` is only passed on a campaign-store notification (never
	 * on a fresh mount/mode switch) — see `prep/prep-panel.ts` for the panel
	 * that actually uses it (self-write/focus-preserve gating). Panels that
	 * don't care can keep the parameterless `render(): void` signature. */
	render(changedPaths?: ReadonlySet<string>): void;
}

const RAIL_GROUP_ORDER: readonly NavGroup[] = ["hub", "pipeline", "insight"];

const HOME_SUBTABS: readonly HomeSubtab[] = ["dashboard", "sessions", "world", "foundation", "session-zero"];

function isHomeSubtab(value: string | undefined): value is HomeSubtab {
	return HOME_SUBTABS.some((s) => s === value);
}

/**
 * The single host view. Every surface is a panel swapped inside this view,
 * driven by `nav-model.ts` — never add a second view type (AGENTS.md).
 */
export class LazyCampaignView extends ItemView {
	readonly plugin: LazyCampaignPlugin;

	/** Redraws caused by a note changing wait here while the mouse is down. */
	readonly pointer = new PointerHold();

	private mode: NavMode = "home";
	private railEl!: HTMLElement;
	private headerEl!: HTMLElement;
	private bodyEl!: HTMLElement;
	/** Phone bottom-bar chrome (docs/plan.md M12) — null on desktop. A tablet
	 * has it too, unseen: a folding phone is a tablet when it's open. */
	private phone: PhoneShell | null = null;
	private readonly panels = new Map<NavMode, { el: HTMLElement; panel: Panel }>();
	private readonly railButtons = new Map<NavMode, HTMLElement>();
	private unsubscribe: (() => void) | null = null;
	/** Per-render listener scopes for the header chrome (panel-kit) —
	 * without them every store notification's header rebuild pins the old
	 * header tree on this view's cleanup list until the view closes. */
	private readonly renderScopes = new RenderScopes(this);
	/** Cheap change signature so unrelated notifications (a body edit in some
	 * session note) don't tear the campaign dropdown down mid-interaction. */
	private lastHeaderSig: string | null = null;
	/** Set alongside `panels.get("home")` in `buildPanels()` — the header's
	 * "New campaign…" dropdown option needs to reach past the `Panel`
	 * interface to open the wizard, not just re-render. */
	private homePanel: HomePanel | null = null;

	constructor(leaf: WorkspaceLeaf, plugin: LazyCampaignPlugin) {
		super(leaf);
		this.plugin = plugin;
	}

	getViewType(): string {
		return VIEW_TYPE_LAZY;
	}

	getDisplayText(): string {
		return "Strong Start";
	}

	getIcon(): string {
		return "castle";
	}

	async onOpen(): Promise<void> {
		this.contentEl.empty();
		this.contentEl.addClass("strong-start-view");
		this.register(this.pointer.attach(this.contentEl));
		// Escape in a view like this one means "back to the last note" to
		// Obsidian, which then shows that tab. At the table that can be the
		// session note, with every secret in it.
		this.perWindow((win, scope) => {
			scope.registerDomEvent(win.document, "keydown", (evt) => {
				if (evt.key === "Escape" && this.app.workspace.getActiveViewOfType(LazyCampaignView) === this) evt.preventDefault();
			});
		});

		// Pressing a button leaves the focus there, or on the field that takes its
		// place, so holding Enter down would go on and on. In a text area it may.
		this.registerDomEvent(
			this.contentEl,
			"keydown",
			(evt) => {
				if (!evt.repeat || evt.key !== "Enter" || (evt.target as Element).matches("textarea")) return;
				evt.preventDefault();
				evt.stopPropagation();
			},
			{ capture: true }
		);

		this.railEl = this.contentEl.createDiv({ cls: "strong-start-rail" });
		const main = this.contentEl.createDiv({ cls: "strong-start-main" });
		this.headerEl = main.createDiv({ cls: "strong-start-header" });
		this.bodyEl = main.createDiv({ cls: "strong-start-body", attr: { "data-scroll": "page" } });
		this.contentEl.createDiv({ cls: "strong-start-announcer", attr: { role: "status" } });

		this.buildRail();
		this.buildPanels();

		// Phone shell (docs/plan.md M12): bottom bar as a sibling AFTER the
		// body (last child of main), so the body's per-render empty() can't
		// tear it down.
		if (isMobile(this.app)) {
			const phone = new PhoneShell();
			this.phone = phone;
			phone.mount(main, {
				onTab: (mode) => this.setMode(mode),
				onMore: (evt) =>
					openMoreSheet(
						evt,
						(mode) => this.setMode(mode),
						() => new RollTableSuggestModal(this.app, this.plugin).open()
					),
			});
			// Keep the bar flush above Obsidian's global mobile navbar, and get
			// it out of the way while the soft keyboard is up (the keyboard
			// watcher publishes `is-keyboard-open` + the inset on contentEl).
			const watcher = new KeyboardWatcher();
			this.register(watcher.attach(this.contentEl, () => phone.alignAboveNavbar()));
			this.registerEvent(this.app.workspace.on("layout-change", () => phone.alignAboveNavbar()));
			this.register(() => phone.destroy());
		}

		const rememberedMode = this.isNavMode(this.plugin.ui.lastMode) ? this.plugin.ui.lastMode : "home";
		this.mode = rememberedMode;
		this.markRail();
		this.renderHeader();
		this.renderActivePanel();
		this.phone?.setActive(this.mode);
		this.phone?.alignAboveNavbar();

		// On app startup this view's onOpen runs during workspace layout
		// restore, BEFORE the plugin's onLayoutReady callback has constructed
		// the store — subscribing directly here would silently no-op and leave
		// the view frozen on its zero-campaign render until reopened. Deferring
		// through onLayoutReady covers both paths: it fires immediately when
		// the layout is already ready (manual open), and otherwise runs after
		// the plugin's own callback (registered first, in onload), so the
		// store exists either way.
		this.app.workspace.onLayoutReady(() => {
			if (!this.contentEl.isConnected) return; // view closed before the layout finished restoring
			const store = this.plugin.store;
			if (!store) return;
			this.unsubscribe = store.subscribe((changedPaths) => {
				this.pointer.whenFree(() => {
					this.renderHeader();
					this.renderActivePanel(changedPaths);
				});
			});
			// Catch up on anything the store indexed before we subscribed.
			this.renderHeader();
			this.renderActivePanel();
		});
	}

	async onClose(): Promise<void> {
		this.unsubscribe?.();
		this.unsubscribe = null;
	}

	setMode(mode: NavMode, subtab?: string): void {
		const from = this.panels.get(this.mode)?.el;
		const focusWasInside = from?.contains(from.doc.activeElement) === true;
		if (mode !== this.mode) this.bodyEl.scrollTop = 0;
		this.mode = mode;
		this.plugin.ui.lastMode = mode;
		void this.plugin.persist();
		if (mode === "home" && this.homePanel && isHomeSubtab(subtab)) {
			this.homePanel.setSubtab(subtab, { skipRender: true }); // renderActivePanel below renders it
		}
		this.markRail();
		this.renderActivePanel();
		// The button that led here is hidden now, or drawn again.
		const to = this.panels.get(mode)?.el;
		if (focusWasInside && to && !(to.isShown() && to.contains(to.doc.activeElement))) focusRegion(to);
		this.phone?.setActive(mode);
		this.phone?.alignAboveNavbar();
	}

	/** Obsidian calls this on every view resize/rotation — the navbar overlap
	 * changes with it, so re-measure the phone bar's lift. */
	onResize(): void {
		this.phone?.alignAboveNavbar();
	}

	/** For what belongs to a window and not to an element, like a timer or a
	 * listener on the document: set up now, and again in each window the view
	 * is moved to ("Move to new window"). What `setUp` registers on `scope` is
	 * released first. */
	perWindow(setUp: (win: Window, scope: Component) => void): void {
		let scope = this.addChild(new Component());
		setUp(this.contentEl.win, scope);
		this.register(
			this.contentEl.onWindowMigrated((win) => {
				this.removeChild(scope);
				scope = this.addChild(new Component());
				setUp(win, scope);
			})
		);
	}

	/** An interval in the view's own window. `registerInterval` is no use for
	 * that: it always clears in the main window, where the same number can be
	 * someone else's timer. */
	every(ms: number, run: () => void): void {
		this.perWindow((win, scope) => {
			const id = win.setInterval(run, ms);
			scope.register(() => win.clearInterval(id));
		});
	}

	/** Called by the plugin after `refreshRegistry()` rebuilds the table
	 * registry off a `TableStore` invalidation (M5) — an out-of-band
	 * re-render for the one panel whose data lives outside the campaign
	 * store's own notifications. Passes an empty change set, not `undefined`:
	 * that would mean "fresh mount" and rebuild an editor under the GM's
	 * fingers, where a change set waits until they stop typing. */
	notifyTablesChanged(): void {
		this.pointer.whenFree(() => this.renderActivePanel(new Set()));
	}

	/** Single funnel for every "no campaign yet" empty-state CTA outside
	 * Home itself (Prep/Run/Secrets/Foundation/Session zero all dead-end
	 * without this — M11 empty-state audit): jump to Home and open the
	 * campaign creation wizard in one action, same as the header's
	 * "New campaign…" dropdown option. */
	openCampaignCreation(): void {
		this.setMode("home");
		this.homePanel?.openWizard();
	}

	/** Create the next session and open it in Prep, for every button that says so.
	 * Unless another campaign was opened meanwhile: Prep would show that one. */
	async startSession(campaign: CampaignModel): Promise<void> {
		const created = await this.plugin.createSession(campaign);
		if (created && this.plugin.activeCampaign()?.path === campaign.path) this.setMode("prep");
	}

	private isNavMode(value: string | undefined): value is NavMode {
		return DESTINATIONS.some((d) => d.mode === value);
	}

	private buildPanels(): void {
		for (const dest of DESTINATIONS) {
			const el = this.bodyEl.createDiv({ cls: "strong-start-panel" });
			el.hide();
			const panel: Panel =
				dest.mode === "home"
					? (this.homePanel = new HomePanel(this, el))
					: dest.mode === "prep"
						? new PrepPanel(this, el)
						: dest.mode === "run"
							? new RunPanel(this, el)
							: dest.mode === "tables"
								? new TablesPanel(this, el)
								: dest.mode === "secrets"
										? new SecretsPanel(this, el)
										: new HelpPanel(this, el);
			this.panels.set(dest.mode, { el, panel });
		}
	}

	private buildRail(): void {
		for (const group of RAIL_GROUP_ORDER) {
			const groupEl = this.railEl.createDiv({ cls: "strong-start-rail-group" });
			for (const dest of DESTINATIONS.filter((d) => d.group === group)) {
				this.buildRailButton(groupEl, dest);
			}
		}
		const footerEl = this.railEl.createDiv({ cls: "strong-start-rail-footer" });
		for (const dest of DESTINATIONS.filter((d) => d.group === "footer")) {
			this.buildRailButton(footerEl, dest);
		}
	}

	private buildRailButton(container: HTMLElement, dest: NavDestination): void {
		const button = container.createEl("button", {
			cls: "strong-start-rail-button",
			attr: { "aria-label": dest.label, type: "button" },
		});
		const iconEl = button.createSpan({ cls: "strong-start-rail-icon" });
		setIcon(iconEl, dest.icon);
		button.createSpan({ cls: "strong-start-rail-label", text: dest.label });
		this.registerDomEvent(button, "click", () => this.setMode(dest.mode));
		this.railButtons.set(dest.mode, button);
	}

	private markRail(): void {
		for (const [mode, button] of this.railButtons) markChosen(button, mode === this.mode);
	}

	private renderHeader(): void {
		const plugin = this.plugin;
		const campaigns = plugin.store?.campaigns() ?? [];
		const active = plugin.activeCampaign();

		// Skip the rebuild when nothing the header shows actually changed —
		// a notification for e.g. a session-body edit would otherwise close
		// the campaign dropdown under the user's pointer.
		const sig = `${campaigns.map((c) => `${c.path}|${c.name}|${c.status ?? ""}`).join(";")}@${active?.path ?? ""}`;
		if (sig === this.lastHeaderSig) return;
		this.lastHeaderSig = sig;
		preserveFocus(this.headerEl, () => this.drawHeader(campaigns, active));
	}

	private drawHeader(campaigns: readonly CampaignModel[], active: CampaignModel | null): void {
		const plugin = this.plugin;
		const scope = this.renderScopes.next("header");
		this.headerEl.empty();

		if (campaigns.length === 0) {
			const newBtn = this.headerEl.createEl("button", { text: "New campaign…", attr: { type: "button", "data-key": "campaign" } });
			scope.registerDomEvent(newBtn, "click", () => this.openCampaignCreation());
			return;
		}

		const selectorEl = this.headerEl.createDiv({ cls: "strong-start-header-selector" });
		const dropdown = new DropdownComponent(selectorEl);
		dropdown.selectEl.setAttribute("data-key", "campaign");
		dropdown.selectEl.setAttribute("aria-label", "Campaign");
		for (const campaign of campaigns) {
			dropdown.addOption(campaign.path, campaign.status === "archived" ? `${campaign.name} (archived)` : campaign.name);
		}
		dropdown.addOption("__new__", "New campaign…");
		dropdown.setValue(active?.path ?? "__new__");
		dropdown.onChange((value) => {
			if (value === "__new__") {
				// Not one of them, and the wizard can be cancelled.
				if (active) dropdown.setValue(active.path);
				this.openCampaignCreation();
				return;
			}
			const campaign = campaigns.find((c) => c.path === value);
			if (!campaign) return;
			plugin.ui.lastCampaignId = campaign.id;
			void plugin.persist();
			this.renderHeader();
			this.renderActivePanel();
		});

		const menuButton = this.headerEl.createEl("button", {
			cls: "strong-start-header-menu",
			attr: { "aria-label": "Campaign options", type: "button" },
		});
		setIcon(menuButton, "ellipsis");
		scope.registerDomEvent(menuButton, "click", (evt) => this.showCampaignMenu(evt));
	}

	private showCampaignMenu(evt: MouseEvent): void {
		const active = this.plugin.activeCampaign();
		const menu = new Menu();

		if (active) {
			menu.addItem((item) =>
				item
					.setTitle("Rename campaign")
					.setIcon("pencil")
					.onClick(() => new RenameCampaignModal(this.app, active).open())
			);
			menu.addItem((item) =>
				item
					.setTitle(active.status === "archived" ? "Unarchive campaign" : "Archive campaign")
					.setIcon("archive")
					.onClick(() =>
						void tryFileOp(
							() => setCampaignStatus(this.app, active, active.status === "archived" ? "active" : "archived"),
							"Couldn't update the campaign — check the console for details."
						)
					)
			);
			menu.addItem((item) =>
				item
					.setTitle("Open campaign note")
					.setIcon("file-text")
					.onClick(() => {
						const file = this.app.vault.getFileByPath(active.path);
						if (file instanceof TFile) void this.app.workspace.getLeaf(true).openFile(file);
					})
			);
			menu.addSeparator();
		}

		menu.addItem((item) =>
			item
				.setTitle("New campaign…")
				.setIcon("plus")
				.onClick(() => this.openCampaignCreation())
		);
		showMenu(menu, evt);
	}

	private renderActivePanel(changedPaths?: ReadonlySet<string>): void {
		for (const [mode, entry] of this.panels) {
			if (mode === this.mode) {
				entry.el.show();
				entry.panel.render(changedPaths);
			} else {
				entry.el.hide();
			}
		}
	}
}
