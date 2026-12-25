import { describe, expect, it } from "vitest";
import { selectSession } from "../src/sessions/session-select";

const s = (n: number) => ({ path: `Sessions/Session ${n}.md` });
const [one, two] = [s(1), s(2)];

describe("selectSession", () => {
	it("waits for a session that was just created instead of opening another one", () => {
		expect(selectSession([one], { created: two.path, remembered: two.path, current: one.path })).toEqual({ kind: "waiting" });
		expect(selectSession([], { created: one.path, remembered: one.path })).toEqual({ kind: "waiting" });
	});

	it("opens the created session once it is indexed, whatever was open before", () => {
		expect(selectSession([two, one], { created: two.path, remembered: two.path, current: one.path })).toEqual({
			kind: "open",
			session: two,
		});
	});

	it("stops waiting when the GM has picked another session since", () => {
		expect(selectSession([one], { created: two.path, remembered: one.path })).toEqual({ kind: "open", session: one });
	});

	it("follows the shared selection over the panel's own session", () => {
		expect(selectSession([two, one], { remembered: one.path, current: two.path })).toEqual({ kind: "open", session: one });
	});

	it("keeps the panel's session when the shared selection isn't in this campaign", () => {
		expect(selectSession([two, one], { remembered: "Other/Session 9.md", current: one.path })).toEqual({
			kind: "open",
			session: one,
		});
	});

	it("falls back to the newest session, and to none when there are none", () => {
		expect(selectSession([two, one], {})).toEqual({ kind: "open", session: two });
		expect(selectSession([], {})).toEqual({ kind: "none" });
	});
});
