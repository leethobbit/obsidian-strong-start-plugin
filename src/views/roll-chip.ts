import { setIcon } from "obsidian";
import { announce } from "../lib/announce";
import { preserveFocus } from "../lib/focus-preserve";
import { markChosen } from "./panel-kit";
import type { RollResult, RollTable } from "../tables/types";

/** Shared DOM-event registration shape — matches `StepContext.registerDomEvent`
 * and `LazyCampaignView.registerDomEvent` so both callers can pass their own
 * through without adapting it. */
export type RegisterDomEvent = <K extends keyof HTMLElementEventMap>(
	el: HTMLElement,
	type: K,
	cb: (evt: HTMLElementEventMap[K]) => void
) => void;

export interface RollChipOptions {
	/** Mount point — emptied and (re)populated; this component owns its full
	 * contents. Callers own the element's lifetime (it's plain DOM, torn down
	 * with the rest of the step/panel). */
	container: HTMLElement;
	/** Subtle source line, e.g. "From Strong starts — wilderness". A function if
	 * the next roll can come from somewhere else. */
	sourceLabel: string | (() => string);
	/** Produces a fresh roll — called on mount and again on every "Reroll"
	 * click. `null` renders a quiet fallback instead of a broken chip (e.g. a
	 * shadowed table with no rows). */
	roll: () => RollResult | null;
	/** Called with the rolled text on "Insert" — never called automatically;
	 * the GM stays the author (AGENTS.md "Rolls never auto-insert"). */
	onInsert: (text: string) => void;
	registerDomEvent: RegisterDomEvent;
}

/**
 * The uniform suggestion-chip: result text + [Insert] [Reroll] [×] + a
 * subtle source line. One chip lives per mount point at a time — a reroll
 * replaces the chip's own content in place rather than stacking a new one
 * (docs/plan.md "Uniform inspiration-roll pattern").
 */
export function mountRollChip(options: RollChipOptions): void {
	const { container } = options;
	draw();

	function draw(): void {
		preserveFocus(container, drawChip);
	}

	function drawChip(): void {
		container.empty();

		const result = options.roll();
		const card = container.createDiv({ cls: "strong-start-roll-chip" });

		if (!result) {
			card.createSpan({ cls: "strong-start-empty-state", text: "Nothing to roll there yet." });
			return;
		}

		// Dice tumble (docs/plan.md M13 delight): a small die glyph that spins
		// as each result lands. The animation lives on the icon, re-triggered
		// naturally because every (re)roll rebuilds the chip's DOM; CSS turns
		// it off under prefers-reduced-motion.
		const tumble = card.createSpan({ cls: "strong-start-roll-chip-die" });
		setIcon(tumble, "dices");

		card.createDiv({ cls: "strong-start-roll-chip-text", text: result.text });
		announce(container, result.text);
		const source = typeof options.sourceLabel === "string" ? options.sourceLabel : options.sourceLabel();
		card.createDiv({ cls: "strong-start-roll-chip-source", text: `From ${source}` });

		const buttons = card.createDiv({ cls: "strong-start-roll-chip-buttons" });

		const insertBtn = buttons.createEl("button", { cls: "mod-cta", text: "Insert" });
		options.registerDomEvent(insertBtn, "click", () => options.onInsert(result.text));

		const rerollBtn = buttons.createEl("button", { text: "Reroll" });
		options.registerDomEvent(rerollBtn, "click", () => draw());

		const dismissBtn = buttons.createEl("button", {
			cls: "strong-start-icon-button",
			attr: { "aria-label": "Dismiss", type: "button" },
		});
		setIcon(dismissBtn, "x");
		options.registerDomEvent(dismissBtn, "click", () => preserveFocus(container, () => container.empty()));
	}
}

/** What a roll button can roll on. */
export interface RollChoice {
	label: string;
	key: string;
	/** Value and what it is called, in this order. */
	options: ReadonlyMap<string, string>;
	value: string;
	onChange: (value: string) => void;
}

/** A labeled button that rolls, and the place for its chip above it. For what
 * isn't a table known by its id (`renderInspireControl`). With a `choice`, a list
 * beside it says what it rolls on. */
export function renderRollButton(container: HTMLElement, text: string, options: Omit<RollChipOptions, "container"> & { choice?: RollChoice }): void {
	const { choice } = options;
	const chipMount = container.createDiv({ cls: "strong-start-roll-chip-mount" });
	const row = choice ? container.createDiv({ cls: "strong-start-roll-choice" }) : container;
	const button = row.createEl("button", { cls: "strong-start-inspire-button", text, attr: { type: "button" } });
	options.registerDomEvent(button, "click", () => mountRollChip({ ...options, container: chipMount }));
	if (!choice) return;
	const select = row.createEl("select", { cls: "dropdown", attr: { "aria-label": choice.label, "data-key": choice.key } });
	for (const [value, name] of choice.options) select.createEl("option", { value, text: name });
	select.value = choice.value;
	options.registerDomEvent(select, "change", () => choice.onChange(select.value));
}

export interface InspireControlOptions {
	/** Mount point for the whole control (button/pills + chip). */
	container: HTMLElement;
	/** Source table ids this "inspire me" button can roll on. A single id
	 * renders a plain roll button; more than one adds a row of pills above it
	 * (docs/plan.md: strong start's 4 environments, secrets' 4 categories). */
	tableIds: readonly string[];
	/** Looks up a table's display metadata for pill labels/source lines —
	 * callers pass `plugin.tables?.get`, keeping table names single-sourced
	 * in `src/content/`. */
	getTable: (id: string) => RollTable | undefined;
	rollTable: (id: string) => RollResult | null;
	onInsert: (text: string) => void;
	registerDomEvent: RegisterDomEvent;
	/** Overrides the default icon-only "Roll for inspiration" button with a
	 * labeled one (the NPCs step's "Roll a name"). */
	buttonText?: string;
}

/** The "inspire me" control every step wires an inspiration roll through:
 * an icon (or labeled) roll button, an optional table picker, and a roll-chip
 * mount underneath. */
export function renderInspireControl(options: InspireControlOptions): void {
	const { container, tableIds } = options;
	if (tableIds.length === 0) return;

	const wrap = container.createDiv({ cls: "strong-start-inspire" });
	const header = wrap.createDiv({ cls: "strong-start-inspire-header" });
	const chipMount = wrap.createDiv({ cls: "strong-start-roll-chip-mount" });

	let selectedId = tableIds[0];

	function labelFor(id: string): string {
		return options.getTable(id)?.name ?? id;
	}

	function showChipFor(id: string): void {
		selectedId = id;
		mountRollChip({
			container: chipMount,
			sourceLabel: labelFor(id),
			roll: () => options.rollTable(id),
			onInsert: options.onInsert,
			registerDomEvent: options.registerDomEvent,
		});
	}

	if (tableIds.length > 1) {
		const pillRow = header.createDiv({ cls: "strong-start-inspire-pills" });
		for (const id of tableIds) {
			const pill = pillRow.createEl("button", {
				cls: "strong-start-inspire-pill",
				text: labelFor(id),
				attr: { type: "button" },
			});
			markChosen(pill, id === selectedId, "aria-pressed");
			options.registerDomEvent(pill, "click", () => {
				pillRow.querySelectorAll<HTMLElement>(".strong-start-inspire-pill").forEach((el) => {
					markChosen(el, el === pill, "aria-pressed");
				});
				showChipFor(id);
			});
		}
	}

	const rollBtn = header.createEl("button", {
		cls: options.buttonText ? "strong-start-inspire-button" : "strong-start-icon-button strong-start-inspire-button",
		text: options.buttonText,
		attr: { "aria-label": options.buttonText ?? "Roll for inspiration", type: "button" },
	});
	if (!options.buttonText) setIcon(rollBtn, "dices");
	options.registerDomEvent(rollBtn, "click", () => showChipFor(selectedId));
}
