import { Notice, setIcon } from "obsidian";
import { openSecrets, type DerivedSecret } from "../../sessions/carryover";
import { preserveFocus } from "../../lib/focus-preserve";
import { tryFileOp } from "../../lib/notify";
import { sectionContent } from "../../lib/sections";
import { readCampaignBody } from "../../campaigns/campaign-files";
import { updateNoteSection } from "../../lib/note-sections";
import { parseFronts, togglePortentByText, type FrontRef } from "../../campaigns/fronts";
import { renderEmptyState, renderEmptyStateAction } from "../panel-kit";
import { renderFrontsHint } from "./fronts-hint";
import { featureEnabled } from "../../features";
import { SESSION_ZERO_CHECKLIST } from "../../content/session-zero";
import type { CampaignModel } from "../../campaigns/types";
import type { SessionModel } from "../../sessions/types";
import type { LazyCampaignView } from "../lazy-view";

const TOP_SECRETS_LIMIT = 3;
/** Staleness threshold: a secret carried this many sessions or more earns the
 * dashboard's "retire it or plant it somewhere obvious" nudge. */
const STALE_THRESHOLD = 3;

const RECENT_SESSIONS_LIMIT = 5;
const FRONTS_HEADING = "Fronts";
const REREAD_MS = 4000;

/**
 * The Home / Dashboard sub-tab (mounted by `home-panel.ts` into a container it
 * owns and reuses across re-renders). Zero-campaign empty state, a
 * next-session card, a secrets-in-play card, a fronts card (the dashboard's
 * only editable element — tapping a grim-portent pip toggles it), and a
 * recent-sessions list.
 */
export class DashboardPanel {
	/** Cached campaign-note body backing the fronts card, re-read on every
	 * render (`cachedRead` is memory-cheap) so Foundation edits and hand edits
	 * show up — `render()` itself stays synchronous (matching every other card
	 * here), the async read triggers one more `render()` only when the body
	 * actually differs from the cache, so it converges instead of looping. */
	private frontsBody = "";
	private frontsBodyPath: string | null = null;
	/** The read on its way. One that hangs doesn't hold up another campaign's. */
	private reading: { path: string } | null = null;
	/** The campaign note that can't be read right now. Tried again while the
	 * dashboard is on screen. */
	private unreadablePath: string | null = null;
	/** The campaign on screen. */
	private campaignPath: string | null = null;
	private redraw: () => void = () => undefined;
	private containerEl: HTMLElement | null = null;
	private frontsWriteQueue: Promise<void> = Promise.resolve();

	constructor(private readonly view: LazyCampaignView) {
		view.every(REREAD_MS, () => {
			if (this.unreadablePath !== null && this.containerEl?.isShown()) void this.readFronts();
		});
	}

	render(container: HTMLElement, onOpenWizard: () => void): void {
		this.containerEl = container;
		this.redraw = () => preserveFocus(container, () => this.render(container, onOpenWizard));
		container.empty();
		const plugin = this.view.plugin;
		const campaign = plugin.activeCampaign();
		this.campaignPath = campaign?.path ?? null;

		if (!campaign) {
			renderEmptyStateAction(container, this.view, {
				title: "No campaign yet",
				body: "The lazy way: a pitch, six truths, a front or two — fifteen minutes and you're ready for session zero. Or skip straight to the table with Whitesparrow, a ready-to-run village adventure.",
				ctaText: "Create your campaign",
				onCta: () => onOpenWizard(),
				secondaryText: "Start with Whitesparrow",
				onSecondary: () => void plugin.createStarterCampaignAndOpen(),
			});
			return;
		}

		const store = plugin.store;
		const sessions = store ? store.sessionsOf(campaign.path) : [];
		const latest: SessionModel | undefined = sessions[0];

		const shell = container.createDiv({ cls: "strong-start-dashboard-shell" });
		this.renderNextSessionCard(shell, campaign, latest);
		this.renderSessionZeroNudge(shell, campaign);
		this.renderSecretsCard(shell, sessions);
		this.renderFrontsCard(shell, campaign);
		this.renderRecentSessions(shell, sessions);
	}

	private renderSecretsCard(container: HTMLElement, sessions: SessionModel[]): void {
		const inPlay = openSecrets(sessions).filter((d) => d.state === "in-play");

		const card = container.createDiv({ cls: "strong-start-card" });
		const heading = card.createEl("h3", { cls: "strong-start-secrets-card-heading", text: "Secrets in play" });

		const staleCount = inPlay.filter((d) => d.sessionsCarried >= STALE_THRESHOLD).length;
		if (staleCount > 0) {
			const stale = inPlay.reduce((worst, d) => (d.sessionsCarried > worst.sessionsCarried ? d : worst));
			const staleIcon = heading.createSpan({
				cls: "strong-start-secrets-card-stale",
				attr: { title: `Carried ${stale.sessionsCarried} sessions — retire it or plant it somewhere obvious.` },
			});
			setIcon(staleIcon, "hourglass");
		}

		if (inPlay.length === 0) {
			renderEmptyState(card, "No secrets in play.");
		} else {
			card.createEl("p", { text: `${inPlay.length} in play` });
			const list = card.createEl("ul", { cls: "strong-start-secrets-card-list" });
			for (const secret of topSecrets(inPlay)) {
				list.createEl("li", { cls: "strong-start-secrets-card-item", text: secret.text });
			}
		}

		const link = card.createEl("a", { cls: "strong-start-secrets-card-link", text: "All secrets →", attr: { href: "#" } });
		this.view.registerDomEvent(link, "click", (evt) => {
			evt.preventDefault();
			this.view.setMode("secrets");
		});
	}

	/** Draws the dashboard again only if what the fronts card shows is out of
	 * date: each redraw can take a button from under a finger. */
	private async readFronts(): Promise<void> {
		const path = this.campaignPath;
		if (path === null || this.reading?.path === path) return;
		const reading = { path };
		this.reading = reading;
		const body = await readCampaignBody(this.view.app, path).catch((error: unknown) => {
			if (this.unreadablePath !== path) console.error(`Strong Start: couldn't read ${path}`, error);
			return null;
		});
		if (this.reading !== reading) return; // another campaign was picked, and read
		this.reading = null;
		if (this.campaignPath !== path) return;
		const hasText = this.frontsBodyPath === path;
		const isNews = body === null ? !hasText && this.unreadablePath !== path : !hasText || this.frontsBody !== body;
		this.unreadablePath = body === null ? path : null;
		if (body !== null) {
			this.frontsBody = body;
			this.frontsBodyPath = path;
		}
		if (isNews) this.view.pointer.whenFree(() => this.redraw());
	}

	private renderFrontsCard(container: HTMLElement, campaign: CampaignModel): void {
		const card = container.createDiv({ cls: "strong-start-card" });
		card.createEl("h3", { text: "Fronts" });

		void this.readFronts();
		if (this.frontsBodyPath !== campaign.path) {
			const isUnreadable = this.unreadablePath === campaign.path;
			renderEmptyState(card, isUnreadable ? "The campaign's note can't be read right now." : "Loading…");
			return;
		}

		const fronts = parseFronts(sectionContent(this.frontsBody, FRONTS_HEADING));
		if (fronts.length === 0) {
			renderEmptyState(card, "Nothing to fight yet. Optimistic.");
			renderFrontsHint(card);
			const link = card.createEl("a", { text: "Add a front on the foundation tab →", attr: { href: "#" } });
			this.view.registerDomEvent(link, "click", (evt) => {
				evt.preventDefault();
				this.view.setMode("home", "foundation");
			});
			return;
		}

		const list = card.createDiv({ cls: "strong-start-fronts-card-list" });
		fronts.forEach((front, index) => {
			const row = list.createDiv({ cls: "strong-start-fronts-card-row" });
			row.createSpan({ cls: "strong-start-fronts-card-name", text: front.name });

			const portents = front.portents.filter(({ text }) => text.length > 0);
			if (portents.length === 0) {
				row.createSpan({ cls: "strong-start-hint", text: "No grim portents yet" });
				return;
			}

			const pips = row.createDiv({ cls: "strong-start-fronts-card-pips" });
			portents.forEach((portent) => {
				const pip = pips.createEl("button", {
					cls: `strong-start-fronts-pip${portent.done ? " is-done" : ""}`,
					attr: { type: "button", "aria-label": portent.text, "aria-pressed": String(portent.done) },
				});
				this.view.registerDomEvent(pip, "click", () => this.toggleFront(campaign, { index, name: front.name }, portent.text));
			});
		});
	}

	/** Tap a grim-portent pip: docs/plan.md calls this the dashboard's only
	 * editable element. The mutation runs inside `vault.process` against the
	 * note's CURRENT `## Fronts` section (never this panel's render-time
	 * cache — a stale cache written back wholesale silently deleted fronts
	 * added on Foundation since the last dashboard render), and the tapped
	 * portent is re-located by front name + portent text for the same reason:
	 * positional indices from a stale render can land on the wrong pip.
	 * Serialized through `frontsWriteQueue`: two quick taps otherwise
	 * interleave their read-modify-write cycles. */
	private toggleFront(campaign: CampaignModel, front: FrontRef, portentText: string): void {
		const task = async (): Promise<void> => {
			const fresh = await tryFileOp(
				() =>
					updateNoteSection(this.view.app, campaign.path, FRONTS_HEADING, (raw) =>
						togglePortentByText(raw, front, portentText)
					),
				"Couldn't save that change — check the console for details."
			);
			if (fresh === null) return;
			if (this.frontsBodyPath === campaign.path) {
				this.frontsBody = fresh;
			}
			this.redraw();
		};
		this.frontsWriteQueue = this.frontsWriteQueue.then(task, task);
	}

	private renderNextSessionCard(container: HTMLElement, campaign: CampaignModel, latest: SessionModel | undefined): void {
		const card = container.createDiv({ cls: "strong-start-card" });
		card.createEl("h3", { text: campaign.name });

		const actions = card.createDiv({ cls: "strong-start-card-action" });

		if (!latest) {
			card.createEl("p", { text: "No sessions yet." });
			const button = actions.createEl("button", { cls: "mod-cta", text: "Start session 1" });
			this.view.registerDomEvent(button, "click", () => void this.view.startSession(campaign));
			return;
		}

		if (latest.status === "prep") {
			this.renderProgressDots(card, campaign, latest);
			const continueBtn = actions.createEl("button", { cls: "mod-cta", text: "Continue prep" });
			this.view.registerDomEvent(continueBtn, "click", () => {
				// Pin the shared selection to the session this card describes —
				// Prep otherwise keeps whatever its dropdown last had open,
				// which may be an older session the GM was revisiting.
				this.view.plugin.ui.lastSessionPath = latest.path;
				void this.view.plugin.persist();
				this.view.setMode("prep");
			});
		} else {
			card.createEl("p", { text: `Session ${latest.session} — Played` });
			const nextBtn = actions.createEl("button", { cls: "mod-cta", text: `Prep session ${latest.session + 1}` });
			this.view.registerDomEvent(nextBtn, "click", () => void this.view.startSession(campaign));
		}

		const openBtn = actions.createEl("button", { text: "Open note" });
		this.view.registerDomEvent(openBtn, "click", () => void this.openSessionNote(latest.path));
	}

	/** A quiet secondary line under the next-session card, linking to the
	 * Home / Session zero sub-tab — only while a session-zero note exists and
	 * is incomplete (docs/plan.md M9). Skipped entirely once it's done or
	 * absent, and when the `session-zero` feature is switched off. */
	private renderSessionZeroNudge(container: HTMLElement, campaign: CampaignModel): void {
		if (!featureEnabled(this.view.plugin.settings, "session-zero")) return;

		const zero = this.view.plugin.store?.sessionZeroOf(campaign.path) ?? null;
		if (!zero) return;

		const total = SESSION_ZERO_CHECKLIST.length;
		const done = zero.done.filter((id) => SESSION_ZERO_CHECKLIST.some((item) => item.id === id)).length;
		if (done >= total) return;

		const line = container.createDiv({ cls: "strong-start-session-zero-nudge" });
		const link = line.createEl("a", {
			cls: "strong-start-session-zero-link",
			text: `Session zero: ${done} of ${total} →`,
			attr: { href: "#" },
		});
		this.view.registerDomEvent(link, "click", (evt) => {
			evt.preventDefault();
			this.view.setMode("home", "session-zero");
		});
	}

	private renderProgressDots(card: HTMLElement, campaign: CampaignModel, session: SessionModel): void {
		const dots = card.createDiv({ cls: "strong-start-progress-dots" });
		for (const step of this.view.plugin.stepsOf(campaign)) {
			const done = session.stepsDone.includes(step.id);
			dots.createSpan({
				cls: `strong-start-progress-dot${done ? " is-done" : ""}`,
				attr: { "aria-label": step.shortLabel },
			});
		}
	}

	private renderRecentSessions(container: HTMLElement, sessions: SessionModel[]): void {
		const card = container.createDiv({ cls: "strong-start-card" });
		card.createEl("h3", { text: "Recent sessions" });

		if (sessions.length === 0) {
			renderEmptyState(card, "No sessions yet.");
			return;
		}

		const list = card.createEl("ul", { cls: "strong-start-session-list" });
		for (const session of sessions.slice(0, RECENT_SESSIONS_LIMIT)) {
			const item = list.createEl("li");
			const label = session.status === "played" ? "Played" : "In prep";
			const link = item.createEl("a", {
				cls: "strong-start-session-link",
				text: `Session ${session.session} — ${label}`,
				attr: { href: "#" },
			});
			this.view.registerDomEvent(link, "click", (evt) => {
				evt.preventDefault();
				void this.openSessionNote(session.path);
			});
		}
	}

	private async openSessionNote(path: string): Promise<void> {
		const file = this.view.app.vault.getFileByPath(path);
		if (!file) {
			new Notice("That session note couldn't be found — it may have been moved or deleted.");
			return;
		}
		const leaf = this.view.app.workspace.getLeaf(true);
		await leaf.openFile(file);
	}
}

/** Top N in-play secrets for the dashboard card, most-carried (stalest)
 * first, so the ones most worth a GM's attention surface without a click
 * through to the full ledger. */
function topSecrets(inPlay: readonly DerivedSecret[]): DerivedSecret[] {
	return [...inPlay].sort((a, b) => b.sessionsCarried - a.sessionsCarried || a.originSession - b.originSession).slice(0, TOP_SECRETS_LIMIT);
}
