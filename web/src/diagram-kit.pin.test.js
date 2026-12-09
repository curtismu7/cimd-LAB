// The diagram core tracks the published shared Console kit; CIMD's small
// focus/geometry adaptations are pinned separately from its untouched controls.
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "diagram-kit");

describe("vendored diagram-kit", () => {
  it("matches diagram-kit.sha256, which names the merged shared-kit commit", () => {
    const text = fs.readFileSync(path.join(dir, "diagram-kit.sha256"), "utf8");
    expect(text.split("\n")[0]).toContain('AI-DEMO-Standalone shared/diagram-kit at a50e01ad9ef98af8a0b62e83e68bd1a193bebedd');
    const pins = text.split("\n").filter((l) => l && !l.startsWith("#")).map((l) => l.split(/\s+/));
    expect(pins.map(([, f]) => f).sort()).toEqual(["DiagramKit.jsx", "DiagramKit.test.jsx", "diagram-kit.css", "diagramKit.js", "diagramKit.test.js"]);
    for (const [h, f] of pins) expect(createHash("sha256").update(fs.readFileSync(path.join(dir, f))).digest("hex"), f).toBe(h);
    expect(fs.readdirSync(dir).filter((f) => fs.statSync(path.join(dir, f)).isFile()).sort()).toEqual(["DiagramKit.jsx", "DiagramKit.test.jsx", "diagram-kit.css", "diagram-kit.sha256", "diagramKit.js", "diagramKit.test.js"]);
    // The Console's Flow view requires the optional arrow-animation layer.
    expect(fs.readdirSync(dir).filter((f) => fs.statSync(path.join(dir, f)).isDirectory()).sort()).toEqual(["animation", "controls"]);
  });
});
