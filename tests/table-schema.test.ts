import { describe, expect, it } from "vitest";
import { readTableFm, writeTableFm } from "../src/tables/table-schema";

describe("table codec", () => {
	it("reads an explicit tableId", () => {
		expect(readTableFm({ type: "table", tableId: "rumors-at-the-inn" })).toEqual({
			tableId: "rumors-at-the-inn",
		});
	});

	it("omits tableId when absent — the caller defaults it to the filename slug", () => {
		expect(readTableFm({ type: "table" })).toEqual({ tableId: undefined });
	});

	it("reads one of the five categories, however it is written", () => {
		const read = (category: unknown): unknown => readTableFm({ type: "table", category })?.category;
		expect(["monsters", " Places", "ITEMS"].map(read)).toEqual(["monsters", "places", "items"]);
		expect(["weather", "", 5, null, ["items"], undefined].map(read)).toEqual(Array(6).fill(undefined));
	});

	it("returns null for a non-object", () => {
		expect(readTableFm(null)).toBeNull();
		expect(readTableFm("nope")).toBeNull();
	});

	it("writes the canonical shape", () => {
		expect(writeTableFm({ tableId: "rumors-at-the-inn" })).toEqual({ type: "table", tableId: "rumors-at-the-inn", category: "" });
		expect(writeTableFm({ category: "items" })).toEqual({ type: "table", tableId: "", category: "items" });
	});
});
