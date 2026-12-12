import assert from "node:assert/strict";
import test from "node:test";

import {
  fetchReplyParentsFromVx,
  fetchTweetFromVx,
} from "../src/services/vx-twitter.js";

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return body;
    },
  };
}

test("fetchTweetFromVx keeps media-only reply images without leaking t.co text", async (t) => {
  const originalFetch = globalThis.fetch;
  const mainTweetId = "1234567890";
  const photoTweetId = "2054821876980130148";
  const photoUrl = "https://pbs.twimg.com/media/HIQxmnTbkAAIAKD.jpg";

  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  globalThis.fetch = async (resource) => {
    const id = String(resource).match(/\/status\/(\d+)/)?.[1] || "";

    if (id === mainTweetId) {
      return jsonResponse({
        tweet: {
          id: mainTweetId,
          user_name: "Replying User",
          user_screen_name: "replying",
          text: "@photo @another answer https://t.co/main",
          url: `https://x.com/replying/status/${mainTweetId}`,
          replying_to_status_id: photoTweetId,
          quote: {
            user_name: "Quoted User",
            user_screen_name: "quoted",
            text: "quoted https://t.co/quote",
            mediaURLs: [photoUrl],
          },
        },
      });
    }

    if (id === photoTweetId) {
      return jsonResponse({
        tweet: {
          tweetID: photoTweetId,
          user_name: "Photo User",
          user_screen_name: "photo",
          text: "@replying https://t.co/9wd70Zbe8j",
          url: `https://x.com/photo/status/${photoTweetId}`,
          mediaURLs: [photoUrl],
          media_extended: [
            {
              type: "image",
              url: photoUrl,
              thumbnail_url: photoUrl,
            },
          ],
        },
      });
    }

    return jsonResponse({}, 404);
  };

  const result = await fetchTweetFromVx(mainTweetId, { timeoutMs: 0 });

  assert.equal(result.tweetText, "answer https://t.co/main");
  assert.equal(result.quote.text, "quoted https://t.co/quote");
  assert.equal(result.replyParents.length, 1);
  assert.equal(result.replyParents[0].text, "");
  assert.deepEqual(result.replyParents[0].imageUrls, [
    { src: photoUrl, visible: true },
  ]);
});

test("fetchTweetFromVx removes FxTwitter media facets but keeps the attached image", async (t) => {
  const originalFetch = globalThis.fetch;
  const tweetId = "2083770343177740438";
  const mediaLink = "https://t.co/fSSNTuXl2r";
  const photoUrl = "https://pbs.twimg.com/media/HOsJqxCagAAVQ30.jpg?name=orig";
  const cleanText = "보통 명절 2~3주 전을 대목 시작으로 잡고 명절을 준비함.";

  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  globalThis.fetch = async (resource) => {
    if (String(resource).includes("api.fxtwitter.com")) {
      return jsonResponse({
        tweet: {
          tweetID: tweetId,
          user_name: "User",
          user_screen_name: "user",
          text: cleanText,
          raw_text: {
            text: `${cleanText} ${mediaLink}`,
            facets: [
              {
                type: "media",
                original: mediaLink,
                replacement: `https://x.com/user/status/${tweetId}/photo/1`,
              },
            ],
          },
          media: { all: [{ type: "photo", url: photoUrl }] },
        },
      });
    }

    return jsonResponse({
      tweet: {
        tweetID: tweetId,
        user_name: "User",
        user_screen_name: "user",
        text: cleanText,
        mediaURLs: [photoUrl],
        media_extended: [{ type: "image", url: photoUrl }],
      },
    });
  };

  const result = await fetchTweetFromVx(tweetId, { timeoutMs: 0 });

  assert.equal(result.tweetText, cleanText);
  assert.deepEqual(result.imageUrls, [photoUrl]);
});

test("fetchTweetFromVx removes only a media URL when an article link is also present", async (t) => {
  const originalFetch = globalThis.fetch;
  const tweetId = "6666666666";
  const articleLink = "https://t.co/article";
  const mediaLink = "https://t.co/media";
  const photoUrl = "https://pbs.twimg.com/media/MIXED.jpg";

  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  globalThis.fetch = async () =>
    jsonResponse({
      tweet: {
        tweetID: tweetId,
        user_name: "Mixed Links",
        user_screen_name: "mixed",
        text: `article ${articleLink} ${mediaLink}`,
        entities: {
          urls: [
            {
              url: articleLink,
              expanded_url: "https://example.com/article",
            },
          ],
        },
        raw_text: {
          text: `article ${articleLink} ${mediaLink}`,
          facets: [{ type: "media", original: mediaLink }],
        },
        mediaURLs: [photoUrl],
        media_extended: [{ type: "image", url: photoUrl }],
      },
    });

  const result = await fetchTweetFromVx(tweetId, { timeoutMs: 0 });

  assert.equal(result.tweetText, "article https://example.com/article");
  assert.deepEqual(result.imageUrls, [photoUrl]);
});

test("fetchTweetFromVx strips a leading RT @handle: retweet prefix", async (t) => {
  const originalFetch = globalThis.fetch;
  const tweetId = "3333333333";

  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  globalThis.fetch = async () =>
    jsonResponse({
      tweet: {
        tweetID: tweetId,
        user_name: "Retweeter",
        user_screen_name: "retweeter",
        text: "RT @original: actual content here",
      },
    });

  const result = await fetchTweetFromVx(tweetId, { timeoutMs: 0 });

  assert.equal(result.tweetText, "actual content here");
});

test("fetchTweetFromVx prefers the richer endpoint payload", async (t) => {
  const originalFetch = globalThis.fetch;
  const tweetId = "4444444444";
  const photoUrl = "https://pbs.twimg.com/media/RICH.jpg";

  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  globalThis.fetch = async (resource) => {
    const url = String(resource);

    // fxtwitter returns a thin payload (no media)
    if (url.includes("api.fxtwitter.com")) {
      return jsonResponse({
        tweet: {
          tweetID: tweetId,
          user_name: "Thin",
          user_screen_name: "thin",
          text: "thin body",
        },
      });
    }

    // vxtwitter returns a media-rich payload and should win the richness sort
    if (url.includes("api.vxtwitter.com")) {
      return jsonResponse({
        tweet: {
          tweetID: tweetId,
          user_name: "Rich",
          user_screen_name: "rich",
          text: "rich body",
          mediaURLs: [photoUrl],
          media_extended: [{ type: "image", url: photoUrl }],
        },
      });
    }

    return jsonResponse({}, 404);
  };

  const result = await fetchTweetFromVx(tweetId, { timeoutMs: 0 });

  assert.equal(result.authorHandle, "@rich");
  assert.equal(result.tweetText, "rich body");
  assert.deepEqual(result.imageUrls, [photoUrl]);
});

test("fetchTweetFromVx keeps the longest text and expands known links", async (t) => {
  const originalFetch = globalThis.fetch;
  const tweetId = "5555555555";
  const photoUrl = "https://pbs.twimg.com/media/LONG.jpg";

  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  globalThis.fetch = async (resource) => {
    const url = String(resource);
    if (url.includes("api.fxtwitter.com")) {
      return jsonResponse({
        tweet: {
          tweetID: tweetId,
          user_name: "Full Text",
          user_screen_name: "full_text",
          full_text: "long complete body https://t.co/article",
          entities: {
            urls: [
              {
                url: "https://t.co/article",
                expanded_url: "https://example.com/full-article",
              },
            ],
          },
        },
      });
    }

    return jsonResponse({
      tweet: {
        tweetID: tweetId,
        user_name: "Media Rich",
        user_screen_name: "media_rich",
        text: "short",
        mediaURLs: [photoUrl],
        media_extended: [{ type: "image", url: photoUrl }],
      },
    });
  };

  const result = await fetchTweetFromVx(tweetId, { timeoutMs: 0 });

  assert.equal(
    result.tweetText,
    "long complete body https://example.com/full-article",
  );
  assert.deepEqual(result.imageUrls, [photoUrl]);
});

test("fetchTweetFromVx backfills bookmark count when the richer payload omits it", async (t) => {
  const originalFetch = globalThis.fetch;
  const tweetId = "5555555555";
  const photoUrl = "https://pbs.twimg.com/media/BM.jpg";

  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  globalThis.fetch = async (resource) => {
    const url = String(resource);

    // fxtwitter exposes bookmarks but scores lower on media richness
    if (url.includes("api.fxtwitter.com")) {
      return jsonResponse({
        tweet: {
          tweetID: tweetId,
          user_name: "User",
          user_screen_name: "user",
          text: "hello",
          likes: 100,
          bookmarks: 6439,
          media: { all: [{ type: "photo", url: photoUrl }] },
        },
      });
    }

    // vxtwitter wins richness (media_extended + mediaURLs) but has no bookmarks
    if (url.includes("api.vxtwitter.com")) {
      return jsonResponse({
        tweet: {
          tweetID: tweetId,
          user_name: "User",
          user_screen_name: "user",
          text: "hello",
          likes: 100,
          media_extended: [
            { type: "image", url: photoUrl, thumbnail_url: photoUrl },
          ],
          mediaURLs: [photoUrl],
        },
      });
    }

    return jsonResponse({}, 404);
  };

  const result = await fetchTweetFromVx(tweetId, { timeoutMs: 0 });

  assert.equal(result.bookmarkCount, "6.4천");
});

test("fetchTweetFromVx keeps the largest engagement counts across endpoints", async (t) => {
  const originalFetch = globalThis.fetch;
  const tweetId = "7777777777";
  const photoUrl = "https://pbs.twimg.com/media/COUNTS.jpg";

  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  globalThis.fetch = async (resource) => {
    const url = String(resource);

    if (url.includes("api.fxtwitter.com")) {
      return jsonResponse({
        tweet: {
          tweetID: tweetId,
          user_name: "Fresh Counts",
          user_screen_name: "fresh_counts",
          text: "hello",
          replies: 40,
          retweets: 1500,
          likes: 2400,
        },
      });
    }

    return jsonResponse({
      tweet: {
        tweetID: tweetId,
        user_name: "Rich Media",
        user_screen_name: "rich_media",
        text: "hello",
        replies: 4,
        retweets: 150,
        likes: 240,
        media_extended: [
          { type: "image", url: photoUrl, thumbnail_url: photoUrl },
        ],
        mediaURLs: [photoUrl],
      },
    });
  };

  const result = await fetchTweetFromVx(tweetId, { timeoutMs: 0 });

  assert.equal(result.replyCount, "40");
  assert.equal(result.retweetCount, "1.5천");
  assert.equal(result.likeCount, "2.4천");
  assert.deepEqual(result.imageUrls, [photoUrl]);
});

test("fetchTweetFromVx keeps the largest count across nested metric shapes", async (t) => {
  const originalFetch = globalThis.fetch;
  const tweetId = "8888888888";

  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  globalThis.fetch = async (resource) => {
    if (String(resource).includes("api.fxtwitter.com")) {
      return jsonResponse({
        tweet: {
          tweetID: tweetId,
          user_name: "Nested Metrics",
          user_screen_name: "nested_metrics",
          text: "hello",
          retweets: 150,
          metrics: { retweet_count: 1500 },
        },
      });
    }

    return jsonResponse({}, 404);
  };

  const result = await fetchTweetFromVx(tweetId, { timeoutMs: 0 });

  assert.equal(result.retweetCount, "1.5천");
});

test("fetchTweetFromVx includes quote reposts in the displayed repost count", async (t) => {
  const originalFetch = globalThis.fetch;
  const tweetId = "2092087132785684983";

  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  globalThis.fetch = async (resource) => {
    if (String(resource).includes("api.fxtwitter.com")) {
      return jsonResponse({
        tweet: {
          id: tweetId,
          author: { name: "람쥐", screen_name: "rxmzi09" },
          text: "부모님 몰래 방에서 강아지 키운지 벌써 2주째..",
          replies: 13,
          retweets: 150,
          likes: 2940,
          bookmarks: 463,
          quotes: 1405,
        },
      });
    }

    return jsonResponse({
      tweet: {
        tweetID: tweetId,
        user_name: "람쥐",
        user_screen_name: "rxmzi09",
        text: "부모님 몰래 방에서 강아지 키운지 벌써 2주째..",
        replies: 13,
        retweets: 150,
        likes: 2940,
      },
    });
  };

  const result = await fetchTweetFromVx(tweetId, { timeoutMs: 0 });

  assert.equal(result.retweetCount, "1.5천");
});

test("fetchTweetFromVx decodes HTML entities in text and author name", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  globalThis.fetch = async () =>
    jsonResponse({
      tweet: {
        id: "555555555",
        user_name: "Ben &amp; Co",
        user_screen_name: "benco",
        text: "map: a -&gt; b, and a &lt; b &amp;&amp; c",
        url: "https://x.com/benco/status/555555555",
      },
    });

  const result = await fetchTweetFromVx("555555555");
  assert.equal(result.tweetText, "map: a -> b, and a < b && c");
  assert.equal(result.authorName, "Ben & Co");
});

test("fetchTweetFromVx prefers the original post time for a retweet", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  globalThis.fetch = async () =>
    jsonResponse({
      tweet: {
        id: "666666666",
        user_name: "Retweeter",
        user_screen_name: "retweeter",
        created_at: "Wed Aug 13 10:00:00 +0000 2025",
        text: "RT @original: hello",
        url: "https://x.com/retweeter/status/666666666",
        retweeted_status: {
          id: "111111111",
          user_name: "Original",
          user_screen_name: "original",
          created_at: "Mon Aug 04 09:30:00 +0000 2025",
          text: "hello",
          url: "https://x.com/original/status/111111111",
        },
      },
    });

  const result = await fetchTweetFromVx("666666666");
  assert.match(result.tweetDate, /^2025-08-04/);
  assert.equal(result.authorName, "Original");
});

test("fetchTweetFromVx preserves photos and video order for mixed image+video posts", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  globalThis.fetch = async (resource) => {
    if (!String(resource).includes("api.fxtwitter.com")) {
      return jsonResponse({}, 404);
    }
    return jsonResponse({
      tweet: {
        id: "777777777",
        user_name: "Mixed Media",
        user_screen_name: "mixed_media",
        text: "photo and video",
        media: {
          all: [
            { type: "photo", url: "https://pbs.twimg.com/media/first.jpg" },
            {
              type: "video",
              thumbnail_url:
                "https://pbs.twimg.com/ext_tw_video_thumb/777/thumb.jpg",
              variants: [
                {
                  url: "https://video.twimg.com/ext_tw_video/777/clip.mp4",
                  content_type: "video/mp4",
                  bitrate: 2176000,
                },
              ],
            },
            { type: "photo", url: "https://pbs.twimg.com/media/second.jpg" },
          ],
        },
      },
    });
  };

  const result = await fetchTweetFromVx("777777777", { timeoutMs: 0 });
  assert.deepEqual(result.imageUrls, [
    "https://pbs.twimg.com/media/first.jpg",
    "https://pbs.twimg.com/media/second.jpg",
  ]);
  assert.deepEqual(result.videoUrls, [
    "https://video.twimg.com/ext_tw_video/777/clip.mp4",
  ]);
  assert.equal(result.videoThumbnailOnly, false);
  assert.equal(result.videoInsertIndex, 1);
});

test("fetchTweetFromVx marks video-only fallback thumbnails with videoThumbnailOnly", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  globalThis.fetch = async (resource) => {
    if (!String(resource).includes("api.fxtwitter.com")) {
      return jsonResponse({}, 404);
    }
    return jsonResponse({
      tweet: {
        id: "888888888",
        user_name: "Video Only",
        user_screen_name: "video_only",
        text: "only video",
        media: {
          all: [
            {
              type: "video",
              thumbnail_url:
                "https://pbs.twimg.com/ext_tw_video_thumb/888/thumb.jpg",
              variants: [
                {
                  url: "https://video.twimg.com/ext_tw_video/888/clip.mp4",
                  content_type: "video/mp4",
                  bitrate: 2176000,
                },
              ],
            },
          ],
        },
      },
    });
  };

  const result = await fetchTweetFromVx("888888888", { timeoutMs: 0 });
  assert.deepEqual(result.imageUrls, [
    "https://pbs.twimg.com/ext_tw_video_thumb/888/thumb.jpg",
  ]);
  assert.equal(result.videoThumbnailOnly, true);
  assert.equal(result.videoInsertIndex, null);
});

test("fetchTweetFromVx detects blue, gold, gray, quote, and backfilled verification badges", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  globalThis.fetch = async (resource) => {
    const url = String(resource);
    if (url.includes("1001")) {
      return jsonResponse({
        tweet: {
          id: "1001",
          author: {
            name: "Blue User",
            screen_name: "blue",
            verification: { verified: true, type: "individual" },
          },
          text: "blue post",
          quote: {
            author: {
              name: "Org",
              screen_name: "org",
              verification: { verified: true, type: "organization" },
            },
            text: "quoted org",
          },
        },
      });
    }
    if (url.includes("1002")) {
      return jsonResponse({
        tweet: {
          id: "1002",
          author: {
            name: "Gov",
            screen_name: "gov",
            verification: { verified: true, type: "government" },
          },
          text: "gov post",
        },
      });
    }
    if (url.includes("1003")) {
      return jsonResponse({
        tweet: {
          id: "1003",
          author: {
            name: "Unverified",
            screen_name: "plain",
            verification: { verified: false, type: null },
          },
          text: "plain post",
        },
      });
    }
    // 1004: vxtwitter is richer on media, fxtwitter carries author verification -> backfill keeps badge
    if (url.includes("1004") && url.includes("api.fxtwitter.com")) {
      return jsonResponse({
        tweet: {
          id: "1004",
          author: {
            name: "FxVerified",
            screen_name: "fxv",
            verification: { verified: true, type: "individual" },
          },
          text: "backfill test",
        },
      });
    }
    if (url.includes("1004") && url.includes("api.vxtwitter.com")) {
      const photo = "https://pbs.twimg.com/media/BACKFILL.jpg";
      return jsonResponse({
        tweet: {
          tweetID: "1004",
          user_name: "FxVerified",
          user_screen_name: "fxv",
          text: "backfill test",
          mediaURLs: [photo],
          media_extended: [{ type: "image", url: photo }],
        },
      });
    }
    return jsonResponse({}, 404);
  };

  const blue = await fetchTweetFromVx("1001", { timeoutMs: 0 });
  assert.equal(blue.authorVerifiedType, "blue");
  assert.equal(blue.quote.authorVerifiedType, "gold");

  const gov = await fetchTweetFromVx("1002", { timeoutMs: 0 });
  assert.equal(gov.authorVerifiedType, "gray");

  const plain = await fetchTweetFromVx("1003", { timeoutMs: 0 });
  assert.equal(plain.authorVerifiedType, "");

  const backfilled = await fetchTweetFromVx("1004", { timeoutMs: 0 });
  assert.equal(backfilled.authorVerifiedType, "blue");
});

test("fetchTweetFromVx reports replyParentId without fetching parents and backfills reply metadata", async (t) => {
  const originalFetch = globalThis.fetch;
  const requestedIds = [];
  const photo = "https://pbs.twimg.com/media/REPLY_RICH.jpg";
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  globalThis.fetch = async (resource) => {
    const url = String(resource);
    const id = url.match(/\/status\/(\d+)/)?.[1] || "";
    requestedIds.push(`${url.includes("fxtwitter") ? "fx" : "vx"}:${id}`);

    if (id === "2000000002" && url.includes("api.fxtwitter.com")) {
      return jsonResponse({
        tweet: {
          id: "2000000002",
          user_name: "Child",
          user_screen_name: "child",
          text: "@parent hello reply",
          replying_to: "parent",
          replying_to_status: "2000000001",
        },
      });
    }

    if (id === "2000000002" && url.includes("api.vxtwitter.com")) {
      return jsonResponse({
        tweet: {
          tweetID: "2000000002",
          user_name: "Child",
          user_screen_name: "child",
          text: "@parent hello reply",
          mediaURLs: [photo],
          media_extended: [{ type: "image", url: photo }],
        },
      });
    }

    return jsonResponse({}, 404);
  };

  const result = await fetchTweetFromVx("2000000002", {
    includeReplyParents: false,
    timeoutMs: 0,
  });

  assert.equal(result.replyParentId, "2000000001");
  assert.equal(result.replyParentHandle, "@parent");
  assert.deepEqual(result.replyParents, []);
  assert.equal(result.tweetText, "@parent hello reply");
  assert.deepEqual(result.imageUrls, [photo]);
  assert.deepEqual(requestedIds, ["fx:2000000002", "vx:2000000002"]);
});

test("fetchReplyParentsFromVx walks parent chain, keeps video/verified metadata, and stops at stopAtIds", async (t) => {
  const originalFetch = globalThis.fetch;
  const fetchedIds = [];
  const progressCounts = [];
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

    if (id === "3000000002") {
      return jsonResponse({
        tweet: {
          id: "3000000002",
          author: {
            name: "Mid",
            screen_name: "mid",
            verification: { verified: true, type: "individual" },
          },
          text: "@root mid reply",
          replying_to: "root",
          replying_to_status: "3000000001",
          media: {
            all: [
              {
                type: "video",
                thumbnail_url:
                  "https://pbs.twimg.com/ext_tw_video_thumb/3002/thumb.jpg",
                variants: [
                  {
                    url: "https://video.twimg.com/ext_tw_video/3002/clip.mp4",
                    content_type: "video/mp4",
                  },
                ],
              },
            ],
          },
        },
      });
    }

    if (id === "3000000001") {
      return jsonResponse({
        tweet: {
          id: "3000000001",
          author: { name: "Root", screen_name: "root" },
          text: "root post",
          replying_to: "earlier",
          replying_to_status: "3000000000",
        },
      });
    }

    return jsonResponse({}, 404);
  };

  const parents = await fetchReplyParentsFromVx("3000000002", {
    timeoutMs: 0,
    stopAtIds: new Set(["3000000000"]),
    onProgress: (count) => progressCounts.push(count),
  });

  assert.deepEqual(fetchedIds, ["3000000002", "3000000001"]);
  assert.deepEqual(progressCounts, [1, 2]);
  assert.equal(parents.length, 2);
  assert.equal(parents[0].authorHandle, "@mid");
  assert.equal(parents[0].authorVerifiedType, "blue");
  assert.deepEqual(parents[0].videoUrls, [
    "https://video.twimg.com/ext_tw_video/3002/clip.mp4",
  ]);
  assert.equal(parents[1].authorHandle, "@root");
});
