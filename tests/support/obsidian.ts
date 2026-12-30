// The few runtime values the note-writing modules import from `obsidian`
// (aliased in vitest.config.ts). Not a mock of the API: anything that needs
// more than this belongs in a pure module, or gets checked in the app.

export class TFile {
	stat = { mtime: 0 };
	constructor(public path: string) {}
	get basename(): string {
		return this.path.slice(this.path.lastIndexOf("/") + 1).replace(/\.md$/, "");
	}
	get parent(): FakeFolder {
		return folderAt(this.path.slice(0, Math.max(0, this.path.lastIndexOf("/"))));
	}
}

export interface FakeFolder {
	path: string;
	name: string;
	parent: FakeFolder | null;
}

function folderAt(path: string): FakeFolder {
	const at = path.lastIndexOf("/");
	return { path, name: path.slice(at + 1), parent: path.length > 0 ? folderAt(path.slice(0, Math.max(0, at))) : null };
}

/** Enough for the campaign store: it only listens. */
export class Component {
	registerEvent(): void {}
	register(): void {}
}

/** Never drawn: tests call what its buttons call. */
export class Modal {
	static opened: Modal | null = null;
	readonly scope = { register: (): void => {} };
	constructor(readonly app: unknown) {}
	open(): void {
		Modal.opened = this;
	}
	close(): void {}
}

export class FuzzySuggestModal extends Modal {
	setPlaceholder(): void {}
}

/** Every message shown, oldest first. */
export const notices: string[] = [];

export class Notice {
	constructor(message: string) {
		notices.push(message);
	}
}

export function normalizePath(path: string): string {
	return path.replace(/\/+/g, "/").replace(/^\/|\/$/g, "");
}

// Notes in the tests keep their frontmatter as JSON, which is also valid YAML.
export function getFrontMatterInfo(content: string): { exists: boolean; frontmatter: string } {
	const match = /^---\n([\s\S]*?)\n---\n/.exec(content);
	return { exists: match !== null, frontmatter: match?.[1] ?? "" };
}

export const parseYaml = (yaml: string): unknown => JSON.parse(yaml);

export const stringifyYaml = (value: unknown): string => `${JSON.stringify(value)}\n`;
