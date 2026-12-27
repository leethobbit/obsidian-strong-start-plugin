/** What the words on a front mean, wherever someone may meet them first. */
export function renderFrontsHint(container: HTMLElement): void {
	container.createEl("p", {
		cls: "strong-start-hint",
		text: "A front is a villain or a danger with a goal of its own. Grim portents are the signs, one after another, that it's getting there. Doom is what happens if nobody stops it.",
	});
}
