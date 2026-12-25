// The few runtime values the note-writing modules import from `obsidian`
// (aliased in vitest.config.ts). Not a mock of the API: anything that needs
// more than this belongs in a pure module, or gets checked in the app.

export class TFile {
	basename: string;
	constructor(public path: string) {
		this.basename = path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/, "");
	}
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
