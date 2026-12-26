import { MarkdownRenderer, Notice, type App, type Component } from "obsidian";
import { displayText } from "../sessions/link-list";
import { resolveLink } from "./note-link";

/**
 * Show Markdown from the note at `sourcePath` in `el`. The one way to do it:
 * Obsidian follows the links in its own note views only, so without this they
 * look like links and do nothing. `component` ends with the text it shows.
 */
export async function renderMarkdown(
	app: App,
	markdown: string,
	el: HTMLElement,
	sourcePath: string,
	component: Component
): Promise<void> {
	component.registerDomEvent(el, "click", (evt) => {
		const link = evt.targetNode?.instanceOf(Element) ? evt.targetNode.closest("a.internal-link") : null;
		const target = link?.getAttribute("data-href");
		if (!target) return;
		evt.preventDefault();
		// Obsidian would make the note. One slip in Run shouldn't.
		if (!target.startsWith("#") && !resolveLink(app, target, sourcePath)) {
			new Notice(`There is no note called "${displayText(target)}" yet.`);
			return;
		}
		void app.workspace.openLinkText(target, sourcePath, "tab");
	});
	await MarkdownRenderer.render(app, markdown, el, sourcePath, component);
}
