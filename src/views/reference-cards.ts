import type { Component, TFile } from "obsidian";
import { cardText, type ShownCard } from "../cards/cards";
import { stripFrontmatter } from "../lib/body-split";
import { findNote } from "../lib/find-note";
import { focusRegion } from "../lib/focus-preserve";
import { codeBlocksDrawn, renderMarkdown } from "../lib/rendered-text";
import type { BuiltInNote } from "../tables/built-in-packs";
import { renderCollapsibleSection, renderEmptyState, renderOpening, type SectionState } from "./panel-kit";
import type { LazyCampaignView } from "./lazy-view";

const REREAD_MS = 4000;
/** A redraw puts the scroll position back when the text is there. It doesn't
 * wait longer than this for a note that is still in the cloud. */
const SLOW_MS = 1000;

interface UnreadCard {
	file: TFile;
	draw: () => Promise<void>;
}

/** Where a card's text is from: a note in the vault, or one of a built-in pack. */
type CardSource = TFile | BuiltInNote;

/** A note's text, without its frontmatter. */
interface KnownText {
	text: string;
	version: string;
}

/**
 * Draws reference cards: a section for each, with the text of its note. A note
 * is read when its section is first open, beside the board and never ahead of
 * it, and tried again if that fails. After that a redraw shows the text it
 * knows at once, so that nothing moves, and reads the note only if it changed.
 */
export class ReferenceCards {
	private readonly known = new WeakMap<TFile, KnownText>();
	/** The text that is on screen, by its card. `known` can be ahead of it. */
	private readonly shown = new WeakMap<HTMLElement, string>();
	/** No redraw waits for these any more. */
	private readonly wasTried = new WeakSet<TFile>();
	/** By the element that says that the note can't be read. */
	private readonly unread = new Map<HTMLElement, UnreadCard>();
	/** What each note's section goes by. Not by its path: a renamed note keeps
	 * its number, so its section stays open, or closed, and keeps the focus. */
	private readonly keys = new WeakMap<CardSource, string>();
	private lastKey = 0;

	constructor(
		private readonly view: LazyCampaignView,
		/** Which cards are open, by `keys`. */
		private readonly sections: SectionState,
		private readonly openNote: (path: string) => Promise<void>
	) {
		view.every(REREAD_MS, () => this.readAgain());
	}

	/** `scope` ends with the next redraw. Resolves when the text of the open
	 * cards is there. */
	async render(container: HTMLElement, scope: Component, cards: readonly ShownCard[]): Promise<void> {
		this.unread.clear();
		const texts: Promise<void>[] = [];
		for (const { path, label, startsClosed } of cards) {
			const source = findNote(this.view.app, path) ?? this.view.plugin.builtInPacks.noteAt(path);
			if (!source) continue; // just deleted: a redraw is on its way
			let key = this.keys.get(source);
			if (key === undefined) {
				key = `card-${++this.lastKey}`;
				this.keys.set(source, key);
				if (startsClosed && !this.sections.isCollapsed(key)) this.sections.toggle(key);
			}
			const build = (el: HTMLElement): void => {
				el.addClass("strong-start-reference-card");
				el.setAttribute("data-key", key);
				texts.push("body" in source ? this.show(el, scope, source, source.body) : this.draw(el, scope, source));
			};
			renderCollapsibleSection(container, scope, this.sections, key, label, build, { whenOpen: true });
		}
		if (texts.length === 0) return;
		const tooSlow = new Promise((resolve) => container.win.setTimeout(resolve, SLOW_MS));
		await Promise.race([Promise.all(texts), tooSlow]);
	}

	private async draw(el: HTMLElement, scope: Component, file: TFile): Promise<void> {
		const known = this.known.get(file);
		if (known) {
			const shown = this.show(el, scope, file, known.text);
			if (known.version !== versionOf(file)) void this.read(el, scope, file);
			return shown;
		}
		renderOpening(el);
		const isFirst = !this.wasTried.has(file);
		this.wasTried.add(file);
		const read = this.read(el, scope, file);
		if (isFirst) await read;
	}

	private async read(el: HTMLElement, scope: Component, file: TFile): Promise<void> {
		const version = versionOf(file);
		let text: string;
		try {
			text = stripFrontmatter(await this.view.app.vault.cachedRead(file));
		} catch (error) {
			this.known.delete(file);
			if (!el.isConnected) return;
			console.error(`Strong Start: couldn't read ${file.path}`, error);
			this.shown.delete(el);
			if (el.contains(el.doc.activeElement)) focusRegion(el);
			el.empty();
			renderEmptyState(el, "This note can't be read right now.");
			this.unread.set(el, { file, draw: () => this.read(el, scope, file) });
			return;
		}
		this.known.set(file, { text, version });
		// Else it was drawn again meanwhile, or only a property changed.
		if (el.isConnected && this.shown.get(el) !== text) await this.show(el, scope, file, text);
	}

	private async show(el: HTMLElement, scope: Component, source: CardSource, raw: string): Promise<void> {
		this.shown.set(el, raw);
		const file = "body" in source ? null : source;
		const name = "body" in source ? source.name : source.basename;
		const text = cardText(raw, name);
		const before = el.querySelector(":scope > .strong-start-reference-card-text");
		if (!before) el.empty();
		// Obsidian's own class, for the lines of a table and the like.
		const textEl = el.createDiv({ cls: "strong-start-reference-card-text markdown-rendered" });
		if (before) {
			// The button stays, and the focus with it.
			if (before.contains(el.doc.activeElement)) focusRegion(el);
			before.replaceWith(textEl);
		} else if (file) {
			const openBtn = el.createEl("button", {
				cls: "strong-start-reference-card-open",
				text: "Open note",
				attr: { type: "button", "aria-label": `Open the note ${name}` },
			});
			scope.registerDomEvent(openBtn, "click", () => void this.openNote(file.path));
		}
		if (text.length === 0) {
			renderEmptyState(textEl, "Nothing on this note yet.");
			return;
		}
		const rendered = renderMarkdown(this.view.app, text, textEl, file?.path ?? "", scope);
		// Now, and again for embedded notes: other plugins that have a part in
		// this can take long, or fail.
		lockBoxes(textEl);
		try {
			await rendered;
		} catch (error) {
			console.error(`Strong Start: couldn't show all of ${file?.path ?? name}`, error);
		}
		lockBoxes(textEl);
		await codeBlocksDrawn(textEl, scope);
	}

	private readAgain(): void {
		for (const [el, { file, draw }] of this.unread) {
			if (!el.isShown()) continue;
			void this.view.app.vault.cachedRead(file).then(
				() => this.view.pointer.whenFree(() => void (this.unread.delete(el) && draw())),
				() => undefined // the card says so already
			);
		}
	}
}

/** Another one for each change that Obsidian has noticed. */
function versionOf({ stat }: TFile): string {
	return `${stat.mtime} ${stat.size}`;
}

/** A tick wouldn't be saved, and be gone with the next redraw. */
function lockBoxes(textEl: HTMLElement): void {
	for (const box of textEl.querySelectorAll<HTMLInputElement>("input[type=checkbox]")) box.disabled = true;
}
