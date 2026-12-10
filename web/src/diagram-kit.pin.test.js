// The vendored diagram kit (src/diagram-kit) stays byte for byte what its canonical
// AI-DEMO-Standalone diagram-kit.sha256 pins. To update: re-copy and re-pin shared/diagram-kit.
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "diagram-kit");

describe("vendored diagram-kit", () => {
  it("matches diagram-kit.sha256, including the optional arrow-animation layer", () => {
    const text = fs.readFileSync(path.join(dir, "diagram-kit.sha256"), "utf8");
    expect(text.split("\n")[0]).toBe('# sha256 of the files apps copy unchanged into web/src/diagram-kit/. Re-pin: shasum -a 256 DiagramKit.jsx DiagramKit.test.jsx diagram-kit.css diagramKit.js diagramKit.test.js');
    const pins = text.split("\n").filter((l) => l && !l.startsWith("#")).map((l) => l.split(/\s+/));
    expect(pins.map(([, f]) => f).sort()).toEqual(["DiagramKit.jsx", "DiagramKit.test.jsx", "diagram-kit.css", "diagramKit.js", "diagramKit.test.js"]);
    for (const [h, f] of pins) expect(createHash("sha256").update(fs.readFileSync(path.join(dir, f))).digest("hex"), f).toBe(h);
    expect(fs.readdirSync(dir).filter((f) => fs.statSync(path.join(dir, f)).isFile()).sort()).toEqual(["DiagramKit.jsx", "DiagramKit.test.jsx", "README.md", "diagram-kit.css", "diagram-kit.sha256", "diagramKit.js", "diagramKit.test.js"]);
    // Details and Console use all five Evidence views, including the animated Flow player.
    expect(fs.readdirSync(dir).filter((f) => fs.statSync(path.join(dir, f)).isDirectory()).sort()).toEqual(["animation", "controls"]);
  });
});
