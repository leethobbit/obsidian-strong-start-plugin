import type { PointerHold } from "./pointer-hold";
import { setFieldText } from "./wrapping-field";

// Focus-preserving rebuild helpers for the prep board (AGENTS.md risk #2, M2
// acceptance criterion: the caret must survive an external `processFrontMatter`
// write to the open session note while the user is typing in a step editor).
// DOM-only — no `obsidian` import needed — but it lives beside `self-write.ts`
// as the other half of the pattern and is wired up by `views/prep/prep-panel.ts`.

const DATA_KEY_ATTR = "data-key";
/** On a field that is only saved when the GM presses Enter ("Add a secret…").
 * The value names what it adds to, so half-typed text comes back after a
 * redraw, but not in another session's field. */
const DRAFT_ATTR = "data-draft";
/** On something that scrolls. The value names what it shows, so a redraw keeps
 * the position, but another session starts at the top. */
const SCROLL_ATTR = "data-scroll";
/** On a list that grows at the end: while its end is in view, it stays there. */
const SCROLL_END_ATTR = "data-scroll-end";
/** On what scrolls while the rest of a redraw is on its way. */
const FILLING_CLS = "strong-start-is-filling";

/** Something to type in. A checkbox has nothing half-done to lose. */
function isEditableElement(el: Element | null): el is HTMLInputElement | HTMLTextAreaElement {
	return el !== null && ((el.instanceOf(HTMLInputElement) && el.type !== "checkbox") || el.instanceOf(HTMLTextAreaElement));
}

/** True if a field inside `el` that can be typed in currently has focus.
 * Uses the element's own document so popout windows work. */
export function isEditingWithin(el: HTMLElement): boolean {
	const active = el.ownerDocument.activeElement;
	if (!active || !el.contains(active)) return false;
	return isEditableElement(active);
}

interface CapturedFocus {
	/** The control's own `data-key`. */
	key: string | null;
	/** The keys of what it is in, closest first. */
	around: string[];
	/** Without a key of its own: which one it is of the controls with its name
	 * in the closest of those. */
	name: string;
	index: number;
	count: number;
	/** The caret, in a text field. */
	selection: readonly [number, number] | null;
	editable: boolean;
	/** Not a control but a place, see `focusRegion`. */
	region: boolean;
	/** The focus ring shows: the GM is using the keyboard. */
	ring: boolean;
}

function byKey(container: HTMLElement, key: string): HTMLElement | null {
	return container.querySelector<HTMLElement>(`[${DATA_KEY_ATTR}="${CSS.escape(key)}"]`);
}

function nameOf(el: Element): string {
	return `${el.tagName} ${el.getAttribute("aria-label") ?? el.textContent ?? ""}`;
}

function controlsNamed(scope: HTMLElement, name: string): HTMLElement[] {
	return [...scope.querySelectorAll<HTMLElement>("button, a, select")].filter((el) => nameOf(el) === name);
}

function captureFocus(container: HTMLElement): CapturedFocus | null {
	const active = container.ownerDocument.activeElement as HTMLElement | null;
	if (!active || active === container || !container.contains(active)) return null;

	const around: string[] = [];
	let closest: HTMLElement | null = null;
	for (let el = active.parentElement; el && el !== container; el = el.parentElement) {
		const key = el.getAttribute(DATA_KEY_ATTR);
		if (!key) continue;
		around.push(key);
		closest ??= el;
	}

	const editable = isEditableElement(active);
	const { selectionStart: start, selectionEnd: end } = editable ? active : { selectionStart: null, selectionEnd: null };
	const name = nameOf(active);
	const named = controlsNamed(closest ?? container, name);
	return {
		key: active.getAttribute(DATA_KEY_ATTR),
		around,
		name,
		index: named.indexOf(active),
		count: named.length,
		selection: start !== null && end !== null ? [start, end] : null,
		editable,
		region: active.getAttribute("tabindex") === "-1",
		ring: active.matches(":focus-visible"),
	};
}

/** The same control in the new DOM. One without a key is only taken for the
 * same if there are as many of its name as before: otherwise a row was added
 * or removed, and the one in its place could be the next row's "Remove". */
function findAgain(container: HTMLElement, captured: CapturedFocus): HTMLElement | null {
	if (captured.key !== null) return byKey(container, captured.key);
	if (captured.editable) return null;
	const scope = captured.around.length > 0 ? byKey(container, captured.around[0]) : container;
	const named = scope ? controlsNamed(scope, captured.name) : [];
	return named.length === captured.count ? (named[captured.index] ?? null) : null;
}

function restoreFocus(container: HTMLElement, captured: CapturedFocus): void {
	const doc = container.ownerDocument;
	// The redraw left the control alone, or has put the focus somewhere itself.
	if (container.contains(doc.activeElement)) return;

	// Don't scroll to a button clicked a while ago.
	const options = { preventScroll: !captured.editable && !captured.ring };
	const target = findAgain(container, captured);
	if (target && captured.region) focusRegion(target);
	else target?.focus(options);
	if (captured.selection && isEditableElement(target)) target.setSelectionRange(...captured.selection);
	if (captured.editable || (target !== null && doc.activeElement === target)) return;

	// It is gone, or can't be used now.
	const row = captured.around.map((key) => byKey(container, key)).find((el) => el !== null);
	focusRegion(row ?? container);
}

/** Put the focus on something that isn't a control, for when the control that
 * had it is gone: Tab goes on from there, not from the top of the window. */
export function focusRegion(el: HTMLElement): void {
	if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
	el.focus({ preventScroll: true });
}

/** Move the focus to the control with this `data-key`. False if it isn't there. */
export function focusKey(container: HTMLElement, key: string): boolean {
	const el = byKey(container, key);
	el?.focus();
	return Boolean(el);
}

/** Everything in `container` that scrolls, and what it scrolls in itself. */
function scrollers(container: HTMLElement): Map<string, Element> {
	const found = [...container.querySelectorAll(`[${SCROLL_ATTR}]`)];
	const outer = container.closest(`[${SCROLL_ATTR}]`);
	if (outer) found.push(outer);
	return new Map(found.map((el) => [el.getAttribute(SCROLL_ATTR) ?? "", el]));
}

function scrollTops(container: HTMLElement): Map<string, number> {
	const kept = [...scrollers(container)].filter(([, el]) => !el.hasAttribute(SCROLL_END_ATTR) || !isAtEnd(el));
	return new Map(kept.map(([name, el]) => [name, el.scrollTop]));
}

function isAtEnd(el: Element): boolean {
	return el.scrollTop + el.clientHeight >= el.scrollHeight - 1;
}

function restoreScroll(container: HTMLElement, tops: ReadonlyMap<string, number>): void {
	for (const [name, el] of scrollers(container)) {
		const top = tops.get(name);
		if (top !== undefined && el.scrollTop !== top) el.scrollTop = top;
	}
}

/** A redraw of which a part is still to come. */
interface Unfinished {
	/** Where its parts go, by `data-scroll`, but for those moved since. */
	places: Map<string, number>;
	/** Put each at its place, as far as it is long enough by now. */
	hold: () => void;
	stop: () => void;
}

const unfinished = new WeakMap<HTMLElement, Unfinished>();

/** Where the parts are, or where the last redraw is still taking them. */
function placesToKeep(container: HTMLElement): Map<string, number> {
	const tops = scrollTops(container);
	const before = unfinished.get(container);
	before?.hold(); // it notices what has been moved
	for (const [name, top] of before?.places ?? []) tops.set(name, top);
	return tops;
}

/** Whether somebody has scrolled it: the GM, or a log that shows its newest
 * line. What has become too short is at its end by itself. */
function wasMoved(el: Element, from: number): boolean {
	const end = el.scrollHeight - el.clientHeight;
	return el.scrollTop > from || el.scrollTop < Math.min(from, end - 1);
}

/** Everything that `el` scrolls in: the board, and on a phone held sideways
 * the page around it. */
export function scrollersAround(el: Element): Element[] {
	const around: Element[] = [];
	for (let at = el.closest(`[${SCROLL_ATTR}]`); at; at = at.parentElement?.closest(`[${SCROLL_ATTR}]`) ?? null) around.push(at);
	return around;
}

/** The GM has asked for something else in what `el` scrolls in: a redraw that
 * isn't complete yet must not take it back to where it was. */
export function forgetPlace(el: HTMLElement): void {
	const names = scrollersAround(el).map((outer) => outer.getAttribute(SCROLL_ATTR) ?? "");
	for (let at: HTMLElement | null = el; at; at = at.parentElement) {
		for (const name of names) unfinished.get(at)?.places.delete(name);
	}
}

/** Without this, the browser moves a part on when text comes in above it, as if
 * the text hadn't been there before the redraw. */
const fillingFor = new WeakMap<Element, Set<object>>();

function fill(el: Element, by: object): void {
	fillingFor.set(el, (fillingFor.get(el) ?? new Set<object>()).add(by));
	el.addClass(FILLING_CLS);
}

function release(el: Element, by: object): void {
	const waiting = fillingFor.get(el);
	waiting?.delete(by);
	if (!waiting?.size) el.removeClass(FILLING_CLS);
}

/** For a page that opens in `el`, instead of being drawn again. Once its text
 * is there, the browser would go back to where the page before it was scrolled.
 * Call this first, and what it returns when the page is complete. */
export function startFilling(el: HTMLElement): () => void {
	const page = {};
	const around = scrollersAround(el);
	for (const outer of around) fill(outer, page);
	return () => around.forEach((outer) => release(outer, page));
}

/** Keep the parts at their places while more is coming, except what the GM
 * scrolls in the meantime. */
function holdWhileFilling(container: HTMLElement, scrolled: ReadonlyMap<string, number>): Unfinished {
	const settled = new AbortController();
	/** Where each part was left. */
	const left = new Map<Element, number>();
	const places = new Map(scrolled);
	const start = (el: Element, top: number): void => {
		left.set(el, top);
		fill(el, redraw);
		el.addEventListener("scroll", hold, { signal: settled.signal });
	};
	const hold = (): void => {
		for (const [name, el] of scrollers(container)) {
			if (!left.has(el)) start(el, 0);
			const from = left.get(el) ?? 0;
			const top = places.get(name);
			if (wasMoved(el, from)) {
				places.delete(name);
				release(el, redraw);
			} else if (Math.abs(el.scrollTop - (top ?? from)) <= 1) {
				continue; // the steps of a slow scroll have to add up
			} else if (top !== undefined) {
				el.scrollTop = top;
			}
			left.set(el, el.scrollTop);
		}
	};
	const observer = new MutationObserver(hold);
	const stop = (): void => {
		observer.disconnect();
		settled.abort();
		for (const el of left.keys()) release(el, redraw);
		if (unfinished.get(container) === redraw) unfinished.delete(container);
	};
	const redraw: Unfinished = { places, hold, stop };

	for (const el of scrollers(container).values()) start(el, el.scrollTop);
	observer.observe(container, { childList: true, subtree: true });
	unfinished.get(container)?.stop();
	unfinished.set(container, redraw);
	return redraw;
}

function draftFields(container: HTMLElement): NodeListOf<HTMLInputElement | HTMLTextAreaElement> {
	return container.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(`[${DRAFT_ATTR}]`);
}

function captureDrafts(container: HTMLElement): Map<string, string> {
	const drafts = new Map<string, string>();
	for (const field of draftFields(container)) {
		if (field.value.length > 0) drafts.set(draftKey(field), field.value);
	}
	return drafts;
}

function restoreDrafts(container: HTMLElement, drafts: ReadonlyMap<string, string>): void {
	if (drafts.size === 0) return;
	for (const field of draftFields(container)) setFieldText(field, drafts.get(draftKey(field)) ?? field.value);
}

function draftKey(field: HTMLElement): string {
	return `${field.getAttribute(DATA_KEY_ATTR)}\n${field.getAttribute(DRAFT_ATTR)}`;
}

/** Half-typed text whose add field isn't on screen: another step, session or
 * campaign was opened. It is there again when the field is. */
export class Drafts {
	private readonly kept = new Map<string, string>();

	/** Call before the fields in `container` go. */
	keep(container: HTMLElement): void {
		for (const [key, text] of captureDrafts(container)) this.kept.set(key, text);
	}

	/** Call when the fields in `container` have been drawn. */
	putBack(container: HTMLElement): void {
		for (const field of draftFields(container)) {
			const text = this.kept.get(draftKey(field));
			if (text === undefined) continue;
			this.kept.delete(draftKey(field));
			if (field.value.length === 0) setFieldText(field, text);
		}
	}

	/** `handBack` for a field that isn't on screen. `field` is its `data-key`,
	 * `path` what it adds to. */
	handBack(field: string, path: string, text: string): void {
		const key = `${field}\n${path}`;
		this.kept.set(key, [text, this.kept.get(key) ?? ""].filter((part) => part.length > 0).join(" "));
	}

	/** The note they are for has another name now, or none (`to` is null): the
	 * next note at that path must not get them. */
	noteMoved(container: HTMLElement | null, from: string, to: string | null): void {
		for (const [key, text] of [...this.kept]) {
			const [field, path] = key.split("\n");
			if (path !== from) continue;
			this.kept.delete(key);
			if (to !== null) this.kept.set(`${field}\n${to}`, text);
		}
		if (!container) return;
		for (const field of draftFields(container)) {
			if (field.getAttribute(DRAFT_ATTR) !== from) continue;
			if (to === null) field.removeAttribute(DRAFT_ATTR);
			else field.setAttribute(DRAFT_ATTR, to);
		}
	}
}

/** Put text that couldn't be saved back in its field, ahead of whatever has
 * been typed there since. */
export function handBack(field: HTMLInputElement, text: string): void {
	field.value = [text, field.value.trim()].filter((part) => part.length > 0).join(" ");
}

/**
 * Run `rebuild()` against `container` and keep what a redraw would lose: the
 * focus, the caret, half-typed text in the add fields, and how far the parts
 * with a `data-scroll` were scrolled. Text fields are found again by their
 * `data-key` (step id + row id). So is a button whose label changes when it is
 * pressed; any other button is found by its label.
 *
 * Return a promise from `rebuild` if part of it comes later (rendered
 * Markdown): until then it can be too short to scroll as far as before.
 *
 * `scrolled` is where to scroll to, by `data-scroll`, if not to where it is now.
 */
export function preserveFocus(container: HTMLElement, rebuild: () => unknown, scrolled = placesToKeep(container)): void {
	const captured = captureFocus(container);
	const drafts = captureDrafts(container);
	const rest = rebuild();
	restoreDrafts(container, drafts);
	restoreScroll(container, scrolled);
	if (captured) restoreFocus(container, captured);
	if (!(rest instanceof Promise)) return;

	const redraw = holdWhileFilling(container, scrolled);
	void rest.finally(() => {
		if (unfinished.get(container) !== redraw) return; // redrawn since
		redraw.hold();
		redraw.stop();
	});
}

/**
 * Defers a rebuild while the user is mid-edit inside `container` instead of
 * yanking focus out mid-keystroke: `request()` runs the rebuild immediately
 * when nothing is focused, otherwise marks the queue dirty and the rebuild
 * fires on the next delegated `focusout` from inside `container`, or after a
 * safety interval tick (backstop for a blur that never bubbles here, e.g. the
 * panel being torn down mid-edit). Also waits while the mouse is down: the
 * blur that would let a rebuild through is usually the start of a click.
 */
export class DeferredRebuildQueue {
	private dirty = false;

	constructor(
		private readonly container: HTMLElement,
		private readonly rebuild: () => void,
		private readonly pointer: PointerHold,
		private readonly safetyMs = 4000
	) {}

	/** Wire the delegated `focusout` listener and the safety tick through the
	 * view (`registerDomEvent`, `every`), which also cleans them up. */
	bind(registerFocusOut: (el: HTMLElement, cb: (evt: FocusEvent) => void) => void, every: (ms: number, run: () => void) => void): void {
		// Not right away: the focus is still on its way, and a rebuild now would
		// lose it, or put it somewhere else than where the GM is going.
		registerFocusOut(this.container, () => {
			this.container.win.setTimeout(() => this.flushIfIdle(), 0);
		});
		every(this.safetyMs, () => this.flushIfIdle());
	}

	/** Ask for a rebuild: immediate if nothing is focused, deferred otherwise. */
	request(): void {
		this.dirty = true;
		this.flushIfIdle();
	}

	/** Ask for one at the next tick: this one couldn't read its note. */
	requestLater(): void {
		this.dirty = true;
	}

	private flushIfIdle(): void {
		if (this.pointer.held) {
			this.pointer.whenFree(() => this.flushIfIdle());
			return;
		}
		if (!this.dirty || isEditingWithin(this.container)) return;
		this.dirty = false;
		this.rebuild();
	}
}
