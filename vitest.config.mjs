import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Node environment, no Obsidian runtime. Keep testable logic free of `obsidian`
// imports by design instead of mocking the API. The one exception is the code
// that saves notes (lib/frontmatter, lib/note-sections, *-files.ts): it runs
// against tests/support/fake-vault.ts, with tests/support/obsidian.ts standing
// in for the few values it imports.
export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    alias: { obsidian: fileURLToPath(new URL("./tests/support/obsidian.ts", import.meta.url)) },
  },
});
