import type { App } from "obsidian";
import { TFile } from "./obsidian";

const NOTE_RE = /^---\n([\s\S]*?)\n---\n/;

type Lazy = Record<string, unknown>;

/** Notes in memory, behind the few vault calls that saving uses. The
 * frontmatter is JSON, which is also valid YAML. */
export function fakeVault(notes: Record<string, { lazy?: Lazy; body?: string }>) {
	const files = new Map<string, { file: TFile; text: string }>();
	const state = { failWrites: false, failFor: null as string | null, writes: 0 };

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
	const frontmatter = (text: string): Record<string, unknown> => JSON.parse(NOTE_RE.exec(text)?.[1] ?? "{}");
	const write = async (file: TFile, change: (text: string) => string): Promise<string> => {
		await Promise.resolve();
		if (state.failWrites || state.failFor === file.path) throw new Error("locked");
		const note = entry(file);
		note.text = change(note.text);
		state.writes++;
		return note.text;
	};

	const app = {
		vault: {
			getFileByPath: (path: string) => files.get(path)?.file ?? null,
			process: write,
			create: async (path: string, body: string) => {
				if (files.has(path)) throw new Error("File already exists.");
				await Promise.resolve();
				if (state.failWrites) throw new Error("locked");
				state.writes++;
				return put(path, undefined, body);
			},
			cachedRead: async (file: TFile) => entry(file).text,
			read: async (file: TFile) => entry(file).text,
			getFolderByPath: (path: string) => ({ path }),
		},
		fileManager: {
			processFrontMatter: (file: TFile, change: (fm: Record<string, unknown>) => void) =>
				write(file, (text) => {
					const fm = frontmatter(text);
					change(fm);
					return `---\n${JSON.stringify(fm)}\n---\n${text.replace(NOTE_RE, "")}`;
				}),
		},
		metadataCache: {
			getFileCache: (file: TFile) => ({ frontmatter: frontmatter(entry(file).text) }),
		},
	};

	return {
		app: app as unknown as App,
		state,
		text: (path: string) => files.get(path)?.text ?? null,
		body: (path: string) => (files.get(path)?.text ?? "").replace(NOTE_RE, ""),
		lazy: (path: string) => frontmatter(files.get(path)?.text ?? "").lazyCampaign as Lazy,
		rename: (from: string, to: string) => {
			const note = files.get(from);
			if (!note) throw new Error(`gone: ${from}`);
			files.delete(from);
			note.file.path = to;
			files.set(to, note);
		},
		remove: (path: string) => files.delete(path),
	};
}
