import { Notice, setIcon } from "obsidian";
import { announce } from "../../../lib/announce";
import { newId } from "../../../lib/id";
import { resolveLink } from "../../../lib/note-link";
import { codeBlocksDrawn, renderMarkdown } from "../../../lib/rendered-text";
import { sectionContent } from "../../../lib/sections";
import { parseTaskBulletSection } from "../../../sessions/bullet-list";
import { addReward, parseRewards } from "../../../sessions/rewards";
import { addScenes, autoCarryScenes, sceneCarryEnabled } from "../../../sessions/scene-carryover";
import { addSecret } from "../../../sessions/secrets-ops";
import { shownText, tokenizeWikilinks } from "../../../sessions/link-list";
import { isMadeFrom, openThreads, recapOf, type Thread, type ThreadGroup, type ThreadKind } from "../../../sessions/since-last-time";
import { renderCollapsibleSection, SectionState } from "../../panel-kit";
import type { SessionModel } from "../../../sessions/types";
import type { OtherNotes, StepContext } from "../step-context";

/** Outside the step, so that they survive its redraws. */
const sectionState = new SectionState();
/** Sessions whose recap is shown in full. */
const wholeRecaps = new Set<string>();

/**
 * Below the characters in step 1: the previous session's recap, and what is
 * still open. One press makes a line a scene, a secret or a reward of this session.
 * Resolves when the recap is drawn.
 */
export async function renderSinceLastTime(container: HTMLElement, ctx: StepContext): Promise<void> {
	// What is open now says nothing about a session that has been played.
	if (ctx.session.status === "played") return;

	const { prior, otherNotes: notes } = ctx;
	if (!notes) return;
	const settings = ctx.plugin.settings;
	const groups = openThreads({
		priorBody: notes.prior ?? "",
		campaignBody: notes.campaign ?? "",
		openQuests: (ctx.plugin.store?.questsOf(ctx.campaign.path) ?? []).filter((quest) => quest.status === "open"),
		withScenes: sceneCarryEnabled(settings) && !autoCarryScenes(settings),
	});
	if (!prior && groups.length === 0) return;

	let recapDrawn: Promise<void> | undefined;
	const title = prior ? "Since last time" : "Open quests and fronts";
	renderCollapsibleSection(container, ctx, sectionState, "since-last-time", title, (body) => {
		if (prior) recapDrawn = renderRecap(body, ctx, prior, notes);
		const hasLinks = groups.some((group) => group.threads.some((thread) => thread.path === undefined && thread.text.includes("[[")));
		const own = hasLinks ? ctx.plugin.store?.notesOf(ctx.campaign.path) : [];
		for (const group of groups) renderGroup(body, ctx, group, own);
		if (notes.campaign === null) {
			body.createEl("p", { cls: "strong-start-hint", text: "The campaign's note couldn't be read, so its fronts are missing here." });
		}
	});
	await recapDrawn;
}

async function renderRecap(container: HTMLElement, ctx: StepContext, prior: SessionModel, notes: OtherNotes): Promise<void> {
	container.createEl("h4", { cls: "strong-start-thread-heading", text: `Recap of session ${prior.session}` });
	if (notes.prior === null) {
		container.createEl("p", { cls: "strong-start-hint", text: "The note of that session couldn't be read." });
		return;
	}
	const recap = recapOf(notes.prior);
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
	// Only the focus can scroll the short version: it went to a link below the
	// fold. The text would stay like that, without its beginning.
	ctx.registerDomEvent(recapEl, "scroll", () => {
		if (recapEl.scrollTop === 0 || wholeRecaps.has(prior.path)) return;
		wholeRecaps.add(prior.path);
		update();
		recapEl.doc.activeElement?.scrollIntoView({ block: "nearest" });
	});
	// Whether it fits also changes with the width of the pane.
	const observer = new ResizeObserver(update);
	observer.observe(recapEl);
	ctx.scope.register(() => observer.disconnect());

	await renderMarkdown(ctx.app, recap, recapEl, prior.path, ctx.scope);
	update();
	await codeBlocksDrawn(recapEl, ctx.scope);
}

type CampaignNotes = ReadonlyArray<{ name: string; path: string }>;

function renderGroup(container: HTMLElement, ctx: StepContext, group: ThreadGroup, own?: CampaignNotes): void {
	const rowsOf: Record<ThreadKind, ReadonlyArray<{ text: string; detail?: string }>> = {
		scene: parseTaskBulletSection(sectionContent(ctx.body, "Scenes")).rows,
		secret: ctx.session.secrets.filter((secret) => !secret.archived),
		reward: parseRewards(sectionContent(ctx.body, "Rewards")).rows,
	};

	container.createEl("h4", { cls: "strong-start-thread-heading", text: group.label });
	const list = container.createEl("ul", { cls: "strong-start-thread-list" });
	for (const thread of group.threads) {
		const row = list.createEl("li", { cls: "strong-start-thread", attr: { "data-key": `thread-${thread.key}` } });
		renderText(row, ctx, thread, own);
		const buttons = row.createDiv({ cls: "strong-start-thread-buttons" });
		for (const kind of group.canBe) {
			renderAddButton(buttons, ctx, thread, kind, rowsOf[kind].some((there) => isMadeFrom(thread, kind, there)));
		}
	}
}

function renderText(row: HTMLElement, ctx: StepContext, thread: Thread, own?: CampaignNotes): void {
	const textEl = row.createDiv({ cls: "strong-start-thread-text" });
	const addText = (text: string, path: string | undefined): void => {
		if (path === undefined) {
			textEl.appendText(text);
			return;
		}
		const link = textEl.createEl("a", { cls: "strong-start-session-link", text, attr: { href: "#" } });
		// In the middle of a sentence it can't be as tall as a button.
		link.toggleClass("is-whole-line", text === shownLine(thread));
		ctx.registerDomEvent(link, "click", (evt) => {
			evt.preventDefault();
			void ctx.openNote(path);
		});
	};
	if (thread.path !== undefined) addText(thread.text, thread.path);
	else {
		for (const { display, target } of tokenizeWikilinks(thread.text)) {
			addText(display, target === undefined ? undefined : resolveLink(ctx.app, target, ctx.session.path, own)?.path);
		}
	}
	if (thread.from) textEl.createSpan({ cls: "strong-start-thread-from", text: thread.from });
}

/** The line as it reads. The text of one with a note is that note's name. */
function shownLine(thread: Thread): string {
	return thread.path === undefined ? shownText(thread.text) : thread.text;
}

const KIND_LABELS: Record<ThreadKind, string> = { scene: "Scene", secret: "Secret", reward: "Reward" };

/** Stays where it is once the line has been added, but does nothing more: a
 * second click must not land on something else. */
function renderAddButton(
	container: HTMLElement,
	ctx: StepContext,
	thread: Thread,
	kind: ThreadKind,
	isThere: boolean
): void {
	const shown = shownLine(thread);
	const button = container.createEl("button", {
		cls: "strong-start-thread-add",
		attr: {
			type: "button",
			"aria-label": isThere ? `“${shown}” is a ${kind}` : `Make “${shown}” a ${kind}`,
			"data-key": `thread-${kind}-${thread.key}`,
		},
	});
	setIcon(button.createSpan({ cls: "strong-start-thread-add-icon" }), isThere ? "check" : "plus");
	button.createSpan({ text: KIND_LABELS[kind] });
	if (isThere) {
		button.addClass("is-added");
		button.setAttribute("aria-disabled", "true");
		return;
	}
	// The button is replaced before the note is saved.
	const view = container.closest<HTMLElement>(".strong-start-view");
	ctx.registerDomEvent(button, "click", () => {
		void ADD[kind](ctx, thread).then((added) => {
			if (added && view) announce(view, `Added to the ${kind}s.`);
		});
	});
}

const ADD: Record<ThreadKind, (ctx: StepContext, thread: Thread) => Promise<boolean>> = {
	scene: addAsScene,
	secret: addAsSecret,
	reward: addAsReward,
};

async function addAsScene(ctx: StepContext, thread: Thread): Promise<boolean> {
	const { text, detail } = thread;
	const row = detail === undefined ? { text, done: false } : { text, done: false, detail };
	return addTo(ctx, "Scenes", (section) => addScenes(section, [row], (there) => isMadeFrom(thread, "scene", there)));
}

async function addAsReward(ctx: StepContext, thread: Thread): Promise<boolean> {
	const { text, detail } = thread;
	const reward = detail === undefined ? { text } : { text, detail };
	return addTo(ctx, "Rewards", (section) => addReward(section, reward, (there) => isMadeFrom(thread, "reward", there)));
}

async function addTo(
	ctx: StepContext,
	heading: "Scenes" | "Rewards",
	add: (section: string) => { section: string; added: number } | null
): Promise<boolean> {
	let isList = true;
	const saved = await ctx.editSection(heading, (section) => {
		const result = add(section);
		isList = result !== null;
		return result && result.added > 0 ? result.section : null;
	});
	if (saved && !isList) new Notice(`${heading} were edited outside the board. Open the note to fix them first.`);
	return saved && isList;
}

async function addAsSecret(ctx: StepContext, thread: Thread): Promise<boolean> {
	const id = newId("s");
	const saved = ctx.patchFrontmatter((fm) => {
		const isThere = fm.secrets.some((secret) => !secret.archived && isMadeFrom(thread, "secret", secret));
		return isThere ? fm : { ...fm, secrets: addSecret(fm.secrets, id, thread.text) };
	});
	ctx.requestRerender();
	const isSaved = await saved;
	ctx.requestSoftRefresh();
	return isSaved;
}
