import { MarkdownRenderer, Notice, type App, type Component } from "obsidian";
import { linkTargets } from "../sessions/link-list";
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
	const follow = (evt: MouseEvent): void => {
		// An embedded note follows its links itself. (`auxclick` is any button
		// but the first.)
		if (evt.defaultPrevented || evt.button > 1) return;
		const link = evt.targetNode?.instanceOf(Element) ? evt.targetNode.closest("a.internal-link") : null;
		const target = link?.getAttribute("data-href");
		if (!target) return;
		evt.preventDefault();
		// Obsidian would make the note. One slip in Run shouldn't.
		if (!target.startsWith("#") && !resolveLink(app, target, sourcePath)) {
			new Notice(`There is no note called "${linkTargets(target).at(-1)}" yet.`);
			return;
		}
		void app.workspace.openLinkText(target, sourcePath, "tab");
	};
	component.registerDomEvent(el, "click", follow);
	component.registerDomEvent(el, "auxclick", follow);
	// The line break: Obsidian would take a text that starts with "---" for a
	// note with properties, and hide what is above the next "---".
	await MarkdownRenderer.render(app, `\n${markdown}`, el, sourcePath, component);
}

/** How long to wait for a code block that stays empty. */
const LATE_BLOCK_MS = 2000;

/**
 * Resolves when other plugins have filled their code blocks in `el`, a stat
 * block for one. That can be a while after `renderMarkdown`. A redraw that has
 * to find its place in the text again (`preserveFocus`) waits for this.
 */
export function codeBlocksDrawn(el: HTMLElement, component: Component): Promise<void> {
	// One in something folded up has no height either.
	const isWaiting = (): boolean =>
		Array.from(el.querySelectorAll<HTMLElement>("[class*='block-language-']")).some(
			(block) => block.offsetParent !== null && block.offsetHeight === 0
		);
	if (!isWaiting()) return Promise.resolve();
	return new Promise((resolve) => {
		const done = (): void => {
			observer.disconnect();
			window.clearTimeout(limit);
			resolve();
		};
		const observer = new MutationObserver(() => {
			if (!isWaiting()) done();
		});
		observer.observe(el, { childList: true, subtree: true });
		const limit = window.setTimeout(done, LATE_BLOCK_MS);
		component.register(done);
	});
}
