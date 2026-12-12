import assert from "node:assert/strict";
import test from "node:test";

import {
  getVisibleMediaSrcs,
  normalizeMediaItems,
  syncCommunityMediaToPost,
} from "../src/media.js";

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

test("syncCommunityMediaToPost inserts Ruliweb media at order, updates in place, and restores video thumbnail when cleared", () => {
  const mixedPost = {
    videoInsertIndex: 1,
    videoPosterSrc: "data:image/jpeg;base64,POSTER",
    videoPosterRemoteUrl: "https://pbs.twimg.com/ext_tw_video_thumb/1/p.jpg",
    imageDataUrls: [
      { src: "https://pbs.twimg.com/media/one.jpg", visible: true },
      { src: "https://pbs.twimg.com/media/two.jpg", visible: true },
    ],
  };

  assert.equal(
    syncCommunityMediaToPost(mixedPost, [
      { type: "video", src: "https://i1.ruliweb.com/ori/clip.mp4" },
    ]),
    true,
  );
  assert.deepEqual(
    mixedPost.imageDataUrls.map((item) => item.src),
    [
      "https://pbs.twimg.com/media/one.jpg",
      "https://i1.ruliweb.com/ori/clip.mp4",
      "https://pbs.twimg.com/media/two.jpg",
    ],
  );
  assert.equal(mixedPost.imageDataUrls[1].mediaType, "video");
  assert.equal(mixedPost.imageDataUrls[1].source, "community");
  assert.equal(
    mixedPost.imageDataUrls[1].posterSrc,
    "data:image/jpeg;base64,POSTER",
  );

  // Move video to index 0, hide it, then update its URL -> position and visibility remain
  const [moved] = mixedPost.imageDataUrls.splice(1, 1);
  moved.visible = false;
  mixedPost.imageDataUrls.unshift(moved);

  assert.equal(
    syncCommunityMediaToPost(mixedPost, [
      { type: "video", src: "https://i1.ruliweb.com/ori/clip-v2.mp4" },
    ]),
    true,
  );
  assert.equal(
    mixedPost.imageDataUrls[0].src,
    "https://i1.ruliweb.com/ori/clip-v2.mp4",
  );
  assert.equal(mixedPost.imageDataUrls[0].visible, false);

  // Video-only post replaces thumbnail and restores it when cleared
  const videoOnlyPost = {
    videoInsertIndex: null,
    imageDataUrls: [
      {
        src: "data:image/png;base64,THUMB",
        remoteUrl: "https://pbs.twimg.com/ext_tw_video_thumb/2/t.jpg",
        visible: true,
        isVideoThumbnail: true,
      },
    ],
  };
  syncCommunityMediaToPost(videoOnlyPost, [
    { type: "video", src: "https://i1.ruliweb.com/ori/only.mp4" },
  ]);
  assert.equal(videoOnlyPost.imageDataUrls.length, 1);
  assert.equal(videoOnlyPost.imageDataUrls[0].source, "community");

  syncCommunityMediaToPost(videoOnlyPost, []);
  assert.deepEqual(videoOnlyPost.imageDataUrls, [
    {
      src: "data:image/png;base64,THUMB",
      remoteUrl: "https://pbs.twimg.com/ext_tw_video_thumb/2/t.jpg",
      visible: true,
      isVideoThumbnail: true,
    },
  ]);

  // Community image is inserted at the start alongside existing photos
  const imagePost = {
    imageDataUrls: [
      { src: "https://pbs.twimg.com/media/existing.jpg", visible: true },
    ],
  };
  syncCommunityMediaToPost(imagePost, [
    { type: "image", src: "https://i1.ruliweb.com/ori/added.png" },
  ]);
  assert.deepEqual(
    imagePost.imageDataUrls.map((item) => item.src),
    [
      "https://i1.ruliweb.com/ori/added.png",
      "https://pbs.twimg.com/media/existing.jpg",
    ],
  );
  assert.equal(imagePost.imageDataUrls[0].source, "community");
});
