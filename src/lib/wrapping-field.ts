// A field for one line of text that shows all of it, on as many lines of the
// screen as that takes. No `obsidian` import. A text area doesn't grow with its
// text by itself in every web view Obsidian runs in, so it shares a grid cell
// with a hidden copy of the text (`styles.css`), which sets the height.

const WRAPPER_CLASS = "strong-start-wrapping-field";

export interface WrappingFieldOptions {
	cls: string;
	value?: string;
	attr: Record<string, string>;
	registerDomEvent: <K extends keyof HTMLElementEventMap>(
		el: HTMLElement,
		type: K,
		cb: (evt: HTMLElementEventMap[K]) => void
	) => void;
	/** Instead of a line break, which the text can't have. */
	onEnter: () => void;
}

export function createWrappingField(container: HTMLElement, options: WrappingFieldOptions): HTMLTextAreaElement {
	const { cls, value = "", attr, registerDomEvent, onEnter } = options;
	const field = container.createDiv({ cls: WRAPPER_CLASS }).createEl("textarea", { cls, attr: { rows: "1", ...attr } });
	setFieldText(field, value);

	registerDomEvent(field, "input", () => {
		const height = field.offsetHeight;
		fitToText(field);
		// The browser has scrolled to the caret already, but to where it was in the lower field.
		const atEnd = field.selectionEnd === field.value.length;
		if (atEnd && field.offsetHeight > height) showEnd(field);
	});
	registerDomEvent(field, "keydown", (evt) => {
		if (evt.isComposing || evt.key !== "Enter") return; // Enter can confirm an IME candidate
		evt.preventDefault();
		if (!evt.repeat) onEnter();
	});
	// The keyboard of a phone doesn't always say which key it was.
	registerDomEvent(field, "beforeinput", (evt) => {
		if (evt.inputType !== "insertLineBreak" && evt.inputType !== "insertParagraph") return;
		evt.preventDefault();
		onEnter();
	});
	return field;
}

/** For text that isn't typed: setting `value` alone leaves the height as it was. */
export function setFieldText(field: HTMLInputElement | HTMLTextAreaElement, text: string): void {
	field.value = text;
	fitToText(field);
}

function fitToText(field: HTMLInputElement | HTMLTextAreaElement): void {
	const wrapper = field.parentElement;
	if (wrapper?.hasClass(WRAPPER_CLASS)) wrapper.setAttribute("data-text", field.value || field.placeholder);
}

/** Not with `scrollIntoView`: if the start of a long text is out of sight, that
 * would show it again, and move the page under what is being typed. */
function showEnd(field: HTMLElement): void {
	let page = field.parentElement;
	while (page && !(page.scrollHeight > page.clientHeight && /auto|scroll/.test(getComputedStyle(page).overflowY))) {
		page = page.parentElement;
	}
	if (!page) return;
	const below = field.getBoundingClientRect().bottom - page.getBoundingClientRect().bottom;
	if (below > 0) page.scrollTop += Math.ceil(below);
}

/** The text of the field, for the note. Pasted text can have several lines, and
 * they stay in the field until it is redrawn: changing its `value` would break
 * the browser's undo. */
export function fieldLine(field: HTMLTextAreaElement): string {
	return oneLine(field.value);
}

export function oneLine(text: string): string {
	return text.replace(/^[\r\n]+|[\r\n]+$/g, "").replace(/\s*[\r\n]+\s*/g, " ");
}
