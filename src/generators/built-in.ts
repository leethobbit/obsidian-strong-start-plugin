// Pure — no `obsidian` import. The generators that come with the plugin. Each
// puts tables of the resource document together the way the document says to
// (`src/content/`).

import { forName, nameOf, type Generator } from "./types";

export const NPC: Generator = {
	id: "npc",
	label: "NPC",
	icon: "user-round",
	source: "core",
	makes: "npc",
	// The document has no table for what an NPC is after: worldview is the closest.
	lines: [
		{ label: "Name", text: "{{npc-names}}", isName: true },
		{ label: "Ancestry", text: "{{npc-ancestry}}" },
		{ label: "Profession", text: "{{npc-profession}}" },
		{ label: "Appearance & mannerism", text: "{{npc-appearance-mannerisms}}" },
		{ label: "Worldview", text: "{{npc-worldview}}" },
		{ label: "Connection to the party", text: "{{connections-character}}" },
	],
	title: () => "Generated NPC",
};

export const TREASURE: Generator = {
	id: "treasure",
	label: "Treasure",
	icon: "gem",
	source: "core",
	makes: "treasure",
	lines: [
		{ label: "Treasure", text: "{{core-treasure}}" },
		{ label: "Magical item", text: "{{treasure-magical}}" },
		{ label: "Condition", text: "{{core-condition}}" },
		{ label: "Description", text: "{{core-description}}" },
		{ label: "Origin", text: "{{core-origin}}" },
	],
	title: () => "Generated treasure",
};

const QUEST: Generator = {
	id: "quest",
	label: "Quest",
	icon: "scroll",
	source: "core",
	makes: "quest",
	lines: [
		{ label: "Quest template", text: "{{quest-templates}}", isName: true },
		{ label: "Location", text: "{{core-location}}" },
		{ label: "Monsters involved", text: "{{core-dungeon-monster}}" },
		{ label: "Town backdrop", text: "{{town-events-mundane}}" },
	],
	// A template is written "Name — description".
	title: (lines) => `Quest: ${(nameOf(lines) ?? "").split(" — ")[0]}`,
};

const TRAP: Generator = {
	id: "trap",
	label: "Trap",
	icon: "triangle-alert",
	source: "core",
	makes: "location",
	lines: [
		{ label: "Flavor", text: "{{trap-flavor}}" },
		{ label: "Type", text: "{{trap-type}}" },
		{ label: "Trigger", text: "{{trap-trigger}}" },
	],
	title: ([flavor, type]) => `Trap: ${`${forName(flavor)} ${forName(type)}`.trim()}`,
};

export const MONUMENT: Generator = {
	id: "monument",
	label: "Monument",
	icon: "landmark",
	source: "core",
	makes: "location",
	lines: [
		{ label: "Monument", text: "{{monument-structure}}", isName: true },
		{ label: "Origin", text: "{{monument-origin}}" },
		{ label: "Condition", text: "{{monument-condition}}" },
		{ label: "Unusual effect", text: "{{monument-effect}}" },
	],
	title: (lines) => `Monument: ${nameOf(lines) ?? ""}`,
};

export const GENERATORS: readonly Generator[] = [NPC, TREASURE, QUEST, TRAP, MONUMENT];
