import assert from "node:assert/strict";
import test from "node:test";
import {
  buildTweetHtmlExport,
  buildTweetHtmlSnippet,
  escapeHtml,
  parseCommunityMediaTags,
} from "../src/capture/html-export.js";
import { createInitialState, createPost } from "../src/domain/tweet-model.js";

test("escapeHtml escapes special HTML characters", () => {
  assert.equal(
    escapeHtml(`<script>alert("x" & 'y')</script>`),
    "&lt;script&gt;alert(&quot;x&quot; &amp; &#39;y&#39;)&lt;/script&gt;",
  );
});

test("buildTweetHtmlSnippet generates inline-styled div card without table or style tags", () => {
  const state = {
    ...createInitialState(),
    posts: [
      createPost({
        authorName: "테스터 <1>",
        authorHandle: "@tester",
        tweetText: "첫째 줄\n둘째 줄 https://example.com/post",
        translationText: "번역 텍스트",
        tweetDate: "오전 11:55 · 2026년 12월 9일",
        sourceUrl: "https://x.com/tester/status/1234567890",
        profileImageSrc:
          "https://pbs.twimg.com/profile_images/test_400x400.jpg",
        replyCount: "12",
        retweetCount: "34",
        likeCount: "567",
        bookmarkCount: "8",
      }),
    ],
  };

  const html = buildTweetHtmlSnippet(state);

  assert.doesNotMatch(html, /<table\b/i);
  assert.doesNotMatch(html, /<style\b/i);
  assert.match(html, /테스터 &lt;1&gt;/);
  assert.match(html, /@tester/);
  assert.match(html, /첫째 줄<br>둘째 줄 /);
  assert.match(
    html,
    /<a href="https:\/\/example\.com\/post"[^>]*>https:\/\/example\.com\/post<\/a>/,
  );
  assert.match(html, /번역 텍스트/);
  assert.match(html, /<svg width="18" height="18"/);
  assert.match(html, /<svg width="17" height="17"/);
  assert.match(html, /width="44" height="44"/);
  assert.match(html, /clip-path:circle\(50%\)/);
  assert.match(html, /<span style="font-size:21px;/);
  assert.match(html, /<small style="font-size:13px;/);
  assert.match(html, /<small style="font-size:11px;/);
  assert.ok(
    html.indexOf("오전 11:55 · 2026년 12월 9일") < html.indexOf(">567<"),
    "timestamp should appear before engagement counts like real X",
  );
  assert.match(html, /x\.com\/tester\/status\/1234567890/);
  assert.doesNotMatch(
    html,
    /<a[^>]*href="https:\/\/x\.com\/tester\/status\/1234567890"/,
  );
});

test("HTML hides quotes by default and respects preview text mode when enabled", () => {
  const longText = "가".repeat(200);
  const state = {
    ...createInitialState(),
    posts: [
      createPost({
        showQuote: true,
        quoteAuthorName: "원문 작성자",
        quoteAuthorHandle: "@quoted",
        quoteText: longText,
        quoteTextMode: "preview",
      }),
    ],
  };

  assert.doesNotMatch(
    buildTweetHtmlSnippet(state),
    /원문 작성자|@quoted|가가가/,
  );
  assert.doesNotMatch(
    buildTweetHtmlExport(state, state.posts[0]).html,
    /@quoted/,
  );
  const html = buildTweetHtmlSnippet({ ...state, showAllQuotes: true });

  assert.match(html, /원문 작성자/);
  assert.match(html, /@quoted/);
  assert.match(html, /…/);
  assert.doesNotMatch(html, new RegExp(longText));
});

test("global quote visibility temporarily overrides each post for whole and individual exports", () => {
  const first = createPost({
    tweetText: "첫 글 본문",
    quoteText: "첫 글 인용",
  });
  const second = createPost({
    tweetText: "두 번째 글 본문",
    quoteText: "두 번째 글 인용",
    showQuote: false,
  });
  const state = {
    ...createInitialState(),
    showAllQuotes: true,
    posts: [first, second],
  };
  assert.match(buildTweetHtmlSnippet(state), /첫 글 인용/);
  assert.doesNotMatch(
    buildTweetHtmlExport(state, second).html,
    /두 번째 글 인용/,
  );
  state.showAllQuotes = false;
  assert.doesNotMatch(buildTweetHtmlExport(state, first).html, /첫 글 인용/);
  assert.match(
    buildTweetHtmlSnippet(state),
    /첫 글 본문[\s\S]*두 번째 글 본문/,
  );
  state.showAllQuotes = true;
  assert.match(buildTweetHtmlSnippet(state), /첫 글 인용/);
  assert.doesNotMatch(buildTweetHtmlSnippet(state), /두 번째 글 인용/);
  first.showQuote = false;
  second.showQuote = true;
  assert.doesNotMatch(buildTweetHtmlSnippet(state), /첫 글 인용/);
  assert.match(buildTweetHtmlExport(state, second).html, /두 번째 글 인용/);
});

test("HTML export follows post order and merges same-author continuations", () => {
  const state = {
    ...createInitialState(),
    threadLayout: "merged",
    posts: ["첫 번째 글", "두 번째 글", "마지막 글"].map((tweetText) =>
      createPost({ authorName: "작성자", authorHandle: "@same", tweetText }),
    ),
  };
  const html = buildTweetHtmlSnippet(state);
  assert.match(html, /첫 번째 글[\s\S]*두 번째 글[\s\S]*마지막 글/);
  assert.equal((html.match(/@same/g) || []).length, 1);
});

test("buildTweetHtmlSnippet includes visible media images and excludes hidden ones", () => {
  const state = {
    ...createInitialState(),
    posts: [
      createPost({
        mediaLayout: "grid",
        imageDataUrls: [
          { src: "https://pbs.twimg.com/media/one.jpg", visible: true },
          { src: "https://pbs.twimg.com/media/hidden.jpg", visible: false },
          { src: "https://pbs.twimg.com/media/two.jpg", visible: true },
        ],
      }),
    ],
  };

  const html = buildTweetHtmlSnippet(state);

  assert.match(html, /https:\/\/pbs\.twimg\.com\/media\/one\.jpg/);
  assert.match(html, /https:\/\/pbs\.twimg\.com\/media\/two\.jpg/);
  assert.doesNotMatch(html, /hidden\.jpg/);
});

test("buildTweetHtmlExport omits local data URLs and reports count", () => {
  const state = {
    ...createInitialState(),
    posts: [
      createPost({
        imageDataUrls: [
          { src: "data:image/png;base64,iVBORw0KGgo=", visible: true },
          { src: "https://pbs.twimg.com/media/remote.jpg", visible: true },
        ],
      }),
    ],
  };

  const result = buildTweetHtmlExport(state);

  assert.equal(result.omittedLocalImages, 1);
  assert.doesNotMatch(result.html, /data:image\//);
  assert.match(result.html, /https:\/\/pbs\.twimg\.com\/media\/remote\.jpg/);
});

test("parseCommunityMediaTags takes the first uploaded media in Ruliweb HTML", () => {
  const ruliwebSnippet = `
    <p style="text-align: center;"><video autoplay="" muted="" controls="" playsinline="" webkit-playsinline="" preload="metadata" src="https://i1.ruliweb.com/ori/26/12/09/1a258e4df095a0975.mp4" style="max-width:100%;"></video></p>
    <p style="text-align: center;"><img src="https://i1.ruliweb.com/ori/26/12/09/sample.png" /></p>
  `;

  const parsed = parseCommunityMediaTags(ruliwebSnippet);

  assert.deepEqual(parsed, [
    {
      type: "video",
      src: "https://i1.ruliweb.com/ori/26/12/09/1a258e4df095a0975.mp4",
    },
  ]);

  const result = buildTweetHtmlExport({
    ...createInitialState(),
    posts: [
      createPost({
        imageDataUrls: [
          {
            src: "https://pbs.twimg.com/ext_tw_video_thumb/123/thumb-only.jpg",
            visible: true,
            isVideoThumbnail: true,
          },
        ],
        communityMediaHtml: ruliwebSnippet,
      }),
    ],
  });

  assert.equal(result.communityMediaCount, 1);
  assert.match(
    result.html,
    /<video[^>]*src="https:\/\/i1\.ruliweb\.com\/ori\/26\/12\/09\/1a258e4df095a0975\.mp4"/,
  );
  assert.doesNotMatch(result.html, /sample\.png/);
  // 동영상만 있는 글에서 자동 추출된 영상 썸네일은 동영상 태그와 중복되지 않는다.
  assert.doesNotMatch(result.html, /thumb-only\.jpg/);
});

test("Ruliweb video embeds alongside remaining visible photos in mixed tweets", () => {
  const result = buildTweetHtmlExport({
    ...createInitialState(),
    posts: [
      createPost({
        mediaLayout: "vertical",
        videoInsertIndex: 1,
        imageDataUrls: [
          { src: "https://pbs.twimg.com/media/photo-one.jpg", visible: true },
          {
            src: "https://pbs.twimg.com/media/photo-hidden.jpg",
            visible: false,
          },
          { src: "https://pbs.twimg.com/media/photo-two.jpg", visible: true },
        ],
        communityMediaHtml:
          '<video src="https://i1.ruliweb.com/ori/26/12/12/clip.mp4"></video>',
      }),
    ],
  });

  assert.equal(result.communityMediaCount, 1);
  assert.match(
    result.html,
    /photo-one\.jpg[\s\S]*<video[^>]*src="https:\/\/i1\.ruliweb\.com\/ori\/26\/12\/12\/clip\.mp4"[\s\S]*photo-two\.jpg/,
  );
  assert.doesNotMatch(result.html, /photo-hidden\.jpg/);
});

test("Ruliweb video placement respects videoInsertIndex at start, end, and grid layouts", () => {
  const photos = [
    { src: "https://pbs.twimg.com/media/first.jpg", visible: true },
    { src: "https://pbs.twimg.com/media/second.jpg", visible: true },
  ];
  const video = '<video src="https://example.com/clip.mp4"></video>';

  const videoFirst = buildTweetHtmlSnippet({
    ...createInitialState(),
    posts: [
      createPost({
        mediaLayout: "vertical",
        videoInsertIndex: 0,
        imageDataUrls: photos,
        communityMediaHtml: video,
      }),
    ],
  });
  assert.match(videoFirst, /clip\.mp4[\s\S]*first\.jpg[\s\S]*second\.jpg/);

  const videoLast = buildTweetHtmlSnippet({
    ...createInitialState(),
    posts: [
      createPost({
        mediaLayout: "vertical",
        videoInsertIndex: 2,
        imageDataUrls: photos,
        communityMediaHtml: video,
      }),
    ],
  });
  assert.match(videoLast, /first\.jpg[\s\S]*second\.jpg[\s\S]*clip\.mp4/);

  const gridMid = buildTweetHtmlSnippet({
    ...createInitialState(),
    posts: [
      createPost({
        mediaLayout: "grid",
        videoInsertIndex: 1,
        imageDataUrls: photos,
        communityMediaHtml: video,
      }),
    ],
  });
  assert.match(gridMid, /first\.jpg[\s\S]*second\.jpg[\s\S]*clip\.mp4/);
});

test("local data-URL video thumbnail flagged with isVideoThumbnail is omitted when Ruliweb video is set", () => {
  const result = buildTweetHtmlExport({
    ...createInitialState(),
    posts: [
      createPost({
        imageDataUrls: [
          {
            src: "data:image/png;base64,iVBORw0KGgo=",
            visible: true,
            isVideoThumbnail: true,
          },
        ],
        communityMediaHtml:
          '<video src="https://example.com/clip.mp4"></video>',
      }),
    ],
  });

  assert.equal(result.omittedLocalImages, 0);
  assert.match(result.html, /clip\.mp4/);
});

test("community media extraction follows document order and recognizes video sources", () => {
  assert.deepEqual(
    parseCommunityMediaTags(`
      <!-- <img src="https://example.com/comment.jpg"> -->
      <div title='<img src="https://example.com/attribute.jpg">'>
      <picture><source src="https://example.com/picture.jpg"></picture>
      <video poster="https://example.com/poster.jpg">
        <source src="//example.com/clip.mp4?a=1&amp;b=2">
        <source src="https://example.com/clip.webm">
      </video><img src="https://example.com/last.jpg">
    `),
    [{ type: "video", src: "https://example.com/clip.mp4?a=1&b=2" }],
  );
  assert.deepEqual(
    parseCommunityMediaTags(
      '<a href="https://example.com/link"><img data-src="https://example.com/lazy.jpg" src="https://example.com/first.jpg"></a><video src="https://example.com/clip.mp4"></video>',
    ),
    [{ type: "image", src: "https://example.com/first.jpg" }],
  );
  assert.deepEqual(
    parseCommunityMediaTags('<a href="https://example.com/link">링크</a>'),
    [],
  );
  assert.deepEqual(parseCommunityMediaTags("https://example.com/clip.mp4"), [
    { type: "video", src: "https://example.com/clip.mp4" },
  ]);
});

test("reordered and individual exports keep each post’s media and omit pending links", () => {
  const first = createPost({
    tweetText: "@someone 첫 글",
    quoteText: "첫 글의 인용",
    communityMediaHtml: '<img src="https://example.com/first.png">',
    imageDataUrls: ["https://example.com/replaced.jpg"],
  });
  const second = createPost({
    tweetText: "@other 두 번째 글",
    communityMediaHtml: '<video src="https://example.com/second.mp4"></video>',
  });
  const state = {
    ...createInitialState(),
    threadLayout: "merged",
    showAllQuotes: true,
    posts: [
      second,
      { pendingUrl: "https://x.com/pending/status/1234567" },
      first,
    ],
  };
  const result = buildTweetHtmlExport(state);
  assert.equal(result.communityMediaCount, 2);
  assert.match(
    result.html,
    /@other 두 번째 글[\s\S]*second\.mp4[\s\S]*@someone 첫 글[\s\S]*first\.png[\s\S]*첫 글의 인용/,
  );
  assert.doesNotMatch(result.html, /replaced\.jpg|1234567/);
  assert.doesNotMatch(buildTweetHtmlExport(state, first).html, /second\.mp4/);
  assert.doesNotMatch(buildTweetHtmlExport(state, second).html, /first\.png/);
});

test("synced community media preserves reordered editor positions and visibility in HTML export", () => {
  const reorderedMixed = buildTweetHtmlExport({
    ...createInitialState(),
    posts: [
      createPost({
        mediaLayout: "grid",
        communityMediaHtml:
          '<video src="https://i1.ruliweb.com/ori/clip.mp4"></video>',
        imageDataUrls: [
          {
            src: "https://i1.ruliweb.com/ori/clip.mp4",
            remoteUrl: "https://i1.ruliweb.com/ori/clip.mp4",
            visible: true,
            mediaType: "video",
            source: "community",
          },
          { src: "https://pbs.twimg.com/media/photo-a.jpg", visible: true },
          { src: "https://pbs.twimg.com/media/photo-b.jpg", visible: true },
        ],
      }),
    ],
  });
  assert.equal(reorderedMixed.communityMediaCount, 1);
  assert.match(
    reorderedMixed.html,
    /clip\.mp4[\s\S]*photo-a\.jpg[\s\S]*photo-b\.jpg/,
  );

  const movedAfterPhotos = buildTweetHtmlExport({
    ...createInitialState(),
    posts: [
      createPost({
        mediaLayout: "vertical",
        communityMediaHtml: '<img src="https://i1.ruliweb.com/ori/added.png">',
        imageDataUrls: [
          { src: "https://pbs.twimg.com/media/photo-a.jpg", visible: true },
          {
            src: "https://i1.ruliweb.com/ori/added.png",
            remoteUrl: "https://i1.ruliweb.com/ori/added.png",
            visible: true,
            source: "community",
          },
          { src: "https://pbs.twimg.com/media/photo-b.jpg", visible: true },
        ],
      }),
    ],
  });
  assert.equal(movedAfterPhotos.communityMediaCount, 1);
  assert.match(
    movedAfterPhotos.html,
    /photo-a\.jpg[\s\S]*added\.png[\s\S]*photo-b\.jpg/,
  );

  const hiddenVideo = buildTweetHtmlExport({
    ...createInitialState(),
    posts: [
      createPost({
        communityMediaHtml:
          '<video src="https://i1.ruliweb.com/ori/hidden.mp4"></video>',
        imageDataUrls: [
          {
            src: "https://i1.ruliweb.com/ori/hidden.mp4",
            remoteUrl: "https://i1.ruliweb.com/ori/hidden.mp4",
            visible: false,
            mediaType: "video",
            source: "community",
          },
          { src: "https://pbs.twimg.com/media/only-photo.jpg", visible: true },
        ],
      }),
    ],
  });
  assert.equal(hiddenVideo.communityMediaCount, 0);
  assert.doesNotMatch(hiddenVideo.html, /hidden\.mp4/);
  assert.match(hiddenVideo.html, /only-photo\.jpg/);
});

test("HTML export renders blue, gold, and gray verified badges for posts and quotes", () => {
  const blueAndGold = buildTweetHtmlSnippet({
    ...createInitialState(),
    showAllQuotes: true,
    posts: [
      createPost({
        authorName: "파란딱지",
        authorVerifiedType: "blue",
        quoteAuthorName: "금딱지",
        quoteAuthorVerifiedType: "gold",
        quoteText: "인용 내용",
      }),
    ],
  });
  assert.match(blueAndGold, /aria-label="인증 계정"[\s\S]*fill="#1d9bf0"/);
  assert.match(blueAndGold, /aria-label="공식 조직 계정"[\s\S]*fill="#e2a817"/);

  const gray = buildTweetHtmlSnippet({
    ...createInitialState(),
    posts: [
      createPost({
        authorName: "정부기관",
        authorVerifiedType: "gray",
      }),
    ],
  });
  assert.match(gray, /aria-label="정부·기관 계정"[\s\S]*fill="#829aab"/);

  const none = buildTweetHtmlSnippet({
    ...createInitialState(),
    posts: [createPost({ authorName: "일반", authorVerifiedType: "" })],
  });
  assert.doesNotMatch(none, /인증 계정|공식 조직 계정|정부·기관 계정/);
});
