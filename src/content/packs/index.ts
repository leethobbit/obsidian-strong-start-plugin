// Pure — no `obsidian` import. The packs that come with the plugin
// (`tables/built-in-packs.ts`), in the order they are listed. Each is made of
// another publisher's game under a licence of its own: its notice has to be in
// README.md as well (`tests/built-in-packs.test.ts` checks that, and what is in
// the packs).

import type { BuiltInPack } from "../../tables/built-in-packs";
import { DND_2024 } from "./dnd-2024";
import { DRAW_STEEL } from "./draw-steel";

export const BUILT_IN_PACKS: readonly BuiltInPack[] = [DND_2024, DRAW_STEEL];
