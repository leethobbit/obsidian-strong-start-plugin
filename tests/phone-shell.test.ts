import { describe, expect, it } from "vitest";
import { navbarLift } from "../src/views/phone/phone-shell";

describe("navbarLift", () => {
	it("puts the bar right above a toolbar that covers the end of the column", () => {
		expect(navbarLift(844, { top: 780, height: 48 })).toBe(68);
	});

	it("leaves the bar alone when the toolbar is below the column", () => {
		expect(navbarLift(780, { top: 780, height: 48 })).toBe(0);
		expect(navbarLift(700, { top: 780, height: 48 })).toBe(0);
	});

	it("leaves the bar alone when there is no toolbar on screen", () => {
		expect(navbarLift(844, { top: 0, height: 0 })).toBe(0);
	});
});
