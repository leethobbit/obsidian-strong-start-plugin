import { describe, expect, it } from "vitest";
import { createNextSession, patchSecretFrom, patchSecretIn, patchSession } from "../src/sessions/session-files";
import { archiveLaterCopy, revealSecret, unrevealSecret } from "../src/sessions/secrets-ops";
import { readSessionFm } from "../src/sessions/session-schema";
import type { SessionModel } from "../src/sessions/types";
import { isSelfWrite } from "../src/lib/self-write";
import { sectionContent } from "../src/lib/sections";
import { DEFAULT_SETTINGS } from "../src/settings/settings";
import type { CampaignModel } from "../src/campaigns/types";
import type { CampaignStore } from "../src/campaigns/campaign-store";
import { fakeVault } from "./support/fake-vault";

const S = (n: number) => `Sessions/${n}.md`;

/** One session per entry, numbered from 1, holding those secret rows. */
function campaign(...secrets: Array<Array<Record<string, unknown>>>) {
	const notes = Object.fromEntries(
		secrets.map((rows, i) => [S(i + 1), { lazy: { type: "session", campaign: "[[Camp]]", session: i + 1, secrets: rows } }])
	);
	const vault = fakeVault(notes);
	const sessions = (): SessionModel[] =>
		secrets.map((_, i) => ({ ...readSessionFm(vault.lazy(S(i + 1)))!, path: S(i + 1) }));
	const row = (n: number) => (vault.lazy(S(n)).secrets as Array<Record<string, unknown>>).find((secret) => secret.id === "s-1");
	return { vault, sessions, row };
}

const secret = (extra: Record<string, unknown> = {}) => ({ id: "s-1", text: "The mayor is a doppelganger", ...extra });

describe("createNextSession", () => {
	const scenes = (list: string) => `## Strong start\n\n## Scenes\n${list}\n\n## Rewards\n\n- A ring\n`;
	const setup = () => {
		const session = (n: number) => ({ type: "session", campaign: "[[Camp]]", session: n });
		const vault = fakeVault({
			[S(1)]: { lazy: session(1), body: scenes("- [ ] Too old to carry") },
			[S(2)]: { lazy: session(2), body: scenes("- [x] Played\n- [ ] The bridge\n    Troll wants a toll") },
		});
		const store = { sessionsOf: () => [2, 1].map((n) => ({ ...readSessionFm(vault.lazy(S(n)))!, path: S(n) })) };
		const create = (carryScenes: boolean) =>
			createNextSession(
				vault.app,
				{ ...DEFAULT_SETTINGS, carryScenes },
				{ path: "Camp.md", name: "Camp" } as CampaignModel,
				store as unknown as CampaignStore
			);
		return { vault, create };
	};

	it("starts with the latest session's unplayed scenes, in the same write as the rest of the note", async () => {
		const { vault, create } = setup();
		const { path } = await create(true);
		expect(vault.state.writes).toBe(1);
		expect(sectionContent(vault.body(path), "Scenes")).toBe("- [ ] The bridge\n    Troll wants a toll");
		expect(sectionContent(vault.body(path), "Rewards")).toBe("");
		expect(vault.lazy(path)).toMatchObject({ type: "session", session: 3 });
	});

	it("carries no scenes unless that is switched on", async () => {
		const { vault, create } = setup();
		const { path } = await create(false);
		expect(sectionContent(vault.body(path), "Scenes")).toBe("");
	});
});

describe("patchSession", () => {
	it("changes the note as it is, not a model read earlier, and is marked as our own write", async () => {
		const { vault } = campaign([secret()]);
		vault.lazy(S(1));
		await patchSession(vault.app, S(1), (fm) => ({ ...fm, npcs: ["Ann"] }));
		const now = await patchSession(vault.app, S(1), (fm) => ({ ...fm, stepsDone: ["npcs"] }));
		expect(now.npcs).toEqual(["Ann"]);
		expect(vault.lazy(S(1))).toMatchObject({ npcs: ["Ann"], stepsDone: ["npcs"], secrets: [secret()] });
		expect(isSelfWrite(S(1))).toBe(true);
	});
});

describe("patchSecretFrom", () => {
	it("reveals a secret in this session and the later ones, not the earlier ones", async () => {
		const { vault, sessions, row } = campaign([secret()], [secret()], [], [secret({ text: "Reworded" })]);
		const changed = await patchSecretFrom(vault.app, sessions(), S(2), "s-1", revealSecret);
		expect(changed.sort()).toEqual([S(2), S(4)]);
		expect(row(1)).toEqual(secret());
		expect(row(2)).toEqual(secret({ revealed: true }));
		expect(row(4)).toEqual(secret({ text: "Reworded", revealed: true }));
	});

	it("reports only the sessions it changed, so undo leaves the others alone", async () => {
		const { vault, sessions, row } = campaign([secret()], [secret({ revealed: true, note: "the ring" })]);
		const changed = await patchSecretFrom(vault.app, sessions(), S(1), "s-1", revealSecret);
		expect(changed).toEqual([S(1)]);
		await patchSecretIn(vault.app, changed, "s-1", unrevealSecret);
		expect(row(1)).toEqual(secret());
		expect(row(2)).toEqual(secret({ revealed: true, note: "the ring" }));
	});

	it("retires later copies, except one the players already learned", async () => {
		const { vault, sessions, row } = campaign([secret()], [secret()], [secret({ revealed: true })]);
		await patchSecretFrom(vault.app, sessions(), S(1), "s-1", archiveLaterCopy);
		expect(row(2)?.archived).toBe(true);
		expect(row(3)?.archived).toBeUndefined();
	});

	it("leaves the session on screen unchanged when a later one can't be written", async () => {
		const { vault, sessions, row } = campaign([secret()], [secret()]);
		const known = sessions();
		vault.remove(S(2));
		await expect(patchSecretFrom(vault.app, known, S(1), "s-1", revealSecret)).rejects.toThrow("Note not found");
		expect(row(1)).toEqual(secret());
	});

	it("still tells what it changed before it failed, so undo after a second try covers both", async () => {
		const { vault, sessions, row } = campaign([secret()], [secret()]);
		const known = sessions();
		const changed: string[] = [];
		vault.state.failFor = S(1);
		await expect(patchSecretFrom(vault.app, known, S(1), "s-1", revealSecret, changed)).rejects.toThrow("locked");
		expect(changed).toEqual([S(2)]);

		vault.state.failFor = null;
		expect(await patchSecretFrom(vault.app, known, S(1), "s-1", revealSecret, changed)).toEqual([S(2), S(1)]);
		await patchSecretIn(vault.app, changed, "s-1", unrevealSecret);
		expect([row(1), row(2)]).toEqual([secret(), secret()]);
	});
});
