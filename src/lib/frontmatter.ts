import { getFrontMatterInfo, parseYaml, stringifyYaml, type App, type TFile } from "obsidian";
import { findNote } from "./find-note";

/**
 * Read the plugin's namespaced frontmatter object leniently from a
 * `metadataCache` frontmatter blob. Returns null if absent or malformed —
 * callers still run the result through a per-type codec (`*-schema.ts`) for
 * field-level validation.
 */
export function asLazy(frontmatter: unknown): Record<string, unknown> | null {
	if (typeof frontmatter !== "object" || frontmatter === null) return null;
	const value = (frontmatter as Record<string, unknown>).lazyCampaign;
	if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
	return value as Record<string, unknown>;
}

/**
 * "Cleared = deleted" (SCHEMA.md): strip `false`, empty strings, empty arrays
 * and empty plain objects from a canonical write payload before it's assigned
 * under `lazyCampaign`. Recurses into nested objects/arrays — enough for the
 * flat shapes every note type uses.
 */
export function pruneEmpty(value: Record<string, unknown>): Record<string, unknown> {
	const result: Record<string, unknown> = {};
	for (const [key, raw] of Object.entries(value)) {
		const pruned = pruneValue(raw);
		if (pruned !== undefined) result[key] = pruned;
	}
	return result;
}

function pruneValue(raw: unknown): unknown {
	if (raw === false || raw === "" || raw === null || raw === undefined) return undefined;
	if (Array.isArray(raw)) {
		const items = raw.map(pruneValue).filter((item) => item !== undefined);
		return items.length > 0 ? items : undefined;
	}
	if (typeof raw === "object") {
		const pruned = pruneEmpty(raw as Record<string, unknown>);
		return Object.keys(pruned).length > 0 ? pruned : undefined;
	}
	return raw;
}

/** `asLazy` for a note's text as just read: `metadataCache` can still be a
 * moment behind the file. */
export function lazyFromText(text: string): Record<string, unknown> | null {
	const info = getFrontMatterInfo(text);
	if (!info.exists) return null;
	try {
		return asLazy(parseYaml(info.frontmatter));
	} catch {
		return null; // not valid YAML: Obsidian reads no properties from it either
	}
}

/** Create a note with the plugin's data in it (`value` from the type's
 * `write*Fm`, pruned). One write, so a failure leaves no half-made note behind
 * for the next try to trip over. */
export function createLazyNote(app: App, path: string, value: Record<string, unknown>, body: string): Promise<TFile> {
	return app.vault.create(path, `---\n${stringifyYaml({ lazyCampaign: pruneEmpty(value) })}---\n${body}`);
}

/** One note type's reader and writer (`*-schema.ts`). */
export interface LazyCodec<T> {
	type: string;
	read: (fm: unknown) => T | null;
	write: (model: T) => Record<string, unknown>;
}

/**
 * Apply one edit to the note's current plugin data. Only the fields the edit
 * changed are written; everything else stays exactly as it is in the file,
 * including values the reader can't make sense of. `change` must derive its
 * result from its argument (add this line), never return a copy held elsewhere.
 *
 * `defaults` fills in what the reader can't do without when the note lacks it
 * (a campaign link). Returns the note's new model, or null (nothing written)
 * when the data is unreadable or belongs to another note type.
 */
export function applyLazyPatch<T>(
	frontmatter: Record<string, unknown>,
	codec: LazyCodec<T>,
	change: (model: T) => T,
	defaults?: Record<string, unknown>
): T | null {
	const current = asLazy(frontmatter) ?? {};
	if (typeof current.type === "string" && current.type !== codec.type) return null;

	let source = current;
	let model = codec.read(source);
	if (model === null && defaults) {
		source = { ...current, ...defaults };
		model = codec.read(source);
	}
	if (model === null) return null;

	const next = change(model);
	const after = Object.entries(codec.write(next));
	const patched: Record<string, unknown> = { ...source, type: codec.type };
	const writeWhereNot = (known: Record<string, unknown>): void => {
		for (const [key, value] of after) {
			if (JSON.stringify(value) === JSON.stringify(known[key])) continue;
			const pruned = pruneValue(value);
			if (pruned === undefined) delete patched[key];
			else patched[key] = pruned;
		}
	};
	writeWhereNot(codec.write(model));
	// A field the note lacks can read as something that depends on another one
	// (a monster's AC on its CR), so the edit may have changed that as well.
	const reread = codec.read(patched);
	if (reread !== null) writeWhereNot(codec.write(reread));
	frontmatter.lazyCampaign = patched;
	return next;
}

/**
 * The one way to change the plugin's data in an existing note
 * (`applyLazyPatch` on the file as it is at write time, never on
 * `metadataCache` or a panel's model, which can both be behind it). Returns
 * the note's new model. Throws when the note is gone or unreadable, so wrap
 * the call in `tryFileOp`: an edit that wasn't saved must say so.
 */
export async function patchLazyFrontmatter<T>(
	app: App,
	path: string,
	codec: LazyCodec<T>,
	change: (model: T) => T,
	defaults?: Record<string, unknown>
): Promise<T> {
	const file = findNote(app, path);
	if (!file) throw new Error(`Note not found: ${path}`);

	const result: { saved: T | null } = { saved: null };
	await app.fileManager.processFrontMatter(file, (frontmatter: Record<string, unknown>) => {
		result.saved = applyLazyPatch(frontmatter, codec, change, defaults);
	});
	if (result.saved === null) throw new Error(`No readable ${codec.type} data in ${file.path}`);
	return result.saved;
}

/**
 * What a form changed, applied to the note's current model: a field the form
 * left as it opened with (`before`) keeps whatever the note has now, and one
 * that is gone from `after` is cleared.
 */
export function withEdits<T extends object>(current: T, before: Partial<T>, after: Partial<T>): T {
	const changed = [...Object.keys(before), ...Object.keys(after)]
		.map((key) => key as keyof T)
		.filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]));
	return { ...current, ...Object.fromEntries(changed.map((key) => [key, after[key]])) };
}
