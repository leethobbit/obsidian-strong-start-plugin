/** Have a screen reader say `text`, for a result that only appears on screen.
 * `from` is any element of the view it appears in; the view holds the region
 * this is written to (`lazy-view.ts`). */
export function announce(from: HTMLElement, text: string): void {
	const region = from.closest(".strong-start-view")?.querySelector<HTMLElement>(".strong-start-announcer");
	if (!region) return;
	// A new element each time: rolling a 7 twice says it twice.
	region.empty();
	region.createDiv({ text });
}
