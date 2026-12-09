import {
  currentDateTimeLabel,
  normalizeHandle,
  stripLeadingReplyMentions,
} from "../utils.js?v=html-export-20261209";
import {
  DEFAULT_MEDIA_LAYOUT,
  normalizeMediaItems,
  normalizeMediaLayout,
} from "../media.js?v=html-export-20261209";
import { createDefaultCaptureSettings } from "./capture-settings.js?v=html-export-20261209";

// 한 번에 거슬러 올라가는 이전 글의 최대 개수. 글 하나당 요청이 하나씩 나간다.
export const MAX_REPLY_PARENTS = 20;

export function createInitialState() {
  return {
    sourceUrl: "",
    authorName: "X User",
    authorHandle: "@x",
    replyParents: [],
    quoteAuthorName: "",
    quoteAuthorHandle: "",
    quoteAuthorProfileImageSrc: "",
    quoteAuthorProfileImageRemoteUrl: "",
    quoteText: "",
    quoteDataUrls: [],
    replyCount: "0",
    retweetCount: "0",
    likeCount: "0",
    bookmarkCount: "0",
    showReply: true,
    showReplyMedia: true,
    threadLayout: "separate",
    showQuote: true,
    showQuoteMedia: true,
    quoteTextMode: "full",
    quoteMediaLayout: DEFAULT_MEDIA_LAYOUT,
    tweetDate: currentDateTimeLabel(),
    tweetText: "캡처할 트윗 본문이 여기에 표시됩니다.",
    translationText: "",
    profileImageSrc: "",
    profileImageRemoteUrl: "",
    mediaLayout: DEFAULT_MEDIA_LAYOUT,
    imageDataUrls: [],
    videoUrls: [],
    communityMediaHtml: "",
    ...createDefaultCaptureSettings(),
  };
}

export function createReplyParentState(meta = {}) {
  return {
    visible: meta.visible !== false,
    authorName: String(meta.authorName || "").trim(),
    authorHandle: normalizeHandle(meta.authorHandle, ""),
    text: stripLeadingReplyMentions(
      String(meta.text || "").replace(/\r\n/g, "\n"),
    ).trim(),
    translationText: String(meta.translationText || "")
      .replace(/\r\n/g, "\n")
      .trim(),
    sourceUrl: String(meta.sourceUrl || "").trim(),
    tweetDate: String(meta.tweetDate || "").trim(),
    replyCount: String(meta.replyCount || "").trim() || "0",
    retweetCount: String(meta.retweetCount || "").trim() || "0",
    likeCount: String(meta.likeCount || "").trim() || "0",
    bookmarkCount: String(meta.bookmarkCount || "").trim() || "0",
    mediaLayout: normalizeMediaLayout(meta.mediaLayout),
    authorProfileImageSrc: String(meta.authorProfileImageSrc || "").trim(),
    authorProfileImageRemoteUrl: String(
      meta.authorProfileImageRemoteUrl || "",
    ).trim(),
    dataUrls: normalizeMediaItems(meta.dataUrls),
  };
}

export function hasRenderableReply(item) {
  return Boolean(
    String(item.text || "").trim() ||
    String(item.translationText || "").trim() ||
    normalizeMediaItems(item.dataUrls).length,
  );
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
