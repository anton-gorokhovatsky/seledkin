import test from "node:test";
import { execFileSync } from "node:child_process";

// Standalone pnpm test. The CI runner has already run both commands in lint.
test("committed pages and catalog match their generators", () => {
  for (const script of ["build-site", "build-catalog"]) {
    execFileSync(process.execPath, [`scripts/${script}.mjs`, "--check"]);
  }
});
