import type { App, TAbstractFile } from "obsidian";

export function parentPath(path: string): string {
	return path.slice(0, Math.max(0, path.lastIndexOf("/")));
}

/** What is at `path`, however its name is capitalised: Windows and macOS don't
 * let "session 1.md" and "Session 1.md" exist side by side. */
export function whatIsAt(app: App, path: string): TAbstractFile | null {
	const name = path.slice(path.lastIndexOf("/") + 1).toLowerCase();
	const folder = app.vault.getFolderByPath(parentPath(path) || "/");
	return folder?.children.find((child) => child.name.toLowerCase() === name) ?? null;
}

/** `path` with the names of the folders that are there as they are written. */
export function asWritten(app: App, path: string): string {
	return path.split("/").reduce((parent, name) => {
		const next = parent.length > 0 ? `${parent}/${name}` : name;
		return whatIsAt(app, next)?.path ?? next;
	}, "");
}

/** Make sure there is a folder at `path`. Returns its path as it is written. */
export async function ensureFolder(app: App, path: string): Promise<string> {
	const existing = whatIsAt(app, path);
	if (existing) return existing.path;
	await app.vault.createFolder(path);
	return path;
}

/** The path for a new note in `folder`: the first of `names` that is free,
 * else the last one with a number behind it. */
export function freeNotePath(app: App, folder: string, ...names: [string, ...string[]]): string {
	const at = (name: string): string => (folder.length > 0 ? `${folder}/${name}.md` : `${name}.md`);
	const free = names.find((name) => !whatIsAt(app, at(name)));
	if (free !== undefined) return at(free);
	let n = 2;
	while (whatIsAt(app, at(`${names[names.length - 1]} ${n}`))) n++;
	return at(`${names[names.length - 1]} ${n}`);
}
