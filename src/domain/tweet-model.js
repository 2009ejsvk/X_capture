import {
  currentDateTimeLabel,
  normalizeHandle,
  stripLeadingReplyMentions,
} from "../utils.js?v=verified-badge-20261213";
import {
  DEFAULT_MEDIA_LAYOUT,
  normalizeMediaItems,
  normalizeMediaLayout,
} from "../media.js?v=verified-badge-20261213";
import { createDefaultCaptureSettings } from "./capture-settings.js?v=verified-badge-20261213";

// 한 번에 거슬러 올라가는 이전 글의 최대 개수. 글 하나당 요청이 하나씩 나간다.
export const MAX_REPLY_PARENTS = 20;
export const EMPTY_POST_TEXT = "캡처할 트윗 본문이 여기에 표시됩니다.";

export function normalizeVerifiedType(value) {
  const type = String(value || "")
    .trim()
    .toLowerCase();
  if (["blue", "individual", "legacy", "verified"].includes(type)) {
    return "blue";
  }
  if (["gold", "organization", "business"].includes(type)) {
    return "gold";
  }
  if (["gray", "grey", "government"].includes(type)) {
    return "gray";
  }
  return "";
}

export function createPost(values = {}) {
  return {
    visible: true,
    sourceUrl: "",
    inputUrl: "",
    authorName: "X User",
    authorHandle: "@x",
    authorVerifiedType: "",
    dateEdited: false,
    quoteAuthorName: "",
    quoteAuthorHandle: "",
    quoteAuthorVerifiedType: "",
    quoteAuthorProfileImageSrc: "",
    quoteAuthorProfileImageRemoteUrl: "",
    quoteText: "",
    quoteDataUrls: [],
    replyCount: "0",
    retweetCount: "0",
    likeCount: "0",
    bookmarkCount: "0",
    showQuote: true,
    showQuoteMedia: true,
    showImages: true,
    quoteTextMode: "full",
    quoteMediaLayout: DEFAULT_MEDIA_LAYOUT,
    tweetDate: currentDateTimeLabel(),
    tweetText: EMPTY_POST_TEXT,
    translationText: "",
    profileImageSrc: "",
    profileImageRemoteUrl: "",
    mediaLayout: DEFAULT_MEDIA_LAYOUT,
    imageDataUrls: [],
    videoUrls: [],
    videoInsertIndex: null,
    videoPosterSrc: "",
    videoPosterRemoteUrl: "",
    communityMediaHtml: "",
    ...values,
  };
}

export function createInitialState() {
  return {
    posts: [createPost()],
    threadLayout: "separate",
    showAllQuotes: false,
    ...createDefaultCaptureSettings(),
  };
}

export function createReplyParentState(meta = {}) {
  const text = String(meta.text || "").replace(/\r\n/g, "\n");
  return createPost({
    ...meta.quote,
    visible: meta.visible !== false,
    authorName: String(meta.authorName || "").trim(),
    authorHandle: normalizeHandle(meta.authorHandle, ""),
    authorVerifiedType: normalizeVerifiedType(meta.authorVerifiedType),
    tweetText: (meta.linkedPost
      ? text
      : stripLeadingReplyMentions(text)
    ).trim(),
    translationText: String(meta.translationText || "")
      .replace(/\r\n/g, "\n")
      .trim(),
    sourceUrl: String(meta.sourceUrl || "").trim(),
    inputUrl: String(meta.inputUrl || ""),
    tweetDate: String(meta.tweetDate || "").trim(),
    replyCount: String(meta.replyCount || "").trim() || "0",
    retweetCount: String(meta.retweetCount || "").trim() || "0",
    likeCount: String(meta.likeCount || "").trim() || "0",
    bookmarkCount: String(meta.bookmarkCount || "").trim() || "0",
    mediaLayout: normalizeMediaLayout(meta.mediaLayout),
    profileImageSrc: String(meta.authorProfileImageSrc || "").trim(),
    profileImageRemoteUrl: String(
      meta.authorProfileImageRemoteUrl || "",
    ).trim(),
    imageDataUrls: normalizeMediaItems(meta.dataUrls),
    communityMediaHtml: String(meta.communityMediaHtml || ""),
    showQuote: meta.showQuote !== false,
    showImages: meta.showImages !== false,
    videoUrls: meta.videoUrls || [],
    videoInsertIndex: Number.isInteger(meta.videoInsertIndex)
      ? meta.videoInsertIndex
      : null,
    videoPosterSrc: String(meta.videoPosterSrc || "").trim(),
    videoPosterRemoteUrl: String(meta.videoPosterRemoteUrl || "").trim(),
  });
}

export function hasRenderableReply(item) {
  return Boolean(
    String(item.communityMediaHtml || "").trim() ||
    String(item.tweetText || "").trim() ||
    String(item.translationText || "").trim() ||
    normalizeMediaItems(item.imageDataUrls).length ||
    hasQuoteContent(item),
  );
}

export function hasQuoteContent(quote) {
  return Boolean(
    quote &&
    (String(quote.quoteAuthorName || "").trim() ||
      String(quote.quoteAuthorHandle || "").trim() ||
      String(quote.quoteText || "").trim() ||
      String(quote.quoteAuthorProfileImageSrc || "").trim() ||
      normalizeMediaItems(quote.quoteDataUrls).length),
  );
}

export function getVisiblePostQuote(state, post) {
  return state.showAllQuotes !== false && post.showQuote !== false
    ? post
    : null;
}

export function hasPostEdits(post) {
  const blank = createPost();
  return Object.keys(blank).some((key) => {
    if (key === "tweetDate") {
      return false;
    }
    return Array.isArray(blank[key])
      ? post[key].length > 0
      : post[key] !== blank[key];
  });
}

export function restorePostDraft(draft) {
  const state = createInitialState();
  for (const key of Object.keys(state)) {
    if (key !== "posts" && draft[key] !== undefined) {
      state[key] = draft[key];
    }
  }
  if (Array.isArray(draft.posts) && draft.posts.length) {
    state.posts = draft.posts.map((post) =>
      post.pendingUrl ? post : createPost(post),
    );
    return state;
  }
  const first = state.posts[0];
  for (const key of Object.keys(first)) {
    if (draft[key] !== undefined) {
      first[key] = draft[key];
    }
  }
  first.dateEdited = Boolean(draft.hasManualPost);
  const posts = (draft.replyParents || [])
    .slice()
    .reverse()
    .map((item) =>
      item.pendingUrl
        ? item
        : createReplyParentState({
            ...item,
            visible: draft.showReply !== false && item.visible !== false,
            showImages: draft.showReplyMedia !== false,
          }),
    );
  const position = Number.isInteger(draft.mainPostPosition)
    ? draft.mainPostPosition
    : posts.length;
  posts.splice(Math.max(0, position), 0, first);
  state.posts = posts;
  return state;
}

export function normalizeQuoteTextMode(value) {
  return value === "preview" ? "preview" : "full";
}

export function formatQuoteText(text, mode, maxLength = 160) {
  const normalized = String(text || "")
    .replace(/\r\n/g, "\n")
    .trim();
  if (normalizeQuoteTextMode(mode) === "full") {
    return normalized;
  }

  const characters = Array.from(normalized);
  const limit = Math.max(1, Number(maxLength) || 160);
  if (characters.length <= limit) {
    return normalized;
  }

  return `${characters.slice(0, limit).join("").trimEnd()}…`;
}
