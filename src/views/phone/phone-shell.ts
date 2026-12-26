// Obsidian glue — phone chrome for the host view (docs/plan.md M12): the
// bottom tab bar that replaces the desktop icon rail on phones. Mounted once
// as a sibling AFTER the host body (last child of main), so the body's
// per-render `empty()` never tears the bar down and a tab tap can't be
// swallowed by an in-flight rebuild. It owns only the bar; all content lives
// in the view's normal render path.

import { buildBottomBar, phoneTabForMode, type BottomBarHandlers } from "./phone-tabs";
import { markChosen } from "../panel-kit";
import type { NavMode } from "../nav-model";

/** Leaves a little room above Obsidian's toolbar. */
const NAVBAR_GAP = 4;

/** How far the bar has to move up from the bottom of its column. Worked out
 * from the column, never from the bar: a lift that depends on where the last
 * one put the bar can grow with every call. */
export function navbarLift(columnBottom: number, navbar: { top: number; height: number }): number {
	if (navbar.height === 0) return 0; // hidden
	const overlap = columnBottom - navbar.top;
	return overlap > 0 ? Math.round(overlap + NAVBAR_GAP) : 0;
}

export class PhoneShell {
	private bar: HTMLElement | null = null;
	private navbar: HTMLElement | null = null;
	private observer: ResizeObserver | null = null;

	/** Build the bottom bar into `parent` (the host main, after the body). */
	mount(parent: HTMLElement, handlers: BottomBarHandlers): void {
		this.bar = buildBottomBar(parent, handlers);
	}

	/** Reflect the active destination as the highlighted tab — class-toggle
	 * only, no rebuild. */
	setActive(mode: NavMode): void {
		if (!this.bar) return;
		const active = phoneTabForMode(mode);
		this.bar.querySelectorAll<HTMLElement>(".strong-start-bottombar-tab").forEach((el) => {
			markChosen(el, el.dataset.tab === active);
		});
	}

	/** Obsidian's own toolbar floats over the bottom of the app, so lift the
	 * bar to sit right above it. */
	alignAboveNavbar(): void {
		const bar = this.bar;
		const column = bar?.parentElement;
		if (!bar || !column) return;

		const navbar = bar.ownerDocument.querySelector<HTMLElement>(".mobile-navbar");
		if (navbar && navbar !== this.navbar) {
			// It can come after us, and be switched to another style.
			this.destroy();
			this.navbar = navbar;
			this.observer = new ResizeObserver(() => this.alignAboveNavbar());
			this.observer.observe(navbar);
			navbar.addEventListener("transitionend", this.onNavbarMoved);
		}

		const lift = navbar ? navbarLift(column.getBoundingClientRect().bottom, layoutBox(navbar)) : 0;
		column.setCssProps({ "--strong-start-navbar-lift": `${lift}px` });
	}

	/** It slides back up when the keyboard closes, after everything else that
	 * would tell us. */
	private readonly onNavbarMoved = (evt: TransitionEvent): void => {
		if (evt.target === this.navbar) this.alignAboveNavbar();
	};

	/** Stop watching the toolbar. */
	destroy(): void {
		this.observer?.disconnect();
		this.navbar?.removeEventListener("transitionend", this.onNavbarMoved);
	}
}

/** Where the toolbar belongs. "Full screen" slides it out of view with a
 * transform while a note is scrolled; it comes back with the next touch. */
function layoutBox(navbar: HTMLElement): { top: number; height: number } {
	const { top, height } = navbar.getBoundingClientRect();
	const { transform } = getComputedStyle(navbar);
	return { top: top - (transform === "none" ? 0 : new DOMMatrix(transform).m42), height };
}
