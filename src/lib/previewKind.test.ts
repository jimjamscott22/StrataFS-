import { expect, test } from "vitest";
import { previewKind } from "./previewKind";

test.each([
  ["main.TS", "text"],
  ["logo.svg", "text"],
  ["README", "text"],
  ["LICENSE", "text"],
  ["Dockerfile", "text"],
  [".gitignore", "text"],
  ["global.gitignore", "text"],
  ["photo.JPG", "image"],
  [".env", undefined],
  ["prod.env", undefined],
  ["app.exe", undefined],
  ["x.constructor", undefined],
  ["noext", undefined],
])("previewKind(%s) is %s", (name, kind) => {
  expect(previewKind(name)?.kind).toBe(kind);
});
