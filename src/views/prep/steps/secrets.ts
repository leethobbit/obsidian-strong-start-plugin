import { Notice, setIcon } from "obsidian";
import { newId } from "../../../lib/id";
import {
	addMissing,
	addSecret,
	archiveLaterCopy,
	deleteSecretSafely,
	editSecretText,
	restoreSecret,
} from "../../../sessions/secrets-ops";
import { canHardDelete, openSecrets, syncCarried, type DerivedSecret } from "../../../sessions/carryover";
import { preserveFocus } from "../../../lib/focus-preserve";
import { createWrappingField, fieldLine, setFieldText } from "../../../lib/wrapping-field";
import { rollTable } from "../../../tables/roll";
import { renderAddButton } from "../../panel-kit";
import { renderInspireControl } from "../../roll-chip";
import type { Secret } from "../../../sessions/types";
import type { StepContext } from "../step-context";

const TARGET = 10;

// The four "Creating Secrets and Clues" categories (src/content/secrets-clues.ts).
const SECRETS_TABLE_IDS = [
	"secrets-character",
	"secrets-historical",
	"secrets-npc-villain",
	"secrets-plot",
] as const;

/**
 * Frontmatter CRUD on `secrets[]` via the session codec, plus the carry-over
 * UI: a carried strip (ids that originate in an earlier session — the only
 * action is Retire), a new-this-session list (editable/removable — hard
 * delete only when nothing earlier would resurrect it), a "Sync carried
 * secrets" button, and a "Show retired" toggle over tombstoned rows. No
 * reveal control here — that's the secrets ledger/run-mode's job. Keeps its
 * own local `secrets` array to draw from, but saves each edit as a change to
 * the note's current rows (`commit`), never as this array.
 */
export function renderSecretsStep(container: HTMLElement, ctx: StepContext): void {
	container.createEl("h3", { text: "Define secrets and clues" });
	const progressEl = container.createEl("p", { cls: "strong-start-progress-text" });

	let secrets = [...ctx.session.secrets];

	// The rows someone is typing in. They save on `blur`, but on an iPhone or
	// iPad a field that is redrawn while it has the focus never gets one.
	const typedIn = new Set<() => void>();
	const saveTyped = (): void => typedIn.forEach((save) => save());
	ctx.registerDebounce({ cancel: () => typedIn.clear(), run: saveTyped });

	// Every session other than the current one, older by number — the
	// "prior" set carryForward/syncCarried/canHardDelete reason about.
	const priorSessions = ctx.sessions.filter((s) => s.path !== ctx.session.path && s.session < ctx.session.session);

	// The campaign-wide fold tells us, per id, where it first appeared and
	// how many distinct sessions contain it — recomputed once per render
	// (the local `secrets` edits below only ever touch the current session's
	// own rows, never this map).
	const derivedById = new Map(openSecrets(ctx.sessions).map((d) => [d.id, d] as const));

	const carriedHeaderRow = container.createDiv({ cls: "strong-start-secret-section-header" });
	carriedHeaderRow.createEl("h4", {
		cls: "strong-start-secret-section-heading",
		text: "Carried over — unrevealed from earlier",
	});
	const syncBtn = carriedHeaderRow.createEl("button", {
		cls: "strong-start-secret-sync-button",
		attr: { type: "button", "aria-label": "Sync carried secrets" },
	});
	const syncIcon = syncBtn.createSpan();
	setIcon(syncIcon, "refresh-cw");
	syncBtn.createSpan({ text: " Sync carried" });
	ctx.registerDomEvent(syncBtn, "click", () => handleSync());

	const carriedListEl = container.createDiv({
		cls: "strong-start-secret-rows strong-start-secret-carried-strip",
		attr: { "data-key": "secrets-carried" },
	});

	container.createEl("h4", { cls: "strong-start-secret-section-heading", text: "New this session" });
	const listEl = container.createDiv({ cls: "strong-start-secret-rows", attr: { "data-key": "secrets-new" } });

	const addRow = container.createDiv({ cls: "strong-start-add-row" });
	const addInput = createWrappingField(addRow, {
		cls: "strong-start-secret-add-input",
		attr: { placeholder: "Add a secret…", "data-key": "secrets-add", "data-draft": ctx.session.path },
		registerDomEvent: ctx.registerDomEvent,
		onEnter: addTyped,
	});
	renderAddButton(addRow, {
		text: "Add",
		label: "Add secret",
		key: "secrets-add-button",
		registerDomEvent: ctx.registerDomEvent,
		onClick: () => {
			addTyped();
			addInput.focus();
		},
	});

	function addTyped(): void {
		const text = fieldLine(addInput).trim();
		if (text.length === 0) return;
		setFieldText(addInput, "");
		handleAdd(text);
		addInput.scrollIntoView({ block: "nearest" }); // the new row has pushed it down
	}

	renderInspireControl({
		container,
		tableIds: SECRETS_TABLE_IDS,
		getTable: (id) => ctx.plugin.tables?.get(id),
		rollTable: (id) => (ctx.plugin.tables ? rollTable(id, ctx.plugin.tables, ctx.plugin.rng) : null),
		registerDomEvent: ctx.registerDomEvent,
		onInsert: handleAdd,
	});

	let showRetired = false;
	const retiredToggleRow = container.createDiv({ cls: "strong-start-secret-retired-toggle-row" });
	const retiredToggleBtn = retiredToggleRow.createEl("button", {
		cls: "strong-start-secret-retired-toggle",
		text: "Show retired",
		attr: { type: "button", "aria-expanded": "false" },
	});
	ctx.registerDomEvent(retiredToggleBtn, "click", () => {
		showRetired = !showRetired;
		retiredToggleBtn.setText(showRetired ? "Hide retired" : "Show retired");
		retiredToggleBtn.setAttribute("aria-expanded", String(showRetired));
		renderRetired();
	});
	const retiredListEl = container.createDiv({
		cls: "strong-start-secret-rows strong-start-secret-retired-list",
		attr: { "data-key": "secrets-retired" },
	});

	function isCarried(id: string): boolean {
		const derived = derivedById.get(id);
		return derived !== undefined && derived.originSession < ctx.session.session;
	}

	function agedClass(derived: DerivedSecret | undefined): string {
		const carriedTimes = (derived?.sessionsCarried ?? 1) - 1;
		if (carriedTimes >= 3) return "is-carried-3-plus";
		if (carriedTimes === 2) return "is-carried-2";
		return "is-carried-1";
	}

	function commit(change: (current: readonly Secret[]) => Secret[]): void {
		secrets = change(secrets);
		void ctx.patchFrontmatter((fm) => ({ ...fm, secrets: change(fm.secrets) })).then(() => ctx.requestSoftRefresh());
	}

	function handleAdd(text: string): void {
		const id = newId("s");
		commit((current) => addSecret(current, id, text));
		renderAll();
	}

	function updateProgress(): void {
		const count = secrets.filter((s) => !s.archived).length;
		progressEl.setText(`${count} of ${TARGET}`);
	}

	function handleDelete(secret: Secret): void {
		const hardDeleteAllowed = canHardDelete(secret.id, ctx.session, priorSessions);
		commit((current) => deleteSecretSafely(current, secret.id, hardDeleteAllowed));
		if (!hardDeleteAllowed) void ctx.patchLaterCopies(secret.id, archiveLaterCopy);
		renderAll();
	}

	function handleRestore(secret: Secret): void {
		commit((current) => restoreSecret(current, secret.id));
		void ctx.patchLaterCopies(secret.id, restoreSecret);
		renderAll();
	}

	function handleSync(): void {
		const additions = syncCarried({ ...ctx.session, secrets }, priorSessions);
		if (additions.length === 0) {
			new Notice("Nothing new to carry.");
			return;
		}
		commit((current) => addMissing(current, additions));
		renderAll();
		new Notice(`${additions.length} secret${additions.length === 1 ? "" : "s"} carried in.`);
	}

	function renderTextRow(
		mountEl: HTMLElement,
		secret: Secret,
		isCarriedOver: boolean
	): void {
		const derived = derivedById.get(secret.id);
		const row = mountEl.createDiv({
			cls: `strong-start-list-row strong-start-secret-row${isCarriedOver ? ` ${agedClass(derived)}` : ""}`,
			attr: { "data-key": `secret-row-${secret.id}` },
		});

		if (isCarriedOver) {
			const hourglass = row.createSpan({ cls: "strong-start-secret-hourglass" });
			setIcon(hourglass, "hourglass");
			if (derived) row.createSpan({ cls: "strong-start-secret-origin-tag", text: `s.${derived.originSession}` });
		}

		let saved = secret.text;
		const input = createWrappingField(row, {
			cls: "strong-start-secret-input",
			value: saved,
			attr: { "data-key": `secret-input-${secret.id}`, "aria-label": "Secret" },
			registerDomEvent: ctx.registerDomEvent,
			onEnter: () => addInput.focus(), // on to the next one, as in the other lists
		});
		const save = (): void => {
			const trimmed = fieldLine(input).trim();
			if (trimmed.length === 0 || trimmed === saved) return;
			saved = trimmed;
			commit((current) => editSecretText(current, secret.id, trimmed));
		};
		ctx.registerDomEvent(input, "input", () => typedIn.add(save));
		ctx.registerDomEvent(input, "blur", () => {
			if (typedIn.delete(save)) save();
			if (input.value.trim().length === 0) setFieldText(input, saved); // Remove is how a secret goes away
		});

		const controls = row.createDiv({ cls: "strong-start-list-row-controls" });
		const deleteBtn = isCarriedOver
			? controls.createEl("button", { cls: "strong-start-secret-action-button", text: "Retire", attr: { type: "button" } })
			: controls.createEl("button", { cls: "strong-start-icon-button", attr: { type: "button", "aria-label": "Remove secret" } });
		if (!isCarriedOver) setIcon(deleteBtn, "x");
		ctx.registerDomEvent(deleteBtn, "click", () => handleDelete(secret));
	}

	function renderCarried(): void {
		carriedListEl.empty();
		const rows = secrets.filter((s) => !s.archived && isCarried(s.id));
		if (rows.length === 0) {
			carriedListEl.createDiv({ cls: "strong-start-empty-state", text: "Nothing carried over yet." });
			return;
		}
		for (const secret of rows) renderTextRow(carriedListEl, secret, true);
	}

	function renderNew(): void {
		listEl.empty();
		const rows = secrets.filter((s) => !s.archived && !isCarried(s.id));
		if (rows.length === 0) {
			listEl.createDiv({ cls: "strong-start-empty-state", text: "No secrets yet." });
			return;
		}
		for (const secret of rows) renderTextRow(listEl, secret, false);
	}

	function renderRetired(): void {
		retiredListEl.empty();
		retiredListEl.toggleClass("is-hidden", !showRetired);
		if (!showRetired) return;
		const rows = secrets.filter((s) => s.archived);
		if (rows.length === 0) {
			retiredListEl.createDiv({ cls: "strong-start-empty-state", text: "Nothing retired." });
			return;
		}
		for (const secret of rows) {
			const row = retiredListEl.createDiv({
				cls: "strong-start-list-row strong-start-secret-row is-retired",
				attr: { "data-key": `secret-row-${secret.id}` },
			});
			row.createSpan({ cls: "strong-start-secret-retired-text", text: secret.text });
			const restoreBtn = row.createEl("button", { cls: "strong-start-secret-action-button", text: "Restore" });
			ctx.registerDomEvent(restoreBtn, "click", () => handleRestore(secret));
		}
	}

	function renderAll(): void {
		saveTyped();
		preserveFocus(container, () => {
			renderCarried();
			renderNew();
			renderRetired();
		});
		updateProgress();
	}

	renderAll();
}
