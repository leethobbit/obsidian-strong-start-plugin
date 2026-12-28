// Pure — no `obsidian` import. Lists in `lazyCampaign`, as GMs write them by
// hand: a single value instead of a list, items without quotes, fields of
// their own. `readTextList` shows what can be shown; `patchList` applies an
// edit without rewriting, or losing, the rest.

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

export function pruneValue(raw: unknown): unknown {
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

/** Nothing there. `- Harm to:` is not blank: YAML makes `{ "Harm to": null }` of it. */
function isBlank(value: unknown): boolean {
	if (typeof value === "string") return value.trim().length === 0;
	if (Array.isArray(value)) return value.every(isBlank);
	return isRecord(value) ? Object.keys(value).length === 0 : value === null || value === undefined || value === false;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A field that should be a list: a value on its own is a list of one. */
export function asList(value: unknown): unknown[] {
	if (Array.isArray(value)) return value;
	return isBlank(value) ? [] : [value];
}

const isScalar = (value: unknown): value is string | number | boolean => ["string", "number", "boolean"].includes(typeof value);

/** One item as text, or null if it isn't text. Without quotes, YAML makes an
 * object of `- Violence: off-screen` and nested lists of `- [[Ann]]`. */
export function asText(item: unknown): string | null {
	if (typeof item === "string") return item.trim().length > 0 ? item : null;
	if (typeof item === "number") return String(item);
	if (Array.isArray(item)) {
		const inner: unknown = item.length === 1 && Array.isArray(item[0]) ? item[0] : null;
		const text = joined(Array.isArray(inner) ? inner : item);
		return text === null || inner === null ? text : `[[${text}]]`;
	}
	if (!isRecord(item)) return null;
	const entries = Object.entries(item);
	const parts = entries.map(([key, value]) => (value === null ? `${key}:` : isScalar(value) ? `${key}: ${value}` : null));
	return parts.length === 0 || parts.includes(null) ? null : parts.join(", ");
}

/** A field that holds one link. `[[Mill]]` without quotes is a list in a list to YAML. */
export function readLink(value: unknown): string | null {
	const link = Array.isArray(value) ? asText(value) : value;
	return typeof link === "string" && link.length > 0 ? link : null;
}

function joined(items: readonly unknown[]): string | null {
	return items.length > 0 && items.every(isScalar) ? items.map(String).join(", ") : null;
}

export function readTextList(value: unknown): string[] {
	return asList(value)
		.map(asText)
		.filter((text): text is string => text !== null);
}

/** What the type's codec makes of one item of the list; undefined if nothing. */
type ReadItem = (item: unknown) => unknown;

interface KnownItem {
	item: unknown;
	reads: unknown;
	/** The items after it that the codec skips. */
	skipped: unknown[];
}

/**
 * `raw`, the list as it is in the note, with the edit from `before` to `after`
 * (both as the codec writes them) applied. Items the edit doesn't touch stay
 * exactly as they are written. Items the codec skips stay as well, behind the
 * item they follow. Undefined when nothing is left.
 */
export function patchList(
	raw: unknown,
	before: readonly unknown[],
	after: readonly unknown[],
	readItem: ReadItem
): unknown[] | undefined {
	const leading: unknown[] = [];
	const known: KnownItem[] = [];
	const unclaimed = before.map((item) => JSON.stringify(item));
	for (const item of asList(raw)) {
		const reads = readItem(item);
		const at = reads === undefined ? -1 : unclaimed.indexOf(JSON.stringify(reads));
		// Read on its own but not as part of the list: a second row with an id
		// that is already taken.
		if (at === -1) (known.at(-1)?.skipped ?? leading).push(item);
		else {
			unclaimed.splice(at, 1);
			known.push({ item, reads, skipped: [] });
		}
	}

	const unused = [...known];
	const matched = after.map((next) => {
		const at = unused.findIndex((entry) => identity(entry.reads) === identity(next));
		return { next, entry: at === -1 ? undefined : unused.splice(at, 1)[0] };
	});
	// What followed an item that is gone now follows the one before that.
	for (const gone of [...unused].reverse()) {
		const earlier = known.slice(0, known.indexOf(gone)).reverse();
		const previous = earlier.find((entry) => !unused.includes(entry));
		(previous?.skipped ?? leading).push(...gone.skipped);
	}

	const items = matched.flatMap(({ next, entry }) =>
		entry ? [patchItem(entry, next, readItem), ...entry.skipped] : [pruneValue(next)]
	);
	const list = [...leading, ...items].filter((item) => !isBlank(item));
	return list.length > 0 ? list : undefined;
}

function identity(item: unknown): string {
	return isRecord(item) && typeof item.id === "string" ? item.id : JSON.stringify(item);
}

function patchItem({ item, reads }: KnownItem, next: unknown, readItem: ReadItem): unknown {
	if (JSON.stringify(reads) === JSON.stringify(next)) return item;
	if (!isRecord(item) || !isRecord(next)) return pruneValue(next);
	// A row written without an id gets it now, ahead of its other fields.
	const patched: Record<string, unknown> = { ...(typeof next.id === "string" ? { id: next.id } : {}), ...item };
	const writeWhereNot = (known: unknown): boolean => {
		if (!isRecord(known)) return false;
		for (const [key, value] of Object.entries(next)) {
			if (JSON.stringify(value) === JSON.stringify(known[key])) continue;
			const pruned = pruneValue(value);
			if (pruned === undefined) delete patched[key];
			else patched[key] = pruned;
		}
		return true;
	};
	writeWhereNot(reads);
	// An empty `id:` reads as one made from the text, so it changes with it.
	return writeWhereNot(readItem(patched)) ? patched : pruneValue(next);
}
