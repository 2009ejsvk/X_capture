import assert from "node:assert/strict";
import test from "node:test";
import {
  buildTweetHtmlExport,
  buildTweetHtmlSnippet,
  escapeHtml,
  parseCommunityMediaTags,
} from "../src/capture/html-export.js";
import {
  createInitialState,
  createReplyParentState,
} from "../src/domain/tweet-model.js";
import { getOrderedPosts, movePost } from "../src/domain/post-order.js";

test("escapeHtml escapes special HTML characters", () => {
  assert.equal(
    escapeHtml(`<script>alert("x" & 'y')</script>`),
    "&lt;script&gt;alert(&quot;x&quot; &amp; &#39;y&#39;)&lt;/script&gt;",
  );
});

test("buildTweetHtmlSnippet generates inline-styled div card without table or style tags", () => {
  const state = {
    ...createInitialState(),
    authorName: "테스터 <1>",
    authorHandle: "@tester",
    tweetText: "첫째 줄\n둘째 줄 https://example.com/post",
    translationText: "번역 텍스트",
    tweetDate: "오전 11:55 · 2026년 12월 9일",
    sourceUrl: "https://x.com/tester/status/1234567890",
    profileImageSrc: "https://pbs.twimg.com/profile_images/test_400x400.jpg",
    replyCount: "12",
    retweetCount: "34",
    likeCount: "567",
    bookmarkCount: "8",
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

test("buildTweetHtmlSnippet renders quote card and respects preview text mode", () => {
  const longText = "가".repeat(200);
  const state = {
    ...createInitialState(),
    showQuote: true,
    quoteAuthorName: "원문 작성자",
    quoteAuthorHandle: "@quoted",
    quoteText: longText,
    quoteTextMode: "preview",
  };

  const html = buildTweetHtmlSnippet(state);

  assert.match(html, /원문 작성자/);
  assert.match(html, /@quoted/);
  assert.match(html, /…/);
  assert.doesNotMatch(html, new RegExp(longText));
});

test("buildTweetHtmlSnippet orders reply parents chronologically and merges same-author continuations", () => {
  const state = {
    ...createInitialState(),
    authorName: "작성자",
    authorHandle: "@same",
    tweetText: "마지막 글",
    threadLayout: "merged",
    replyParents: [
      createReplyParentState({
        authorName: "작성자",
        authorHandle: "@same",
        text: "두 번째 글",
      }),
      createReplyParentState({
        authorName: "작성자",
        authorHandle: "@same",
        text: "첫 번째 글",
      }),
    ],
  };

  const html = buildTweetHtmlSnippet(state);

  const firstIndex = html.indexOf("첫 번째 글");
  const secondIndex = html.indexOf("두 번째 글");
  const lastIndex = html.indexOf("마지막 글");
  assert.ok(
    firstIndex > -1 && secondIndex > firstIndex && lastIndex > secondIndex,
  );
  // 같은 작성자 스레드 합치기에서는 작성자 핸들이 한 번만 헤더에 나온다.
  assert.equal((html.match(/@same/g) || []).length, 1);
});

test("buildTweetHtmlSnippet includes visible media images and excludes hidden ones", () => {
  const state = {
    ...createInitialState(),
    mediaLayout: "grid",
    imageDataUrls: [
      { src: "https://pbs.twimg.com/media/one.jpg", visible: true },
      { src: "https://pbs.twimg.com/media/hidden.jpg", visible: false },
      { src: "https://pbs.twimg.com/media/two.jpg", visible: true },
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
    imageDataUrls: [
      { src: "data:image/png;base64,iVBORw0KGgo=", visible: true },
      { src: "https://pbs.twimg.com/media/remote.jpg", visible: true },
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
    imageDataUrls: [
      { src: "https://pbs.twimg.com/media/thumb-only.jpg", visible: true },
    ],
    communityMediaHtml: ruliwebSnippet,
  });

  assert.equal(result.communityMediaCount, 1);
  assert.match(
    result.html,
    /<video[^>]*src="https:\/\/i1\.ruliweb\.com\/ori\/26\/12\/09\/1a258e4df095a0975\.mp4"/,
  );
  assert.doesNotMatch(result.html, /sample\.png/);
  // 커뮤니티 업로드 미디어가 지정되면 기존 기본 썸네일과 중복되지 않는다.
  assert.doesNotMatch(result.html, /thumb-only\.jpg/);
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

test("whole and individual HTML exports use the media of the corresponding post", () => {
  const state = {
    ...createInitialState(),
    threadLayout: "merged",
    multiPost: true,
    tweetText: "@main 마지막 글",
    communityMediaHtml: '<video src="https://example.com/main.mp4"></video>',
    replyParents: [
      {
        ...createReplyParentState({
          linkedPost: true,
          text: "@someone 첫 글",
          communityMediaHtml: '<img src="https://example.com/first.png">',
          dataUrls: ["https://example.com/replaced.jpg"],
        }),
        linkedPost: true,
        quote: { quoteText: "첫 글의 인용" },
      },
    ],
  };
  const result = buildTweetHtmlExport(state);
  assert.equal(result.communityMediaCount, 2);
  assert.match(
    result.html,
    /@someone 첫 글[\s\S]*first\.png[\s\S]*첫 글의 인용[\s\S]*@main 마지막 글[\s\S]*main\.mp4/,
  );
  assert.doesNotMatch(result.html, /replaced\.jpg/);
  const first = buildTweetHtmlExport(state, 0);
  assert.equal(first.communityMediaCount, 1);
  assert.match(first.html, /first\.png/);
  assert.doesNotMatch(first.html, /main\.mp4/);
  const main = buildTweetHtmlExport(state, "main");
  assert.equal(main.communityMediaCount, 1);
  assert.match(main.html, /main\.mp4/);
  assert.doesNotMatch(main.html, /first\.png/);
});

test("reordering keeps edits with the main and linked posts and skips pending links", () => {
  const state = {
    ...createInitialState(),
    tweetText: "Primary body",
    communityMediaHtml: '<img src="https://example.com/main.png">',
    replyParents: [
      { pendingUrl: "https://x.com/pending/status/1234567" },
      {
        linkedPost: true,
        text: "Linked body",
        communityMediaHtml:
          '<video src="https://example.com/linked.mp4"></video>',
      },
    ],
  };
  assert.deepEqual(
    getOrderedPosts(state).map(({ target }) => target),
    [1, 0, "main"],
  );
  assert.equal(movePost(state, "main", -1), "main");
  assert.equal(movePost(state, "main", -1), "main");
  assert.equal(movePost(state, "main", -1), null);
  const result = buildTweetHtmlExport(state);
  assert.match(
    result.html,
    /Primary body[\s\S]*main\.png[\s\S]*Linked body[\s\S]*linked\.mp4/,
  );
  assert.doesNotMatch(result.html, /1234567/);
  assert.equal(result.communityMediaCount, 2);
});
