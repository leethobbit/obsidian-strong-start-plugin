// Obsidian glue — run mode's glance sidebar (run-screen redesign): the
// NPCs/Locations/Monsters/Rewards lists, now master-detail. Tapping a linked
// entity swaps the sidebar to a focus pane — key frontmatter fields plus the
// note body rendered as markdown — instead of yanking the GM out of run mode
// into a new leaf. Opening the raw note is still one explicit tap away in the
// detail header; plain-text entries ("6 × bandit") have no note and stay
// inert, as before.
//
// The detail survives full rebuilds (external edits re-read it fresh — the
// entity editor modal is deliberately not self-write-marked, so a pencil save
// echoes back through the store and re-renders this pane) and resets to the
// lists on session switch. Single-level: links inside the rendered body open
// their note in a new tab.

import { Component, setIcon, TFile, type App } from "obsidian";
import { codeBlocksDrawn, renderMarkdown } from "../../lib/rendered-text";
import { renderCollapsibleSection, renderEmptyState, type SectionState } from "../panel-kit";
import { focusKey, focusRegion, forgetPlace, preserveFocus, scrollersAround, startFilling } from "../../lib/focus-preserve";
import { parseBulletSection } from "../../sessions/bullet-list";
import { rewardsIn } from "../../sessions/rewards";
import { removeSection, sectionContent } from "../../lib/sections";
import { stripFrontmatter } from "../../lib/body-split";
import { displayText, isWikilink, tokenizeWikilinks } from "../../sessions/link-list";
import { asLazy } from "../../lib/frontmatter";
import { resolveLink } from "../../lib/note-link";
import { readToolNote } from "../../lib/tool-notes";
import { readNpcFm } from "../../roster/entity-schema";
import { openEntityEditor, type EntityKind } from "../home/entity-editor-modal";
import type { CampaignModel } from "../../campaigns/types";
import type { SessionModel } from "../../sessions/types";
import type { LazyCampaignView } from "../lazy-view";

/** Looked up only for a list that has something in it. */
type OwnNotes = () => ReadonlyArray<{ name: string; path: string }> | undefined;

const REREAD_MS = 4000;

const EDITABLE_KINDS: ReadonlySet<string> = new Set<EntityKind>(["pc", "npc", "location", "quest"]);

export class GlancePane {
	private mode: { kind: "list" } | { kind: "detail"; path: string; from: string } = { kind: "list" };
	/** How many notes were opened. Each starts at its top, the same one too. */
	private openings = 0;
	/** Bumped per detail render; async body reads bail if superseded. */
	private detailSeq = 0;
	private containerEl: HTMLElement | null = null;
	private session: SessionModel | null = null;
	private campaign: CampaignModel | null = null;
	private sessionBody = "";
	private sectionState: SectionState | null = null;
	private readonly mdBucket: Component[] = [];
	/** Set while a note is opening: ends what `startFilling` began. */
	private filled: (() => void) | null = null;
	/** The note that the pane says can't be read. */
	private unreadable: TFile | null = null;

	constructor(
		private readonly view: LazyCampaignView,
		private readonly openInNewLeaf: (path: string) => Promise<void>
	) {
		view.every(REREAD_MS, () => void this.readAgain());
	}

	/** A session switch drops the detail — it belonged to the previous list. */
	resetForSession(): void {
		this.mode = { kind: "list" };
	}

	dispose(): void {
		this.disposeMd();
		this.containerEl = null;
	}

	/** Full (re)render into the run board's glance column. Mode survives —
	 * an external-change rebuild re-reads whatever detail was open. Resolves
	 * when the detail is drawn. */
	render(
		container: HTMLElement,
		session: SessionModel,
		campaign: CampaignModel,
		sessionBody: string,
		sectionState: SectionState
	): Promise<void> {
		this.containerEl = container;
		this.session = session;
		this.campaign = campaign;
		this.sessionBody = sessionBody;
		this.sectionState = sectionState;
		return this.draw(container);
	}

	private disposeMd(): void {
		for (const component of this.mdBucket) this.view.removeChild(component);
		this.mdBucket.length = 0;
	}

	private rerender(): void {
		const container = this.containerEl;
		if (container) preserveFocus(container, () => this.draw(container));
	}

	/** `onText` is called when a note's text is in, but maybe not yet what other
	 * plugins make of its code blocks. */
	private async draw(container: HTMLElement, onText?: () => void): Promise<void> {
		this.disposeMd();
		this.unreadable = null;
		this.detailSeq++; // a note that is still being read isn't shown any more
		container.empty();
		container.toggleClass("is-detail", this.mode.kind === "detail");
		if (this.mode.kind === "detail") await this.renderDetail(container, this.mode.path, onText);
		else this.renderLists(container);
	}

	private async readAgain(): Promise<void> {
		const file = this.unreadable;
		if (!file || !this.containerEl?.isShown()) return;
		try {
			await this.view.app.vault.cachedRead(file);
		} catch {
			return; // the pane says so already
		}
		this.view.pointer.whenFree(() => {
			if (this.unreadable === file) this.rerender();
		});
	}

	/** `from` is the key of the link, for the way back. */
	private openDetail(path: string, from: string): void {
		const container = this.containerEl;
		if (!container) return;
		const focusWasInside = container.contains(container.doc.activeElement);
		this.mode = { kind: "detail", path, from };
		this.openings++;
		// Not `rerender`: this is another page, so it starts at its top, wherever
		// the link was.
		const mode = this.mode;
		forgetPlace(container);
		this.filled?.();
		const filled = startFilling(container);
		this.filled = filled;
		const scrolledTo = (): string => scrollersAround(container).map((el) => el.scrollTop).join();
		let left = "";
		const toTop = (): void => {
			container.querySelector(".strong-start-run-entity-header")?.scrollIntoView({ block: "start" });
			left = scrolledTo();
		};
		// Below the lists of a narrow pane there is nothing to scroll to until the
		// note's text is there. Not if the GM has scrolled in the meantime. (Where
		// the header is says nothing: a scroll bar that appears moves it too.)
		const goOn = (): void => {
			if (this.mode === mode && scrolledTo() === left) toTop();
		};
		const drawn = this.draw(container, goOn);
		if (focusWasInside) focusRegion(container);
		toTop();
		void drawn.then(goOn).finally(filled);
	}

	private backToLists(): void {
		const container = this.containerEl;
		const from = this.mode.kind === "detail" ? this.mode.from : "";
		const focusWasInside = container?.contains(container.doc.activeElement) === true;
		this.mode = { kind: "list" };
		this.filled?.(); // the note may never have come
		if (container) forgetPlace(container);
		this.rerender();
		if (container && focusWasInside) focusKey(container, from);
	}

	// ---- Lists ------------------------------------------------------------

	private renderLists(container: HTMLElement): void {
		const session = this.session;
		const campaign = this.campaign;
		const state = this.sectionState;
		if (!session || !campaign || !state) return;
		const store = this.view.plugin.store;

		renderCollapsibleSection(container, this.view, state, "npcs", "NPCs", (body) =>
			this.renderLinkList(body, "npcs", session.npcs, session.path, () => store?.npcNotesOf(campaign.path))
		);
		renderCollapsibleSection(container, this.view, state, "locations", "Locations", (body) =>
			this.renderLinkList(body, "locations", session.locations, session.path, () => store?.locationNotesOf(campaign.path))
		);
		renderCollapsibleSection(container, this.view, state, "monsters", store?.packSays(campaign, "monstersName") ?? "Monsters", (body) =>
			this.renderLinkList(body, "monsters", session.monsters, session.path, () => store?.monstersOf(campaign.path))
		);
		renderCollapsibleSection(container, this.view, state, "rewards", "Rewards", (body) =>
			this.renderRewards(body, session.path, () => store?.notesOf(campaign.path))
		);
	}

	private renderLinkList(body: HTMLElement, listKey: string, items: readonly string[], sourcePath: string, ownNotes: OwnNotes): void {
		if (items.length === 0) {
			renderEmptyState(body, "None yet.");
			return;
		}
		const own = ownNotes();

		const list = body.createEl("ul", { cls: "strong-start-run-glance-list" });
		for (const raw of items) {
			const item = list.createEl("li", { cls: "strong-start-run-glance-item" });

			if (isWikilink(raw)) {
				const name = displayText(raw);
				const dest = resolveLink(this.view.app, raw, sourcePath, own);
				if (dest) {
					this.renderGlanceLink(item, name, dest.path, listKey);
					const role = roleForFile(this.view.app, dest);
					if (role) item.createSpan({ cls: "strong-start-run-glance-role", text: ` — ${role}` });
				} else {
					item.createSpan({ text: name });
				}
			} else {
				this.renderProse(item, raw, `${listKey}-${raw}`, sourcePath, own); // "3 [[Ghouls]]"
			}
		}
	}

	/** Rewards rows are prose, but inline `[[links]]` in them ("Nightculler —
	 * stashed in [[The Lost Throne]]") deserve the same focus-pane tap. */
	private renderRewards(body: HTMLElement, sourcePath: string, ownNotes: OwnNotes): void {
		const rows = rewardsIn(sectionContent(this.sessionBody, "Rewards"));
		if (rows.length === 0) {
			renderEmptyState(body, "None yet.");
			return;
		}
		const own = rows.some((row) => `${row.text}${row.detail ?? ""}`.includes("[[")) ? ownNotes() : [];
		const list = body.createEl("ul", { cls: "strong-start-run-glance-list" });
		for (const row of rows) {
			const item = list.createEl("li", { cls: `strong-start-run-glance-item${row.done ? " is-done" : ""}` });
			this.renderProse(item, row.text, "rewards", sourcePath, own);
			if (row.done) item.createSpan({ cls: "strong-start-run-glance-role", text: " Handed out" });
			for (const line of (row.detail ?? "").split("\n")) {
				const text = line.replace(/^(\s*)[-*]\s+\[[xX]\]\s+/, "$1✓ ").replace(/^(\s*)[-*]\s+(?:\[ \]\s+)?/, "$1• ");
				if (text.trim().length > 0) this.renderProse(item.createDiv({ cls: "strong-start-run-glance-detail" }), text, "rewards", sourcePath, own);
			}
		}
	}

	private renderProse(container: HTMLElement, text: string, listKey: string, sourcePath: string, own: ReturnType<OwnNotes>): void {
		for (const token of tokenizeWikilinks(text)) {
			const dest = token.kind === "link" && token.target ? resolveLink(this.view.app, token.target, sourcePath, own) : null;
			if (dest) this.renderGlanceLink(container, token.display, dest.path, listKey);
			else container.createSpan({ text: token.display });
		}
	}

	private renderGlanceLink(item: HTMLElement, name: string, path: string, listKey: string): void {
		const key = `glance-${listKey}-${path}`;
		const link = item.createEl("a", {
			cls: "strong-start-run-glance-link",
			text: name,
			attr: { href: "#", "data-key": key },
		});
		this.view.registerDomEvent(link, "click", (evt) => {
			evt.preventDefault();
			this.openDetail(path, key);
		});
	}

	// ---- Detail (the focus pane) -------------------------------------------

	private async renderDetail(container: HTMLElement, path: string, onText?: () => void): Promise<void> {
		const seq = ++this.detailSeq;
		const app = this.view.app;
		const file = app.vault.getFileByPath(path);
		if (!(file instanceof TFile)) {
			// Renamed through the editor or deleted — the honest fallback.
			this.backToLists();
			return;
		}

		const frontmatter = app.metadataCache.getFileCache(file)?.frontmatter;
		const title = readToolNote(file.basename, frontmatter)?.name ?? file.basename;
		const lazy = asLazy(frontmatter);
		const type = typeof lazy?.type === "string" ? lazy.type : null;

		const header = container.createDiv({ cls: "strong-start-run-entity-header" });
		const backBtn = header.createEl("button", {
			cls: "strong-start-run-icon-button",
			attr: { "aria-label": "Back to session lists", type: "button" },
		});
		setIcon(backBtn, "arrow-left");
		this.view.registerDomEvent(backBtn, "click", () => this.backToLists());

		header.createDiv({ cls: "strong-start-run-entity-title", text: title });

		const campaign = this.campaign;
		if (campaign && type && EDITABLE_KINDS.has(type)) {
			const editBtn = header.createEl("button", {
				cls: "strong-start-run-icon-button",
				attr: { "aria-label": `Edit ${file.basename}`, type: "button" },
			});
			setIcon(editBtn, "pencil");
			this.view.registerDomEvent(editBtn, "click", () =>
				void openEntityEditor(this.view.plugin, { kind: type as EntityKind, campaign, existingPath: path })
			);
		}

		const openBtn = header.createEl("button", {
			cls: "strong-start-run-icon-button",
			attr: { "aria-label": "Open note", type: "button" },
		});
		setIcon(openBtn, "file-text");
		this.view.registerDomEvent(openBtn, "click", () => void this.openInNewLeaf(path));

		// Key fields, label muted / value not (run-mode typography rule).
		const fields: Array<{ label: string; value: string }> = [];
		if (type === "npc" && lazy) {
			const npc = readNpcFm(lazy);
			if (npc?.role) fields.push({ label: "Role", value: npc.role });
			if (npc?.location) fields.push({ label: "Location", value: displayText(npc.location) });
			if (npc?.status === "dead") fields.push({ label: "Status", value: "dead" });
		}

		const raw = await app.vault.cachedRead(file).catch((error: unknown) => {
			console.error(`Strong Start: couldn't read ${path}`, error);
			return null;
		});
		if (seq !== this.detailSeq || this.containerEl !== container) return; // superseded mid-await
		if (raw === null) {
			this.unreadable = file;
			renderEmptyState(container, "This note can't be read right now.");
			return;
		}
		let noteBody = stripFrontmatter(raw);

		if (type === "location") {
			const aspects = parseBulletSection(sectionContent(noteBody, "Aspects")).rows;
			for (const aspect of aspects) fields.push({ label: "Aspect", value: aspect });
			if (aspects.length > 0) noteBody = removeSection(noteBody, "Aspects");
		}

		if (fields.length > 0) {
			const grid = container.createDiv({ cls: "strong-start-run-entity-fields" });
			for (const field of fields) {
				grid.createDiv({ cls: "strong-start-run-entity-field-label", text: field.label });
				grid.createDiv({ cls: "strong-start-run-entity-field-value", text: field.value });
			}
		}

		const trimmed = noteBody.trim();
		if (trimmed.length === 0 && fields.length === 0) {
			renderEmptyState(container, "Nothing on this note yet.");
			return;
		}
		if (trimmed.length > 0) {
			const bodyEl = container.createDiv({ cls: "strong-start-run-entity-body", attr: { "data-scroll": `run-note-${this.openings}` } });
			const component = this.view.addChild(new Component());
			this.mdBucket.push(component);
			await renderMarkdown(app, trimmed, bodyEl, path, component);
			onText?.();
			await codeBlocksDrawn(bodyEl, component);
		}
	}
}

function roleForFile(app: App, file: TFile): string | undefined {
	const cache = app.metadataCache.getFileCache(file);
	const lazy = asLazy(cache?.frontmatter);
	if (!lazy || lazy.type !== "npc") return undefined;
	return readNpcFm(lazy)?.role;
}
