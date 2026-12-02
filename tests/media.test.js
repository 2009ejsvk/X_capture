import assert from "node:assert/strict";
import test from "node:test";

import { getVisibleMediaSrcs, normalizeMediaItems } from "../src/media.js";

test("normalizeMediaItems deduplicates and preserves visibility", () => {
  const result = normalizeMediaItems([
    "https://example.com/a.jpg",
    { src: "https://example.com/a.jpg", visible: false },
    { url: "https://example.com/b.jpg", visible: false },
    "",
    null,
  ]);

  assert.deepEqual(result, [
    { src: "https://example.com/a.jpg", visible: true },
    { src: "https://example.com/b.jpg", visible: false },
  ]);
});

test("identical uploaded or converted photos remain separate attachments", () => {
  const src = "data:image/png;base64,AAA=";
  const items = [{ src, visible: false }, src, src];
  assert.equal(normalizeMediaItems(items).length, 3);
  assert.deepEqual(getVisibleMediaSrcs(items), [src, src]);
});

test("getVisibleMediaSrcs returns visible sources only", () => {
  const result = getVisibleMediaSrcs([
    { src: "a", visible: true },
    { src: "b", visible: false },
    { src: "c" },
  ]);

  assert.deepEqual(result, ["a", "c"]);
});

test("normalizeMediaItems keeps up to 20 images, the X maximum", () => {
  const urls = Array.from(
    { length: 25 },
    (_, index) => `https://pbs.twimg.com/media/${index}.jpg`,
  );
  assert.equal(normalizeMediaItems(urls).length, 20);
});
