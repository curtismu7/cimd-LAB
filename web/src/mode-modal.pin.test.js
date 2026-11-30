// The vendored shared/mode-modal files (ModeModal.jsx, mode-modal.css) must stay byte for byte what mode-modal.sha256 pins, and the pins are the canonical hashes.
// They come from curtismu7/AI-DEMO-Standalone shared/mode-modal: change them there, re-pin, re-vendor; never edit them here.
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "mode-modal");
const CANON = { "ModeModal.jsx": "3ead951f5ad1405b01e622ea5e18ea79ebdf3a9e545c6c04513b623a0834b1e4", "mode-modal.css": "5f5133e09f272574afb028ea02900291458c1ecd2c408df859b04dffdc6ac975" };

describe("vendored mode-modal", () => {
  it("matches mode-modal.sha256 and the canonical hashes", () => {
    const pins = fs.readFileSync(path.join(dir, "mode-modal.sha256"), "utf8").split("\n").filter((l) => /^[0-9a-f]{64}\s/.test(l)).map((l) => l.trim().split(/\s+/));
    expect(pins.map(([, f]) => f).sort()).toEqual(["ModeModal.jsx", "mode-modal.css"]);
    for (const [hash, file] of pins) {
      const actual = createHash("sha256").update(fs.readFileSync(path.join(dir, file))).digest("hex");
      expect(actual, file).toBe(hash);
      expect(actual, `${file} vs canonical`).toBe(CANON[file]);
    }
  });
});
