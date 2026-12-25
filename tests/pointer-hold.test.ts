import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PointerHold } from "../src/lib/pointer-hold";

/** An element in a document, as far as PointerHold can tell. */
function setup() {
	const doc = Object.assign(new EventTarget(), { defaultView: globalThis });
	const el = Object.assign(new EventTarget(), { ownerDocument: doc });
	const hold = new PointerHold();
	const detach = hold.attach(el as unknown as HTMLElement);
	return {
		hold,
		detach,
		down: () => el.dispatchEvent(new Event("pointerdown")),
		up: (type = "pointerup") => doc.dispatchEvent(new Event(type)),
	};
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("PointerHold", () => {
	it("runs at once while nothing is pressed", () => {
		const { hold } = setup();
		const run = vi.fn();
		hold.whenFree(run);
		expect(run).toHaveBeenCalledOnce();
	});

	it("waits for the release, and for the click that follows it", () => {
		const { hold, down, up } = setup();
		const order: string[] = [];
		down();
		hold.whenFree(() => order.push("redraw"));
		up();
		order.push("click"); // the browser sends it right after the release
		vi.runAllTimers();
		expect(order).toEqual(["click", "redraw"]);
		expect(hold.held).toBe(false);
	});

	it("lets go on a cancelled press, and by itself if the release goes missing", () => {
		const { hold, down, up } = setup();
		const run = vi.fn();
		down();
		hold.whenFree(run);
		up("pointercancel");
		vi.advanceTimersByTime(1);
		expect(run).toHaveBeenCalledTimes(1);

		down();
		hold.whenFree(run);
		vi.advanceTimersByTime(2999);
		expect(run).toHaveBeenCalledTimes(1);
		vi.advanceTimersByTime(1);
		expect(run).toHaveBeenCalledTimes(2);
	});

	it("settle says whether there was anything to wait for", async () => {
		const { hold, down, up } = setup();
		expect(await hold.settle()).toBe(false);
		down();
		const settled = hold.settle();
		up();
		vi.runAllTimers();
		expect(await settled).toBe(true);
	});

	it("stops when detached", () => {
		const { hold, detach, down } = setup();
		down();
		detach();
		expect(hold.held).toBe(false);
		down();
		expect(hold.held).toBe(false);
		expect(vi.getTimerCount()).toBe(0);
	});
});
