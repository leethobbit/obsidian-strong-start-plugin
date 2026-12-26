import { Notice, setIcon } from "obsidian";
import { announce } from "../../../lib/announce";
import { newId } from "../../../lib/id";
import { resolveLink } from "../../../lib/note-link";
import { renderMarkdown } from "../../../lib/rendered-text";
import { sectionContent } from "../../../lib/sections";
import { parseTaskBulletSection } from "../../../sessions/bullet-list";
import { addScenes, autoCarryScenes, sceneCarryEnabled } from "../../../sessions/scene-carryover";
import { addSecret } from "../../../sessions/secrets-ops";
import { tokenizeWikilinks } from "../../../sessions/link-list";
import { hasText, openThreads, recapOf, type Thread, type ThreadGroup } from "../../../sessions/since-last-time";
import { renderCollapsibleSection, SectionState } from "../../panel-kit";
import type { SessionModel } from "../../../sessions/types";
import type { StepContext } from "../step-context";

/** Outside the step, so that they survive its redraws. */
const sectionState = new SectionState();
/** Sessions whose recap is shown in full. */
const wholeRecaps = new Set<string>();

/**
 * Below the characters in step 1: the previous session's recap, and what is
 * still open. One press makes a line a scene or a secret of this session.
 * Resolves when the recap is drawn.
 */
export async function renderSinceLastTime(container: HTMLElement, ctx: StepContext): Promise<void> {
	// What is open now says nothing about a session that has been played.
	if (ctx.session.status === "played") return;

	const { prior } = ctx;
	const settings = ctx.plugin.settings;
	const groups = openThreads({
		priorBody: ctx.priorBody,
		campaignBody: ctx.campaignBody,
		openQuests: (ctx.plugin.store?.questsOf(ctx.campaign.path) ?? []).filter((quest) => quest.status === "open"),
		withScenes: sceneCarryEnabled(settings) && !autoCarryScenes(settings),
	});
	if (!prior && groups.length === 0) return;

	let recapDrawn: Promise<void> | undefined;
	const title = prior ? "Since last time" : "Open quests and fronts";
	renderCollapsibleSection(container, ctx, sectionState, "since-last-time", title, (body) => {
		if (prior) recapDrawn = renderRecap(body, ctx, prior);
		for (const group of groups) renderGroup(body, ctx, group);
	});
	await recapDrawn;
}

async function renderRecap(container: HTMLElement, ctx: StepContext, prior: SessionModel): Promise<void> {
	container.createEl("h4", { cls: "strong-start-thread-heading", text: `Recap of session ${prior.session}` });
	const recap = recapOf(ctx.priorBody);
	if (recap.length === 0) {
		container.createEl("p", { cls: "strong-start-hint", text: "None was written. There is a field for it when you end a session." });
		return;
	}

	const recapEl = container.createDiv({ cls: "strong-start-last-recap" });
	const toggle = container.createEl("button", { cls: "strong-start-last-recap-toggle", attr: { type: "button", "data-key": "recap-toggle" } });
	const update = (): void => {
		const isWhole = wholeRecaps.has(prior.path);
		recapEl.toggleClass("is-whole", isWhole);
		toggle.setText(isWhole ? "Show less of the recap" : "Show the whole recap");
		toggle.toggleClass("is-hidden", !isWhole && recapEl.scrollHeight <= recapEl.clientHeight + 1);
	};
	ctx.registerDomEvent(toggle, "click", () => {
		if (!wholeRecaps.delete(prior.path)) wholeRecaps.add(prior.path);
		update();
	});
	// Whether it fits also changes with the width of the pane.
	const observer = new ResizeObserver(update);
	observer.observe(recapEl);
	ctx.scope.register(() => observer.disconnect());

	await renderMarkdown(ctx.app, recap, recapEl, prior.path, ctx.scope);
	update();
}

function renderGroup(container: HTMLElement, ctx: StepContext, group: ThreadGroup): void {
	const scenes = parseTaskBulletSection(sectionContent(ctx.body, "Scenes")).rows;
	const secrets = ctx.session.secrets.filter((secret) => !secret.archived);

	container.createEl("h4", { cls: "strong-start-thread-heading", text: group.label });
	const list = container.createEl("ul", { cls: "strong-start-thread-list" });
	for (const thread of group.threads) {
		const row = list.createEl("li", { cls: "strong-start-thread", attr: { "data-key": `thread-${thread.key}` } });
		renderText(row, ctx, thread);
		const buttons = row.createDiv({ cls: "strong-start-thread-buttons" });
		renderAddButton(buttons, ctx, thread, "scene", hasText(scenes, thread.text), () => addAsScene(ctx, thread));
		if (group.canBeSecret) {
			renderAddButton(buttons, ctx, thread, "secret", hasText(secrets, thread.text), () => addAsSecret(ctx, thread));
		}
	}
}

function renderText(row: HTMLElement, ctx: StepContext, thread: Thread): void {
	const textEl = row.createDiv({ cls: "strong-start-thread-text" });
	const addText = (text: string, path: string | undefined): void => {
		if (path === undefined) {
			textEl.appendText(text);
			return;
		}
		const link = textEl.createEl("a", { cls: "strong-start-session-link", text, attr: { href: "#" } });
		ctx.registerDomEvent(link, "click", (evt) => {
			evt.preventDefault();
			void ctx.openNote(path);
		});
	};
	if (thread.path !== undefined) addText(thread.text, thread.path);
	else {
		for (const { display, target } of tokenizeWikilinks(thread.text)) {
			addText(display, target === undefined ? undefined : resolveLink(ctx.app, target, ctx.session.path)?.path);
		}
	}
	if (thread.from) textEl.createSpan({ cls: "strong-start-thread-from", text: thread.from });
}

/** Stays where it is once the line has been added, but does nothing more: a
 * second click must not land on something else. */
function renderAddButton(
	container: HTMLElement,
	ctx: StepContext,
	thread: Thread,
	kind: "scene" | "secret",
	isThere: boolean,
	add: () => Promise<boolean>
): void {
	const shown = tokenizeWikilinks(thread.text).map((token) => token.display).join("");
	const button = container.createEl("button", {
		cls: "strong-start-thread-add",
		attr: {
			type: "button",
			"aria-label": isThere ? `“${shown}” is a ${kind}` : `Make “${shown}” a ${kind}`,
			"data-key": `thread-${kind}-${thread.key}`,
		},
	});
	setIcon(button.createSpan({ cls: "strong-start-thread-add-icon" }), isThere ? "check" : "plus");
	button.createSpan({ text: kind === "scene" ? "Scene" : "Secret" });
	if (isThere) {
		button.addClass("is-added");
		button.setAttribute("aria-disabled", "true");
		return;
	}
	// The button is replaced before the note is saved.
	const view = container.closest<HTMLElement>(".strong-start-view");
	ctx.registerDomEvent(button, "click", () => {
		void add().then((added) => {
			if (added && view) announce(view, `Added to the ${kind}s.`);
		});
	});
}

async function addAsScene(ctx: StepContext, { text, detail }: Thread): Promise<boolean> {
	const row = detail === undefined ? { text, done: false } : { text, done: false, detail };
	let isList = true;
	const saved = await ctx.editSection("Scenes", (section) => {
		const result = addScenes(section, [row]);
		isList = result !== null;
		return result && result.added > 0 ? result.section : null;
	});
	if (saved && !isList) new Notice("Scenes were edited outside the board. Open the note to fix them first.");
	return saved && isList;
}

async function addAsSecret(ctx: StepContext, { text }: Thread): Promise<boolean> {
	const id = newId("s");
	const saved = ctx.patchFrontmatter((fm) => {
		const isThere = hasText(fm.secrets.filter((secret) => !secret.archived), text);
		return isThere ? fm : { ...fm, secrets: addSecret(fm.secrets, id, text) };
	});
	ctx.requestRerender();
	await saved;
	ctx.requestSoftRefresh();
	return true;
}
