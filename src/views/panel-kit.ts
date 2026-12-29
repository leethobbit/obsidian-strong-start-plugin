import { Component, setIcon, type Menu } from "obsidian";
import type { RegisterDomEvent } from "./roll-chip";

/**
 * Per-render child `Component` scopes. Registering a re-rendered region's DOM
 * listeners on the long-lived view Component pins every superseded DOM tree
 * (each unregister closure holds its element) until the view closes — hours
 * of run-mode re-renders leak hundreds of detached trees that way. Calling
 * `next(key)` at the top of a region's render unloads the previous render's
 * scope (releasing its listeners and elements) and returns a fresh child to
 * register this render's listeners on.
 */
export class RenderScopes {
	private readonly scopes = new Map<string, Component>();

	constructor(private readonly owner: Component) {}

	next(key: string): Component {
		const old = this.scopes.get(key);
		if (old) this.owner.removeChild(old);
		const scope = this.owner.addChild(new Component());
		this.scopes.set(key, scope);
		return scope;
	}
}

/** Mark which of several buttons is the chosen one, for the eye and for a
 * screen reader: `aria-current` for where you are, `aria-pressed` for what is
 * switched on. */
export function markChosen(el: HTMLElement, chosen: boolean, attr: "aria-current" | "aria-pressed" = "aria-current"): void {
	el.toggleClass("is-active", chosen);
	el.setAttribute(attr, String(chosen));
}

/** Open the menu of a button: at the mouse, or below the button when it was
 * pressed with a key, since such a click says it was at 0, 0. */
export function showMenu(menu: Menu, evt: MouseEvent): void {
	const button = evt.currentTarget as HTMLElement;
	if (evt.detail !== 0) {
		menu.showAtMouseEvent(evt);
		return;
	}
	const { left, bottom } = button.getBoundingClientRect();
	menu.showAtPosition({ x: left, y: bottom }, button.doc);
}

export interface AddButtonOptions {
	text: string;
	/** What it adds, if `text` doesn't say. */
	label?: string;
	key: string;
	registerDomEvent: RegisterDomEvent;
	onClick: () => void;
}

/** Adds what is typed in the field beside it, or a row to the list above it.
 * Enter does the same, but not everyone finds that. */
export function renderAddButton(container: HTMLElement, options: AddButtonOptions): void {
	const button = container.createEl("button", {
		cls: "strong-start-add-button",
		attr: { type: "button", "data-key": options.key },
	});
	if (options.label) button.setAttribute("aria-label", options.label);
	setIcon(button.createSpan({ cls: "strong-start-thread-add-icon" }), "plus");
	button.createSpan({ text: options.text });
	// The field keeps the focus, and a phone its keyboard.
	options.registerDomEvent(button, "mousedown", (evt) => evt.preventDefault());
	options.registerDomEvent(button, "click", options.onClick);
}

/** A box with what it is about beside it, and a line below that if there is
 * more to say. */
export function renderBoxRow(
	container: HTMLElement,
	row: { name: string; hint?: string; key?: string }
): { label: HTMLElement; box: HTMLInputElement; nameEl: HTMLElement } {
	const label = container.createEl("label", { cls: "strong-start-box-row" });
	const box = label.createEl("input", { type: "checkbox" });
	if (row.key !== undefined) box.setAttribute("data-key", row.key);
	const about = label.createDiv();
	const nameEl = about.createDiv({ text: row.name });
	if (row.hint) about.createDiv({ cls: "strong-start-hint", text: row.hint });
	return { label, box, nameEl };
}

/** A single muted line for a quiet empty state. */
export function renderEmptyState(el: HTMLElement, text: string): void {
	el.createDiv({ cls: "strong-start-empty-state", text });
}

const OPENING_AFTER_MS = 500;

/** `el` has been emptied for a note that is still being read. Usually that is
 * done at once; if not, say so. */
export function renderOpening(el: HTMLElement): void {
	el.win.setTimeout(() => {
		if (el.isConnected && el.childElementCount === 0) renderEmptyState(el, "Opening the note…");
	}, OPENING_AFTER_MS);
}

export interface EmptyStateActionOptions {
	title: string;
	body: string;
	ctaText: string;
	onCta: () => void;
	secondaryText?: string;
	onSecondary?: () => void;
}

/**
 * Centered empty-state box with a primary CTA and an optional secondary
 * action. `owner` registers the button listeners via `registerDomEvent` so
 * they're torn down with the owning view/panel component — house rule, never
 * bare `addEventListener`.
 */
export function renderEmptyStateAction(el: HTMLElement, owner: Component, options: EmptyStateActionOptions): void {
	const box = el.createDiv({ cls: "strong-start-empty-state-action" });
	box.createEl("p", { cls: "strong-start-empty-state-title", text: options.title });
	box.createEl("p", { cls: "strong-start-empty-state-body", text: options.body });

	const buttons = box.createDiv({ cls: "strong-start-empty-state-buttons" });
	const cta = buttons.createEl("button", { cls: "mod-cta", text: options.ctaText });
	owner.registerDomEvent(cta, "click", () => options.onCta());

	const onSecondary = options.onSecondary;
	if (options.secondaryText && onSecondary) {
		const secondary = buttons.createEl("button", { text: options.secondaryText });
		owner.registerDomEvent(secondary, "click", () => onSecondary());
	}
}

/**
 * Per-key collapsed/expanded state for a panel's collapsible sections, held
 * by the owning panel instance across re-renders. In-memory only — never
 * persisted to `data.json` (AGENTS.md: that's for settings/UI navigation
 * state, not per-note scratch state). Every section starts expanded, unless
 * `startsCollapsed`.
 */
export class SectionState {
	/** The sections that aren't as they started. */
	private readonly toggledKeys = new Set<string>();

	constructor(private readonly startsCollapsed = false) {}

	isCollapsed(key: string): boolean {
		return this.toggledKeys.has(key) !== this.startsCollapsed;
	}

	toggle(key: string): void {
		if (this.toggledKeys.has(key)) this.toggledKeys.delete(key);
		else this.toggledKeys.add(key);
	}
}

/** The slice of `Component`'s API `renderStepper` needs — deliberately
 * narrower than `Component` itself so `step-context.ts`'s `StepContext`
 * (which exposes `registerDomEvent` but isn't a `Component`) can be passed
 * here too, alongside a real view/panel `Component`. */
export interface DomEventOwner {
	registerDomEvent<K extends keyof HTMLElementEventMap>(
		el: HTMLElement,
		type: K,
		cb: (evt: HTMLElementEventMap[K]) => void
	): void;
}

export interface StepperOptions {
	value: number;
	min: number;
	max: number;
	/** Accessible label for the +/- buttons, e.g. "character level". */
	label: string;
	onChange: (next: number) => void;
}

/**
 * A minus/value/plus stepper (roster-row level edits, M10's manual
 * party-size/level override) — deliberately buttons, not a raw number
 * `<input>`, so every change is a single, unambiguous click rather than a
 * partially-typed intermediate value. It shows the new value at once, so that a
 * second click goes on from there even if the first is still being saved.
 * Returns the value's element, for a caller that writes it differently.
 */
export function renderStepper(container: HTMLElement, owner: DomEventOwner, options: StepperOptions): HTMLElement {
	const wrap = container.createDiv({ cls: "strong-start-stepper" });

	const minusBtn = wrap.createEl("button", {
		cls: "strong-start-stepper-btn",
		text: "−",
		attr: { type: "button", "aria-label": `Decrease ${options.label}` },
	});
	const valueEl = wrap.createSpan({ cls: "strong-start-stepper-value", text: String(options.value) });
	const plusBtn = wrap.createEl("button", {
		cls: "strong-start-stepper-btn",
		text: "+",
		attr: { type: "button", "aria-label": `Increase ${options.label}` },
	});

	let { value } = options;
	const step = (by: number): void => {
		const next = Math.min(options.max, Math.max(options.min, value + by));
		if (next === value) return;
		value = next;
		valueEl.setText(String(next));
		options.onChange(next);
	};
	owner.registerDomEvent(minusBtn, "click", () => step(-1));
	owner.registerDomEvent(plusBtn, "click", () => step(1));

	return valueEl;
}

/**
 * A labeled, chevron-toggled collapsible section, its collapsed state tracked
 * in `state` under `key`. `buildBody` runs once, immediately — the body
 * element is only hidden/shown via a CSS class on toggle, never rebuilt, so
 * callers can safely hold onto references into it. With `whenOpen` it waits
 * until the section is first open.
 */
export function renderCollapsibleSection(
	container: HTMLElement,
	owner: DomEventOwner,
	state: SectionState,
	key: string,
	label: string,
	buildBody: (bodyEl: HTMLElement) => void,
	{ whenOpen = false } = {}
): void {
	const collapsed = state.isCollapsed(key);
	const section = container.createDiv({ cls: "strong-start-collapsible" });
	const header = section.createEl("button", {
		cls: "strong-start-collapsible-header",
		attr: { type: "button", "aria-expanded": collapsed ? "false" : "true", "data-key": `section-${key}` },
	});
	const chevron = header.createSpan({ cls: "strong-start-collapsible-chevron" });
	setIcon(chevron, collapsed ? "chevron-right" : "chevron-down");
	header.createSpan({ cls: "strong-start-collapsible-label", text: label });

	const body = section.createDiv({ cls: "strong-start-collapsible-body" });
	body.toggleClass("is-hidden", collapsed);
	let isBuilt = false;
	const build = (): void => {
		if (!isBuilt) buildBody(body);
		isBuilt = true;
	};
	if (!collapsed || !whenOpen) build();

	owner.registerDomEvent(header, "click", () => {
		state.toggle(key);
		const nowCollapsed = state.isCollapsed(key);
		body.toggleClass("is-hidden", nowCollapsed);
		setIcon(chevron, nowCollapsed ? "chevron-right" : "chevron-down");
		header.setAttribute("aria-expanded", nowCollapsed ? "false" : "true");
		if (!nowCollapsed) build();
	});
}
