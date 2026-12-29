import path from "node:path";
import { homedir } from "node:os";
import { expect, it } from "vitest";
import { listRoots } from "./roots";

it("lists the home folder and this computer's own drive with its capacity", async () => {
  const [home, ...drives] = await listRoots();
  expect(home.path).toBe(homedir());
  const own = drives.find((drive) => drive.path === path.parse(process.cwd()).root);
  expect(own?.totalBytes).toBeGreaterThan(0);
});
