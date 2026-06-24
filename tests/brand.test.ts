import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import {
  CLI_NAME,
  LEGACY_STATE_DIR_NAME,
  PRODUCT_NAME,
  STATE_DIR_NAME
} from "../src/brand.js";

describe("Nullrite brand", () => {
  test("uses one canonical product, CLI, and state directory name", () => {
    expect(PRODUCT_NAME).toBe("Nullrite");
    expect(CLI_NAME).toBe("nullrite");
    expect(STATE_DIR_NAME).toBe(".nullrite");
    expect(LEGACY_STATE_DIR_NAME).toBe(".agent-runtime");
  });

  test("publishes the nullrite CLI from the nullrite package", async () => {
    const packageJson = JSON.parse(
      await readFile(join(process.cwd(), "package.json"), "utf8")
    ) as {
      name: string;
      bin: Record<string, string>;
    };

    expect(packageJson.name).toBe("nullrite");
    expect(packageJson.bin).toEqual({ nullrite: "./src/index.tsx" });
  });
});
