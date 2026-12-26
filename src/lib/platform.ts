import { Platform, type App } from "obsidian";

/**
 * Phone-sized mobile viewport (as opposed to tablet or desktop). `app` is
 * accepted — unused today — for parity with other helpers here and in case a
 * future per-window check is needed; every call site should read `isPhone(this.app)`
 * rather than reaching for the `Platform` global directly.
 */
export function isPhone(_app: App): boolean {
	return Platform.isPhone;
}

/** A phone or a tablet. A folding phone turns from one into the other while the
 * app runs, so set up for both and let CSS (`body.is-phone`) show the right one. */
export function isMobile(_app: App): boolean {
	return Platform.isMobile;
}
