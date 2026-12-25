// Pure — no `obsidian` import. Which session a panel should show.

export type SessionSelection<S> = { kind: "open"; session: S } | { kind: "waiting" } | { kind: "none" };

export interface SessionSelectionHints {
	/** The selection every panel shares (`plugin.ui.lastSessionPath`). */
	remembered?: string;
	/** A session note created moments ago. While it is the shared selection but
	 * the store hasn't indexed it yet, the answer is "waiting" — never some
	 * other session, which would send the GM's prep into the wrong note. */
	created?: string;
	/** The session this panel already has open. */
	current?: string;
}

/** `sessions` is one campaign's, newest first. */
export function selectSession<S extends { path: string }>(
	sessions: readonly S[],
	hints: SessionSelectionHints
): SessionSelection<S> {
	const find = (path: string | undefined): S | undefined => sessions.find((s) => s.path === path);
	const session = find(hints.remembered);
	if (!session && hints.created !== undefined && hints.created === hints.remembered) return { kind: "waiting" };
	return openOrNone(session ?? find(hints.current) ?? sessions[0]);
}

function openOrNone<S>(session: S | undefined): SessionSelection<S> {
	return session ? { kind: "open", session } : { kind: "none" };
}
