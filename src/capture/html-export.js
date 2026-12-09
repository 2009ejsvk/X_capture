import {
  formatQuoteText,
  hasRenderableReply,
} from "../domain/tweet-model.js?v=vertical-fill-20261203";
import {
  getVisibleMediaSrcs,
  normalizeMediaLayout,
} from "../media.js?v=vertical-fill-20261203";
import { resolveSourceMeta } from "../render/source-meta.js?v=vertical-fill-20261203";
import { tokenizeTextLinks } from "../render/text.js?v=vertical-fill-20261203";
import { tweetActionIconPaths } from "../render/tweet-action-icons.js?v=vertical-fill-20261203";
import {
  normalizeHandle,
  stripLeadingReplyMentions,
  toDisplayText,
} from "../utils.js?v=vertical-fill-20261203";

const FONT_STACK =
  "-apple-system,BlinkMacSystemFont,'Noto Sans KR','Malgun Gothic',sans-serif";
const CARD_BORDER = "rgba(128,128,128,0.32)";
const DIVIDER_BORDER = "rgba(128,128,128,0.2)";
const SUBTLE_SURFACE = "rgba(128,128,128,0.08)";
const ACCENT_COLOR = "#1d9bf0";

export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function isSafeImageSrc(value) {
  const src = String(value || "").trim();
  return /^(https?:\/\/|data:image\/)/i.test(src);
}

function isSafeHttpUrl(value) {
  const url = String(value || "").trim();
  return /^https?:\/\//i.test(url);
}

function formatRichTextHtml(value) {
  const display = toDisplayText(value);
  return tokenizeTextLinks(display)
    .map((token) => {
      if (token.type === "link" && isSafeHttpUrl(token.value)) {
        const escaped = escapeHtml(token.value);
        return `<a href="${escaped}" target="_blank" rel="noopener noreferrer" style="color:${ACCENT_COLOR};text-decoration:none;word-break:break-all;">${escaped}</a>`;
      }
      return escapeHtml(token.value).replace(/\r?\n/g, "<br>");
    })
    .join("");
}

function renderAvatarHtml(src, initialSeed, size = 42) {
  const initial = escapeHtml(
    String(initialSeed || "X")
      .trim()
      .charAt(0)
      .toUpperCase() || "X",
  );
  if (isSafeImageSrc(src)) {
    return `<div style="width:${size}px;height:${size}px;min-width:${size}px;max-width:${size}px;max-height:${size}px;border-radius:50%;overflow:hidden;flex-shrink:0;"><img src="${escapeHtml(src)}" width="${size}" height="${size}" alt="" style="width:${size}px;height:${size}px;max-width:${size}px;max-height:${size}px;border-radius:50%;object-fit:cover;display:block;" /></div>`;
  }
  const fontSize = Math.max(12, Math.round(size * 0.42));
  return `<div style="width:${size}px;height:${size}px;min-width:${size}px;max-width:${size}px;max-height:${size}px;border-radius:50%;background:${ACCENT_COLOR};color:#ffffff;font-weight:700;font-size:${fontSize}px;display:flex;align-items:center;justify-content:center;flex-shrink:0;">${initial}</div>`;
}

function renderMediaHtml(srcs, layout, altPrefix) {
  if (!srcs.length) {
    return "";
  }

  const normalizedLayout = normalizeMediaLayout(layout);
  const safeSrcs = srcs.filter(isSafeImageSrc);
  if (!safeSrcs.length) {
    return "";
  }

  if (normalizedLayout === "vertical" || safeSrcs.length === 1) {
    const items = safeSrcs
      .map(
        (src, index) =>
          `<img src="${escapeHtml(src)}" alt="${escapeHtml(altPrefix)} ${index + 1}" style="width:100%;height:auto;border-radius:12px;display:block;border:1px solid ${DIVIDER_BORDER};" />`,
      )
      .join("");
    return `<div style="display:flex;flex-direction:column;gap:8px;margin-bottom:12px;">${items}</div>`;
  }

  let itemWidth = "calc(50% - 3px)";
  if (normalizedLayout === "row") {
    itemWidth = `calc(${(100 / safeSrcs.length).toFixed(4)}% - 5px)`;
  } else if (normalizedLayout === "row-5") {
    const columns = Math.min(5, safeSrcs.length);
    itemWidth = `calc(${(100 / columns).toFixed(4)}% - 5px)`;
  }

  const items = safeSrcs
    .map(
      (src, index) =>
        `<div style="flex:0 0 ${itemWidth};box-sizing:border-box;"><img src="${escapeHtml(src)}" alt="${escapeHtml(altPrefix)} ${index + 1}" style="width:100%;height:auto;border-radius:10px;display:block;border:1px solid ${DIVIDER_BORDER};" /></div>`,
    )
    .join("");

  return `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px;align-items:flex-start;">${items}</div>`;
}

function renderActionIconHtml(pathData, count) {
  return `<span style="display:inline-flex;align-items:center;gap:5px;"><svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" style="display:block;flex-shrink:0;"><path d="${pathData}"></path></svg><span>${escapeHtml(count)}</span></span>`;
}

function renderActionsHtml(metrics) {
  return `<div style="display:flex;justify-content:space-between;align-items:center;padding:10px 4px;border-top:1px solid ${DIVIDER_BORDER};font-size:13px;opacity:0.75;">${renderActionIconHtml(tweetActionIconPaths.reply, metrics.replyCount)}${renderActionIconHtml(tweetActionIconPaths.retweet, metrics.retweetCount)}${renderActionIconHtml(tweetActionIconPaths.like, metrics.likeCount)}${renderActionIconHtml(tweetActionIconPaths.bookmark, metrics.bookmarkCount)}</div>`;
}

function renderFooterHtml(tweetDate, sourceUrl) {
  const dateLabel = String(tweetDate || "").trim() || "날짜";
  const { sourceHost } = resolveSourceMeta(sourceUrl);
  const metaLine = `<div style="font-size:12px;opacity:0.68;">${escapeHtml(dateLabel)} · ${escapeHtml(sourceHost)}</div>`;
  // 커뮤니티(루리웹 등)에서 https://x.com/... 링크가 자동 트윗 임베드로 중복 변환되는 것을 막기 위해
  // 프로토콜을 뺀 표시용 출처 텍스트로 출력한다.
  const trimmedUrl = String(sourceUrl || "").trim();
  const displayUrl = trimmedUrl.replace(/^https?:\/\//i, "");
  const urlLine = displayUrl
    ? `<div style="margin-top:4px;font-size:11px;opacity:0.62;word-break:break-all;">${escapeHtml(displayUrl)}</div>`
    : "";

  return `<div style="padding-top:8px;border-top:1px solid ${DIVIDER_BORDER};">${metaLine}${urlLine}</div>`;
}

function renderQuoteHtml(state) {
  if (!state.showQuote) {
    return "";
  }

  const quoteName = String(state.quoteAuthorName || "").trim();
  const quoteHandle = normalizeHandle(state.quoteAuthorHandle, "");
  const quoteText = formatQuoteText(state.quoteText, state.quoteTextMode);
  const quoteMedia = state.showQuoteMedia
    ? getVisibleMediaSrcs(state.quoteDataUrls)
    : [];

  if (!quoteName && !quoteHandle && !quoteText && !quoteMedia.length) {
    return "";
  }

  const avatarHtml = isSafeImageSrc(state.quoteAuthorProfileImageSrc)
    ? renderAvatarHtml(
        state.quoteAuthorProfileImageSrc,
        quoteName || quoteHandle || "X",
        22,
      )
    : "";

  const headHtml =
    quoteName || quoteHandle
      ? `<div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;">${avatarHtml}<div style="font-size:13px;line-height:1.3;"><span style="font-weight:700;">${escapeHtml(toDisplayText(quoteName || "인용 글"))}</span>${quoteHandle ? ` <span style="opacity:0.7;">${escapeHtml(toDisplayText(quoteHandle))}</span>` : ""}</div></div>`
      : "";

  const textHtml = quoteText
    ? `<div style="font-size:14px;line-height:1.5;word-break:break-word;margin-bottom:${quoteMedia.length ? "10px" : "0"};">${formatRichTextHtml(quoteText)}</div>`
    : "";

  const mediaHtml = renderMediaHtml(
    quoteMedia,
    state.quoteMediaLayout,
    "인용 트윗 이미지",
  );

  return `<div style="border:1px solid ${CARD_BORDER};border-radius:12px;padding:12px;margin-bottom:12px;">${headHtml}${textHtml}${mediaHtml}</div>`;
}

function renderPostBlockHtml(post, options = {}) {
  const {
    compactHeader = false,
    showActions = true,
    showFooter = true,
    isContinuation = false,
    quoteHtml = "",
  } = options;

  const displayName = String(post.authorName || "").trim() || "X User";
  const handle = normalizeHandle(post.authorHandle, "");
  const initialSeed = displayName || handle.replace(/^@/, "") || "X";
  const text = String(post.text || "").trim();
  const translation = String(post.translationText || "").trim();
  const mediaHtml = renderMediaHtml(
    post.media || [],
    post.mediaLayout,
    "트윗 이미지",
  );

  const headHtml = compactHeader
    ? ""
    : `<div style="display:flex;align-items:center;gap:10px;margin-bottom:12px;">${renderAvatarHtml(post.avatarSrc, initialSeed, 42)}<div style="min-width:0;line-height:1.3;"><div style="font-weight:700;font-size:15px;word-break:break-word;">${escapeHtml(toDisplayText(displayName))}</div>${handle ? `<div style="font-size:13px;opacity:0.7;word-break:break-word;">${escapeHtml(toDisplayText(handle))}</div>` : ""}</div><div style="margin-left:auto;opacity:0.6;font-weight:700;flex-shrink:0;">···</div></div>`;

  const bodyHtml = text
    ? `<div style="font-size:15px;line-height:1.58;word-break:break-word;margin-bottom:12px;">${formatRichTextHtml(text)}</div>`
    : "";

  const translationHtml = translation
    ? `<div style="background:${SUBTLE_SURFACE};border-left:3px solid ${ACCENT_COLOR};border-radius:8px;padding:10px 12px;margin-bottom:12px;font-size:15px;line-height:1.55;word-break:break-word;">${formatRichTextHtml(translation)}</div>`
    : "";

  const actionsHtml = showActions ? renderActionsHtml(post) : "";
  const footerHtml = showFooter
    ? renderFooterHtml(post.tweetDate, post.sourceUrl)
    : "";

  const blockStyle = isContinuation
    ? `padding-top:12px;margin-top:12px;border-top:1px solid ${DIVIDER_BORDER};`
    : "";

  return `<div${blockStyle ? ` style="${blockStyle}"` : ""}>${headHtml}${bodyHtml}${translationHtml}${mediaHtml}${quoteHtml}${actionsHtml}${footerHtml}</div>`;
}

function handleKey(value) {
  return normalizeHandle(value, "").replace(/^@/, "").toLowerCase();
}

function buildOrderedPosts(state) {
  const posts = [];

  if (
    state.showReply &&
    Array.isArray(state.replyParents) &&
    state.replyParents.length
  ) {
    for (let index = state.replyParents.length - 1; index >= 0; index -= 1) {
      const item = state.replyParents[index];
      if (!item || item.visible === false || !hasRenderableReply(item)) {
        continue;
      }

      posts.push({
        isMain: false,
        authorName: String(item.authorName || "").trim() || "답글",
        authorHandle: normalizeHandle(item.authorHandle, ""),
        avatarSrc: String(item.authorProfileImageSrc || "").trim(),
        text: stripLeadingReplyMentions(
          String(item.text || "").replace(/\r\n/g, "\n"),
        ).trim(),
        translationText: String(item.translationText || "")
          .replace(/\r\n/g, "\n")
          .trim(),
        media: state.showReplyMedia ? getVisibleMediaSrcs(item.dataUrls) : [],
        mediaLayout: normalizeMediaLayout(item.mediaLayout),
        replyCount: String(item.replyCount || "").trim() || "0",
        retweetCount: String(item.retweetCount || "").trim() || "0",
        likeCount: String(item.likeCount || "").trim() || "0",
        bookmarkCount: String(item.bookmarkCount || "").trim() || "0",
        tweetDate: String(item.tweetDate || "").trim() || "날짜",
        sourceUrl: String(item.sourceUrl || "").trim(),
      });
    }
  }

  posts.push({
    isMain: true,
    authorName: String(state.authorName || "").trim() || "X User",
    authorHandle: normalizeHandle(state.authorHandle, "@x"),
    avatarSrc: String(state.profileImageSrc || "").trim(),
    text: String(state.tweetText || "")
      .replace(/\r\n/g, "\n")
      .trim(),
    translationText: String(state.translationText || "")
      .replace(/\r\n/g, "\n")
      .trim(),
    media: getVisibleMediaSrcs(state.imageDataUrls),
    mediaLayout: normalizeMediaLayout(state.mediaLayout),
    replyCount: String(state.replyCount || "").trim() || "0",
    retweetCount: String(state.retweetCount || "").trim() || "0",
    likeCount: String(state.likeCount || "").trim() || "0",
    bookmarkCount: String(state.bookmarkCount || "").trim() || "0",
    tweetDate: String(state.tweetDate || "").trim() || "날짜",
    sourceUrl: String(state.sourceUrl || "").trim(),
  });

  return posts;
}

export function buildTweetHtmlSnippet(state = {}) {
  const posts = buildOrderedPosts(state);
  const quoteHtml = renderQuoteHtml(state);
  const isMerged = state.threadLayout === "merged" && posts.length > 1;
  const cardStyle = `border:1px solid ${CARD_BORDER};border-radius:16px;padding:16px;box-sizing:border-box;`;

  let innerHtml = "";
  if (isMerged) {
    const blocks = posts
      .map((post, index) => {
        const previous = index > 0 ? posts[index - 1] : null;
        const isLast = index === posts.length - 1;
        const sameAuthor =
          previous &&
          handleKey(previous.authorHandle) &&
          handleKey(previous.authorHandle) === handleKey(post.authorHandle);
        return renderPostBlockHtml(post, {
          compactHeader: Boolean(sameAuthor),
          showActions: isLast,
          showFooter: isLast,
          isContinuation: index > 0,
          quoteHtml: post.isMain ? quoteHtml : "",
        });
      })
      .join("");
    innerHtml = `<div style="${cardStyle}">${blocks}</div>`;
  } else {
    innerHtml = posts
      .map((post, index) => {
        const marginBottom =
          index < posts.length - 1 ? "margin-bottom:12px;" : "";
        const content = renderPostBlockHtml(post, {
          quoteHtml: post.isMain ? quoteHtml : "",
        });
        return `<div style="${cardStyle}${marginBottom}">${content}</div>`;
      })
      .join("");
  }

  return `<div style="max-width:520px;margin:12px auto;font-family:${FONT_STACK};box-sizing:border-box;">${innerHtml}</div>`;
}
