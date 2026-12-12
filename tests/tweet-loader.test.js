import assert from "node:assert/strict";
import test from "node:test";

import {
  getTweetUrls,
  loadReplyParentsFromId,
  loadTweetBatch,
  loadTweetFromUrl,
} from "../src/app/tweet-loader.js";

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return body;
    },
  };
}

// parseOembedHtml relies on the browser DOMParser; stub it so the oEmbed
// branch can run under Node. An empty document means the tweet text comes
// from the vx enrichment step, matching real usage where vx text wins.
function withDomParserStub(t) {
  const originalDomParser = globalThis.DOMParser;
  globalThis.DOMParser = class {
    parseFromString() {
      return { querySelector: () => null, querySelectorAll: () => [] };
    }
  };
  t.after(() => {
    globalThis.DOMParser = originalDomParser;
  });
}

test("loadTweetFromUrl merges oEmbed author info with vx enrichment", async (t) => {
  const originalFetch = globalThis.fetch;
  const tweetId = "1111111111";
  const photoUrl = "https://pbs.twimg.com/media/AAAA.jpg";

  withDomParserStub(t);
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  globalThis.fetch = async (resource) => {
    const url = String(resource);

    if (url.includes("publish.twitter.com/oembed")) {
      return jsonResponse({
        html: "<blockquote></blockquote>",
        author_name: "Oembed Author",
        author_url: "https://twitter.com/oembed_handle",
        url: `https://x.com/oembed_handle/status/${tweetId}`,
        thumbnail_url: "",
      });
    }

    if (url.includes("api.fxtwitter.com")) {
      return jsonResponse({
        tweet: {
          tweetID: tweetId,
          user_name: "Vx Author",
          user_screen_name: "vx_handle",
          text: "enriched body https://t.co/x",
          likes: 1200,
          replies: 5,
          mediaURLs: [photoUrl],
          media_extended: [{ type: "image", url: photoUrl }],
        },
      });
    }

    return jsonResponse({}, 404);
  };

  const result = await loadTweetFromUrl(
    `https://x.com/oembed_handle/status/${tweetId}`,
    { timeoutMs: 0 },
  );

  assert.equal(result.usedFallback, false);
  // vx values win over oEmbed when present
  assert.equal(result.patch.authorName, "Vx Author");
  assert.equal(result.patch.authorHandle, "@vx_handle");
  assert.equal(result.patch.tweetText, "enriched body https://t.co/x");
  assert.equal(result.patch.likeCount, "1.2천");
  assert.deepEqual(result.patch.imageDataUrls, [
    { src: photoUrl, visible: true },
  ]);
});

test("loadTweetFromUrl falls back to vx when oEmbed fails", async (t) => {
  const originalFetch = globalThis.fetch;
  const tweetId = "2222222222";

  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  globalThis.fetch = async (resource) => {
    const url = String(resource);

    if (url.includes("publish.twitter.com/oembed")) {
      return jsonResponse({}, 404);
    }

    if (url.includes("api.fxtwitter.com")) {
      return jsonResponse({
        tweet: {
          tweetID: tweetId,
          user_name: "Fallback Author",
          user_screen_name: "fallback",
          text: "fallback body",
          url: `https://x.com/fallback/status/${tweetId}`,
          quote: {
            user_name: "Quoted",
            user_screen_name: "quoted",
            text: "quoted body",
          },
        },
      });
    }

    return jsonResponse({}, 404);
  };

  const result = await loadTweetFromUrl(
    `https://x.com/fallback/status/${tweetId}`,
    { timeoutMs: 0 },
  );

  assert.equal(result.usedFallback, true);
  assert.equal(result.patch.authorName, "Fallback Author");
  assert.equal(result.patch.authorHandle, "@fallback");
  assert.equal(result.patch.tweetText, "fallback body");
  assert.equal(result.patch.quoteAuthorHandle, "@quoted");
  assert.equal(result.patch.quoteText, "quoted body");
});

test("loadTweetFromUrl rejects unsupported URLs before any fetch", async (t) => {
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;

  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  globalThis.fetch = async () => {
    fetchCalls += 1;
    return jsonResponse({}, 404);
  };

  await assert.rejects(
    () => loadTweetFromUrl("https://example.com/not/a/tweet", { timeoutMs: 0 }),
    /x\.com 또는 twitter\.com/,
  );
  assert.equal(fetchCalls, 0);
});

test("batch input extracts unique X posts in the pasted order", () => {
  assert.deepEqual(
    getTweetUrls(`
      제목 https://twitter.com/first/status/321?ref=share
      https://example.com/status/222
      https://x.com/i/web/status/321
      (https://x.com/later/status/123/photo/1)
    `),
    ["https://x.com/first/status/321", "https://x.com/later/status/123"],
  );
});

test("batch loading keeps the given order and reports failures without traversing parents", async (t) => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  const progress = [];
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  globalThis.fetch = async (resource) => {
    const url = String(resource);
    const id = url.match(/\/status\/(\d+)/)?.[1];
    if (!id || !url.includes("api.fxtwitter.com")) {
      return jsonResponse({}, 404);
    }
    requests.push(id);
    if (id === "2222222222" || id === "9999999999") {
      return jsonResponse({}, 404);
    }
    return jsonResponse({
      tweet: {
        tweetID: id,
        user_screen_name: "author",
        text: `@someone body ${id}`,
        replyingTo: "parent",
        replyingToID: "9999999999",
        quote: { user_screen_name: "quote", text: `quote ${id}` },
      },
    });
  };

  const urls = getTweetUrls(
    "https://x.com/a/status/3333333333\nhttps://x.com/b/status/2222222222\nhttps://x.com/c/status/1111111111",
  );
  const results = await loadTweetBatch(
    urls.map((url) => ({ url, includeReplyParents: false })),
    {
      timeoutMs: 0,
      onBatchProgress: (position, total) => progress.push([position, total]),
    },
  );

  assert.equal(results[2].patch.tweetText, "@someone body 1111111111");
  assert.equal(results[0].patch.tweetText, "@someone body 3333333333");
  assert.equal(results[0].patch.quoteText, "quote 3333333333");
  assert.deepEqual(
    results.map(({ url }) => url),
    urls,
  );
  assert.ok(results[1].error);
  assert.equal(results[1].patch, undefined);
  assert.deepEqual(requests, ["3333333333", "2222222222", "1111111111"]);
  assert.deepEqual(progress, [
    [1, 3],
    [2, 3],
    [3, 3],
  ]);
});

test("loadTweetFromUrl tags video-only thumbnails and preserves mixed photo+video order", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  globalThis.fetch = async (resource) => {
    const url = String(resource);
    if (!url.includes("api.fxtwitter.com")) {
      return jsonResponse({}, 404);
    }

    if (url.includes("4444444444")) {
      return jsonResponse({
        tweet: {
          tweetID: "4444444444",
          user_screen_name: "video_only",
          text: "video only",
          media: {
            all: [
              {
                type: "video",
                thumbnail_url:
                  "https://pbs.twimg.com/ext_tw_video_thumb/444/thumb.jpg",
                variants: [
                  {
                    url: "https://video.twimg.com/ext_tw_video/444/clip.mp4",
                    content_type: "video/mp4",
                  },
                ],
              },
            ],
          },
        },
      });
    }

    return jsonResponse({
      tweet: {
        tweetID: "5555555555",
        user_screen_name: "mixed",
        author: {
          name: "Mixed",
          screen_name: "mixed",
          verification: { verified: true, type: "individual" },
        },
        quote: {
          author: {
            name: "Org",
            screen_name: "org",
            verification: { verified: true, type: "organization" },
          },
          text: "quoted org",
        },
        text: "mixed media",
        media: {
          all: [
            { type: "photo", url: "https://pbs.twimg.com/media/one.jpg" },
            {
              type: "video",
              thumbnail_url:
                "https://pbs.twimg.com/ext_tw_video_thumb/555/thumb.jpg",
              variants: [
                {
                  url: "https://video.twimg.com/ext_tw_video/555/clip.mp4",
                  content_type: "video/mp4",
                },
              ],
            },
            { type: "photo", url: "https://pbs.twimg.com/media/two.jpg" },
          ],
        },
      },
    });
  };

  const videoOnly = await loadTweetFromUrl(
    "https://x.com/video_only/status/4444444444",
    { timeoutMs: 0 },
  );
  assert.deepEqual(videoOnly.patch.imageDataUrls, [
    {
      src: "https://pbs.twimg.com/ext_tw_video_thumb/444/thumb.jpg",
      visible: true,
      isVideoThumbnail: true,
    },
  ]);
  assert.equal(videoOnly.patch.videoInsertIndex, null);
  assert.equal(videoOnly.patch.authorVerifiedType, "");

  const mixed = await loadTweetFromUrl(
    "https://x.com/mixed/status/5555555555",
    {
      timeoutMs: 0,
    },
  );
  assert.deepEqual(mixed.patch.imageDataUrls, [
    { src: "https://pbs.twimg.com/media/one.jpg", visible: true },
    { src: "https://pbs.twimg.com/media/two.jpg", visible: true },
  ]);
  assert.equal(mixed.patch.videoInsertIndex, 1);
  assert.equal(mixed.patch.authorVerifiedType, "blue");
  assert.equal(mixed.patch.quoteAuthorVerifiedType, "gold");
});

test("loadTweetFromUrl surfaces replyParentId cleanly and loadReplyParentsFromId returns chronological parents", async (t) => {
  const originalFetch = globalThis.fetch;
  const fetchedIds = [];
  withDomParserStub(t);
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  globalThis.fetch = async (resource) => {
    const url = String(resource);
    if (!url.includes("api.fxtwitter.com")) {
      return jsonResponse({}, 404);
    }
    const id = url.match(/\/status\/(\d+)/)?.[1] || "";
    fetchedIds.push(id);

    if (id === "9000000003") {
      return jsonResponse({
        tweet: {
          id: "9000000003",
          author: { name: "Third", screen_name: "third" },
          text: "@second third message",
          url: "https://x.com/third/status/9000000003",
          replying_to: "second",
          replying_to_status: "9000000002",
        },
      });
    }
    if (id === "9000000002") {
      return jsonResponse({
        tweet: {
          id: "9000000002",
          author: { name: "Second", screen_name: "second" },
          text: "@first second message",
          url: "https://x.com/second/status/9000000002",
          replying_to: "first",
          replying_to_status: "9000000001",
        },
      });
    }
    if (id === "9000000001") {
      return jsonResponse({
        tweet: {
          id: "9000000001",
          author: { name: "First", screen_name: "first" },
          text: "first message",
          url: "https://x.com/first/status/9000000001",
        },
      });
    }

    return jsonResponse({}, 404);
  };

  const singleResult = await loadTweetFromUrl(
    "https://x.com/third/status/9000000003",
    {
      includeReplyParents: false,
      timeoutMs: 0,
    },
  );
  assert.deepEqual(fetchedIds, ["9000000003"]);
  assert.equal(singleResult.replyParentId, "9000000002");
  assert.equal(singleResult.replyParentHandle, "@second");
  assert.equal(singleResult.patch.tweetText, "@second third message");
  assert.deepEqual(singleResult.patch.replyParents, []);

  const parents = await loadReplyParentsFromId(singleResult.replyParentId, {
    timeoutMs: 0,
  });
  assert.deepEqual(fetchedIds, ["9000000003", "9000000002", "9000000001"]);
  assert.deepEqual(
    parents.map((post) => post.tweetText),
    ["first message", "second message"],
  );
});
