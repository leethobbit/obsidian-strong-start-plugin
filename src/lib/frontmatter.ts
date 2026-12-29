import { getFrontMatterInfo, parseYaml, stringifyYaml, type App, type TFile } from "obsidian";
import { findNote } from "./find-note";
import { patchList, pruneEmpty, pruneValue } from "./lazy-list";
import { NoticeError } from "./notify";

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

/** What kind of note of the plugin's it is; undefined for an ordinary one. */
export function noteTypeOf(app: App, note: TFile): string | undefined {
	const type = asLazy(app.metadataCache.getFileCache(note)?.frontmatter)?.type;
	return typeof type === "string" ? type : undefined;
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
 * changed are written, and in a list only the items it changed (`patchList`);
 * everything else stays exactly as it is in the file, including what the
 * reader can't make sense of. `change` must derive its result from its
 * argument (add this line), never return a copy held elsewhere.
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
	const after = codec.write(next);
	const patched: Record<string, unknown> = { ...source, type: codec.type };
	const set = (key: string, value: unknown): void => {
		if (value === undefined) delete patched[key];
		else patched[key] = value;
	};
	const changedFrom = (known: Record<string, unknown>): string[] =>
		Object.keys(after).filter((key) => JSON.stringify(after[key]) !== JSON.stringify(known[key]));
	/** What the codec makes of one item of the list `key`. */
	const readItem = (key: string, item: unknown): unknown => {
		const alone = codec.read({ ...source, [key]: [item] });
		return alone === null ? undefined : (codec.write(alone)[key] as unknown[])[0];
	};

	const before = codec.write(model);
	for (const key of changedFrom(before)) {
		const [was, now] = [before[key], after[key]];
		const isList = Array.isArray(was) && Array.isArray(now);
		set(key, isList ? patchList(source[key], was, now, (item) => readItem(key, item)) : pruneValue(now));
	}
	// A field the note lacks can read as something that depends on another one
	// (a monster's AC on its CR), so the edit may have changed that as well.
	const reread = codec.read(patched);
	for (const key of reread === null ? [] : changedFrom(codec.write(reread))) {
		// A list can still read differently: a second row with the id of one
		// that was removed shows up now.
		if (!Array.isArray(after[key])) set(key, pruneValue(after[key]));
	}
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
	const file = await noteToPatch(app, path);
	const result: { saved: T | null } = { saved: null };
	await app.fileManager.processFrontMatter(file, (frontmatter: Record<string, unknown>) => {
		result.saved = applyLazyPatch(frontmatter, codec, change, defaults);
	});
	if (result.saved === null) throw new Error(`No readable ${codec.type} data in ${file.path}`);
	return result.saved;
}

/**
 * `patchLazyFrontmatter` for a type that an ordinary note can take on and lose
 * again. `change` gets null if the note isn't of this type now, and returns
 * null if it shouldn't be: that takes out the fields the codec knows, and all
 * of `lazyCampaign` if nothing else is in it.
 */
export async function patchOrDropLazyFrontmatter<T>(
	app: App,
	path: string,
	codec: LazyCodec<T>,
	change: (model: T | null) => T | null
): Promise<T | null> {
	const file = await noteToPatch(app, path);
	const result: { saved: T | null } = { saved: null };
	await app.fileManager.processFrontMatter(file, (frontmatter: Record<string, unknown>) => {
		const unreadable = new Error(`No readable ${codec.type} data in ${file.path}`);
		const current = asLazy(frontmatter);
		const model = current?.type === codec.type ? codec.read(current) : null;
		if (typeof current?.type === "string" && model === null) throw unreadable;
		const next = change(model);
		if (next !== null) {
			result.saved = applyLazyPatch(frontmatter, codec, () => next);
			if (result.saved === null) throw unreadable;
		} else if (current && model !== null) {
			const known = Object.keys(codec.write(model));
			const rest = Object.entries(current).filter(([key]) => !known.includes(key));
			if (rest.length > 0) frontmatter.lazyCampaign = Object.fromEntries(rest);
			else delete frontmatter.lazyCampaign;
		}
	});
	return result.saved;
}

/** The note at `path`, if its frontmatter can take the plugin's data. */
async function noteToPatch(app: App, path: string): Promise<TFile> {
	const file = findNote(app, path);
	if (!file) throw new Error(`Note not found: ${path}`);
	if (noteTypeOf(app, file) !== undefined) return file;

	// Ordinary text between two "---" lines at the top is frontmatter to
	// Obsidian. `processFrontMatter` keeps the properties in it and drops the
	// rest: prose, a list, a "# Heading".
	const info = getFrontMatterInfo(await app.vault.read(file));
	if (!info.exists || info.frontmatter.trim().length === 0) return file;
	const properties: unknown = parseYaml(info.frontmatter);
	const isProperties = typeof properties === "object" && properties !== null && !Array.isArray(properties);
	if (isProperties && !/^#/m.test(info.frontmatter)) return file;
	throw new NoticeError(`${file.basename} has text between the "---" lines at its top that would get lost. Move it below them first.`);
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
