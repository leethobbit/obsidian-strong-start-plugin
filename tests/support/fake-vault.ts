import type { App } from "obsidian";
import { TFile, type FakeFolder } from "./obsidian";

const NOTE_RE = /^---\n([\s\S]*?)\n---\n/;

type Lazy = Record<string, unknown>;

/** Notes in memory, behind the few vault calls that saving uses. The
 * frontmatter is JSON, which is also valid YAML. */
export function fakeVault(notes: Record<string, { lazy?: Lazy; body?: string }>) {
	const files = new Map<string, { file: TFile; text: string }>();
	const state = { failWrites: false, failFor: null as string | null, unreadable: null as string | null, writes: 0 };

	const put = (path: string, lazy: Lazy | undefined, body = ""): TFile => {
		const file = new TFile(path);
		files.set(path, { file, text: `${lazy ? `---\n${JSON.stringify({ lazyCampaign: lazy })}\n---\n` : ""}${body}` });
		return file;
	};
	for (const [path, note] of Object.entries(notes)) put(path, note.lazy, note.body);

	const entry = (file: TFile) => {
		const found = files.get(file.path);
		if (!found) throw new Error(`gone: ${file.path}`);
		return found;
	};
	const read = async (file: TFile): Promise<string> => {
		if (state.unreadable === file.path) throw new Error("not on this device");
		return entry(file).text;
	};
	const frontmatter = (text: string): Record<string, unknown> => JSON.parse(NOTE_RE.exec(text)?.[1] ?? "{}");
	const write = async (file: TFile, change: (text: string) => string): Promise<string> => {
		await Promise.resolve();
		if (state.failWrites || state.failFor === file.path) throw new Error("locked");
		const note = entry(file);
		note.text = change(note.text);
		note.file.stat.mtime++;
		state.writes++;
		return note.text;
	};

	const childrenOf = (folder: string) => {
		const prefix = folder.length > 0 ? `${folder}/` : "";
		const inside = [...files.keys()].filter((path) => path.startsWith(prefix)).map((path) => path.slice(prefix.length).split("/")[0]);
		return [...new Set(inside)].map((name) => ({ name, path: prefix + name }));
	};

	const onRename: ((file: TFile, from: string) => void)[] = [];
	const rename = (from: string, to: string): void => {
		const note = files.get(from);
		if (!note) throw new Error(`gone: ${from}`);
		files.delete(from);
		note.file.path = to;
		files.set(to, note);
		for (const callback of onRename) callback(note.file, from);
	};

	/** Every note a link can lead to, as Obsidian ranks them: one at exactly
	 * that path, then those in the source's own folder, then by length. */
	const linkDests = (linkpath: string, sourcePath: string): TFile[] => {
		const target = `${linkpath}.md`.toLowerCase();
		const from = sourcePath.slice(0, sourcePath.lastIndexOf("/") + 1);
		const rank = ({ path }: TFile) => (path.toLowerCase() === target ? 0 : path.startsWith(from) ? 1 : 2);
		return [...files.values()]
			.map((note) => note.file)
			.filter(({ path }) => `/${path.toLowerCase()}`.endsWith(`/${target}`))
			.sort((a, b) => rank(a) - rank(b) || a.path.length - b.path.length);
	};

	/** Rename as Obsidian 1.15 does, and update the links to campaigns and packs:
	 * one that now leads elsewhere gets the new name of the note it led to before. */
	const renameFile = async (what: TFile | FakeFolder, to: string): Promise<void> => {
		const links = [...files.values()].flatMap(({ file, text }) => {
			const lazy = frontmatter(text).lazyCampaign as Lazy | undefined;
			return [lazy?.campaign, ...(Array.isArray(lazy?.packs) ? lazy.packs : [])].flatMap((link) => {
				const linkpath = typeof link === "string" ? /^\[\[([^\]|#]+)/.exec(link)?.[1] : undefined;
				const dests = linkpath === undefined ? [] : linkDests(linkpath, file.path);
				return linkpath !== undefined && dests.length > 0 ? [{ file, link, linkpath, dest: dests[0], paths: dests.map((d) => d.path).join() }] : [];
			});
		});
		const inside = what instanceof TFile ? [what.path] : [...files.keys()].filter((path) => path.startsWith(`${what.path}/`));
		const oldPath = what.path;
		for (const path of inside) rename(path, to + path.slice(oldPath.length));
		for (const { file, link, linkpath, dest, paths } of links) {
			const now = linkDests(linkpath, file.path);
			if (now.length > 0 && now.map((d) => d.path).join() === paths) continue;
			const named = linkDests(dest.basename, file.path);
			const text = named.length === 1 && named[0] === dest ? dest.basename : `${dest.path.slice(0, -3)}|${dest.basename}`;
			if (text.split("|")[0] === linkpath) continue;
			await write(file, (raw) => raw.replace(JSON.stringify(link), () => JSON.stringify(`[[${text}]]`)));
		}
	};
	const stale = new Map<string, Lazy>();
	const app = {
		vault: {
			getFileByPath: (path: string) => files.get(path)?.file ?? null,
			process: write,
			create: async (path: string, body: string) => {
				if (files.has(path)) throw new Error("File already exists.");
				await Promise.resolve();
				if (state.failWrites || state.failFor === path) throw new Error("locked");
				state.writes++;
				return put(path, undefined, body);
			},
			cachedRead: read,
			read,
			on: (event: string, callback: (file: TFile, from: string) => void) => {
				if (event === "rename") onRename.push(callback);
			},
			createFolder: async () => {},
			getMarkdownFiles: () => [...files.values()].map((note) => note.file),
			getFolderByPath: (path: string) => {
				const children = childrenOf(path === "/" ? "" : path);
				return children.length > 0 ? { path, children } : null;
			},
		},
		fileManager: {
			renameFile,
			processFrontMatter: (file: TFile, change: (fm: Record<string, unknown>) => void) =>
				write(file, (text) => {
					const fm = frontmatter(text);
					change(fm);
					return `---\n${JSON.stringify(fm)}\n---\n${text.replace(NOTE_RE, "")}`;
				}),
		},
		metadataCache: {
			on: () => ({}),
			getFileCache: (file: TFile) => ({
				frontmatter: stale.has(file.path) ? { lazyCampaign: stale.get(file.path) } : frontmatter(entry(file).text),
				links: [...entry(file).text.replace(NOTE_RE, "").matchAll(/\[\[([^\]|]+)/g)].map(([, link]) => ({ link })),
			}),
			getFirstLinkpathDest: (linkpath: string, sourcePath: string) => linkDests(linkpath, sourcePath)[0] ?? null,
		},
	};

	return {
		app: app as unknown as App,
		state,
		text: (path: string) => files.get(path)?.text ?? null,
		body: (path: string) => (files.get(path)?.text ?? "").replace(NOTE_RE, ""),
		lazy: (path: string) => frontmatter(files.get(path)?.text ?? "").lazyCampaign as Lazy,
		/** By another program: Obsidian updates no links. */
		rename,
		/** Have the metadata cache lag behind the note. */
		staleCache: (path: string, lazy: Lazy) => stale.set(path, lazy),
		remove: (path: string) => files.delete(path),
	};
}
