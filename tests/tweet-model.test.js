import assert from "node:assert/strict";
import test from "node:test";

import {
  createInitialState,
  createReplyParentState,
  formatQuoteText,
  hasRenderableReply,
  normalizeQuoteTextMode,
  restorePostDraft,
} from "../src/domain/tweet-model.js";

test("createInitialState exposes the expected defaults", () => {
  const state = createInitialState();

  assert.equal(state.posts[0].authorName, "X User");
  assert.equal(state.posts[0].authorHandle, "@x");
  assert.equal(state.threadLayout, "separate");
  assert.equal(state.showAllQuotes, false);
  assert.equal(state.posts[0].showQuote, true);
  assert.equal(state.posts[0].mediaLayout, "vertical");
  assert.equal(state.posts[0].quoteMediaLayout, "vertical");
  assert.equal(state.posts[0].quoteTextMode, "full");
  assert.equal(state.stylePreset, "classic");
  assert.equal(state.captureFontSize, "xlarge");
  assert.equal(state.captureFontFamily, "chirp");
  assert.equal(state.captureGameFontScope, "emphasis");
  assert.equal(state.captureOutlineWidth, "0");
  assert.equal(state.captureOutlineColor, "#000000");
  assert.equal(state.captureTextShadow, false);
  assert.equal(state.exportFormat, "png");
  assert.equal(state.exportScale, "auto");
  assert.deepEqual(state.posts[0].imageDataUrls, []);
});

test("createReplyParentState normalizes reply fields", () => {
  const reply = createReplyParentState({
    authorHandle: "handle",
    text: " @target hello\r\n ",
    dataUrls: ["a", "a", { url: "b", visible: false }],
  });

  assert.equal(reply.authorHandle, "@handle");
  assert.equal(reply.visible, true);
  assert.equal(reply.tweetText, "hello");
  assert.equal(reply.mediaLayout, "vertical");
  assert.deepEqual(reply.imageDataUrls, [
    { src: "a", visible: true },
    { src: "b", visible: false },
  ]);
});

test("createReplyParentState preserves hidden replies", () => {
  const reply = createReplyParentState({
    visible: false,
    text: "hidden",
  });

  assert.equal(reply.visible, false);
  assert.equal(hasRenderableReply(reply), true);
});

test("hasRenderableReply detects empty and non-empty replies", () => {
  assert.equal(hasRenderableReply(createReplyParentState()), false);
  assert.equal(
    hasRenderableReply(createReplyParentState({ text: "hi" })),
    true,
  );
  assert.equal(
    hasRenderableReply(createReplyParentState({ authorHandle: "target" })),
    false,
  );
});

test("formatQuoteText supports full and preview modes", () => {
  assert.equal(normalizeQuoteTextMode("unknown"), "full");
  assert.equal(formatQuoteText("full text", "full", 4), "full text");
  assert.equal(formatQuoteText("123456", "preview", 4), "1234…");
  assert.equal(formatQuoteText("1234", "preview", 4), "1234");
});

test("legacy drafts restore all posts in saved order with independent settings", () => {
  const state = restorePostDraft({
    authorName: "이전 에디터 글",
    tweetText: "편집한 본문",
    quoteText: "편집한 인용",
    showQuote: false,
    mainPostPosition: 1,
    threadLayout: "merged",
    showReplyMedia: false,
    replyParents: [
      { pendingUrl: "https://x.com/pending/status/123" },
      {
        text: "@someone 먼저 나온 글",
        linkedPost: true,
        translationText: "저장한 번역",
        dataUrls: ["https://example.com/one.png"],
        quote: { quoteText: "다른 인용" },
        communityMediaHtml: "<img src='https://example.com/community.png'>",
      },
    ],
  });
  assert.equal(state.posts[0].tweetText, "@someone 먼저 나온 글");
  assert.equal(state.posts[0].translationText, "저장한 번역");
  assert.equal(state.posts[0].showImages, false);
  assert.equal(
    state.posts[0].imageDataUrls[0].src,
    "https://example.com/one.png",
  );
  assert.match(state.posts[0].communityMediaHtml, /community\.png/);
  assert.equal(state.posts[0].quoteText, "다른 인용");
  assert.equal(state.posts[1].tweetText, "편집한 본문");
  assert.equal(state.posts[1].quoteText, "편집한 인용");
  assert.equal(state.posts[1].showQuote, false);
  assert.equal(state.posts[2].pendingUrl, "https://x.com/pending/status/123");
  assert.equal(state.threadLayout, "merged");
});

test("restoring a draft keeps explicit preferences and defaults missing ones", () => {
  const enabled = restorePostDraft({
    showAllQuotes: true,
    threadLayout: "merged",
    posts: [{ showQuote: false }],
  });
  assert.equal(enabled.showAllQuotes, true);
  assert.equal(enabled.threadLayout, "merged");
  assert.equal(enabled.posts[0].showQuote, false);
  const legacy = restorePostDraft({ posts: [{ quoteText: "quote" }] });
  assert.equal(legacy.showAllQuotes, false);
  assert.equal(legacy.threadLayout, "separate");
});
