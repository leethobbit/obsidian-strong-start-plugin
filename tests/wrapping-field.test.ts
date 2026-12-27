import { describe, expect, it } from "vitest";
import { oneLine } from "../src/lib/wrapping-field";

describe("oneLine", () => {
	it("joins pasted lines with one space", () => {
		expect(oneLine("one\ntwo\r\n\r\n  three")).toBe("one two three");
	});

	it("leaves other text as it is", () => {
		expect(oneLine("one  two ")).toBe("one  two ");
		expect(oneLine("")).toBe("");
	});
});
