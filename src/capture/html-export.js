import { normalizeCaptureFontSize } from "../domain/capture-settings.js?v=html-export-20261209";
import {
  formatQuoteText,
  hasRenderableReply,
} from "../domain/tweet-model.js?v=html-export-20261209";
import {
  getVisibleMediaItems,
  normalizeMediaLayout,
  resolveRemoteImageUrl,
} from "../media.js?v=html-export-20261209";
import { resolveSourceMeta } from "../render/source-meta.js?v=html-export-20261209";
import { tokenizeTextLinks } from "../render/text.js?v=html-export-20261209";
import { tweetActionIconPaths } from "../render/tweet-action-icons.js?v=html-export-20261209";
import {
  normalizeHandle,
  stripLeadingReplyMentions,
  toDisplayText,
} from "../utils.js?v=html-export-20261209";

const FONT_STACK =
  "-apple-system,BlinkMacSystemFont,'Noto Sans KR','Malgun Gothic',sans-serif";
const CARD_BORDER = "rgba(128,128,128,0.32)";
const DIVIDER_BORDER = "rgba(128,128,128,0.2)";
const SUBTLE_SURFACE = "rgba(128,128,128,0.08)";
const ACCENT_COLOR = "#1d9bf0";
const X_LOGO_PATH =
  "M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z";

const BODY_FONT_PX = {
  small: 16,
  default: 18,
  large: 20,
  xlarge: 21,
};

export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function isSafeHttpUrl(value) {
  const url = String(value || "").trim();
  return /^https?:\/\//i.test(url);
}

function toExportImageUrl(value, fallbackRemoteUrl = "") {
  if (isSafeHttpUrl(fallbackRemoteUrl)) {
    return String(fallbackRemoteUrl).trim();
  }
  const remoteUrl = resolveRemoteImageUrl(value);
  return isSafeHttpUrl(remoteUrl) ? remoteUrl : "";
}

export function parseCommunityMediaTags(rawInput) {
  const text = String(rawInput || "").trim();
  if (!text) {
    return [];
  }

  const items = [];
  const seen = new Set();
  const pushItem = (type, src) => {
    const cleaned = String(src || "")
      .trim()
      .replace(/&amp;/gi, "&");
    if (!isSafeHttpUrl(cleaned) || seen.has(cleaned)) {
      return;
    }
    seen.add(cleaned);
    items.push({ type, src: cleaned });
  };

  // <video ... src="..."> / <source ... src="..."> / <img ... src="..."> 태그 우선 추출
  const tagPattern =
    /<(video|source|img)\b[^>]*?\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/gi;
  let matchedAnyTag = false;
  for (const match of text.matchAll(tagPattern)) {
    matchedAnyTag = true;
    const tag = String(match[1] || "").toLowerCase();
    const src = match[2] || match[3] || match[4] || "";
    const isVideo =
      tag === "video" ||
      tag === "source" ||
      /\.(?:mp4|webm|mov)(?:$|[?#])/i.test(src);
    pushItem(isVideo ? "video" : "image", src);
  }

  // 태그 없이 URL만 줄 단위로 붙여넣은 경우도 지원
  if (!matchedAnyTag) {
    for (const match of text.matchAll(/https?:\/\/[^\s"'<>]+/gi)) {
      const url = match[0];
      const isVideo = /\.(?:mp4|webm|mov)(?:$|[?#])/i.test(url);
      pushItem(isVideo ? "video" : "image", url);
    }
  }

  return items;
}

function renderCommunityMediaHtml(items) {
  if (!Array.isArray(items) || !items.length) {
    return "";
  }

  const nodes = items
    .map((item, index) => {
      const safeSrc = escapeHtml(item.src);
      if (item.type === "video") {
        return `<video autoplay muted controls playsinline preload="metadata" src="${safeSrc}" style="width:100%;max-width:100%;border-radius:14px;display:block;border:1px solid ${DIVIDER_BORDER};"></video>`;
      }
      return `<img src="${safeSrc}" alt="첨부 이미지 ${index + 1}" style="width:100%;height:auto;border-radius:14px;display:block;border:1px solid ${DIVIDER_BORDER};" />`;
    })
    .join("");

  return `<div style="display:flex;flex-direction:column;gap:8px;margin-bottom:14px;">${nodes}</div>`;
}

function resolveBodyFontPx(captureFontSize) {
  const normalized = normalizeCaptureFontSize(captureFontSize);
  return BODY_FONT_PX[normalized] || BODY_FONT_PX.xlarge;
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

function renderAvatarHtml(src, initialSeed, size = 44, remoteUrl = "") {
  const initial = escapeHtml(
    String(initialSeed || "X")
      .trim()
      .charAt(0)
      .toUpperCase() || "X",
  );
  // 모바일 커뮤니티 CSS가 border-radius를 덮어써도 원형이 유지되도록 clip-path를 함께 적용한다.
  const circleBoxStyle = `width:${size}px;height:${size}px;min-width:${size}px;max-width:${size}px;max-height:${size}px;border-radius:9999px;clip-path:circle(50%);overflow:hidden;flex-shrink:0;`;
  const exportUrl = toExportImageUrl(src, remoteUrl);

  if (exportUrl) {
    return `<div style="${circleBoxStyle}"><img src="${escapeHtml(exportUrl)}" width="${size}" height="${size}" alt="" style="width:${size}px;height:${size}px;max-width:${size}px;max-height:${size}px;border-radius:9999px;clip-path:circle(50%);object-fit:cover;display:block;" /></div>`;
  }
  const fontSize = Math.max(12, Math.round(size * 0.42));
  return `<div style="${circleBoxStyle}background:linear-gradient(135deg,${ACCENT_COLOR},#0284c7);color:#ffffff;font-weight:700;font-size:${fontSize}px;display:flex;align-items:center;justify-content:center;">${initial}</div>`;
}

function renderXLogoHtml() {
  return `<span style="margin-left:auto;opacity:0.82;display:inline-flex;align-items:center;flex-shrink:0;"><svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" style="display:block;"><path d="${X_LOGO_PATH}"></path></svg></span>`;
}

function renderMediaHtml(mediaItems, layout, altPrefix, tracker) {
  if (!mediaItems.length) {
    return "";
  }

  const normalizedLayout = normalizeMediaLayout(layout);
  const safeSrcs = [];
  mediaItems.forEach((item) => {
    const src = typeof item === "string" ? item : item && item.src;
    const remoteUrl =
      typeof item === "object" && item ? item.remoteUrl || "" : "";
    const exportUrl = toExportImageUrl(src, remoteUrl);
    if (exportUrl) {
      safeSrcs.push(exportUrl);
    } else if (tracker && /^data:image\//i.test(String(src || "").trim())) {
      tracker.omittedLocalImages += 1;
    }
  });
  if (!safeSrcs.length) {
    return "";
  }

  if (normalizedLayout === "vertical" || safeSrcs.length === 1) {
    const items = safeSrcs
      .map(
        (src, index) =>
          `<img src="${escapeHtml(src)}" alt="${escapeHtml(altPrefix)} ${index + 1}" style="width:100%;height:auto;border-radius:14px;display:block;border:1px solid ${DIVIDER_BORDER};" />`,
      )
      .join("");
    return `<div style="display:flex;flex-direction:column;gap:8px;margin-bottom:14px;">${items}</div>`;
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
        `<div style="flex:0 0 ${itemWidth};box-sizing:border-box;"><img src="${escapeHtml(src)}" alt="${escapeHtml(altPrefix)} ${index + 1}" style="width:100%;height:auto;border-radius:12px;display:block;border:1px solid ${DIVIDER_BORDER};" /></div>`,
    )
    .join("");

  return `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:14px;align-items:flex-start;">${items}</div>`;
}

function renderActionIconHtml(pathData, count) {
  return `<span style="display:inline-flex;align-items:center;gap:5px;"><svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" style="display:block;flex-shrink:0;"><path d="${pathData}"></path></svg><small style="font-size:13px;line-height:1;">${escapeHtml(count)}</small></span>`;
}

function renderActionsHtml(metrics) {
  return `<div style="display:flex;justify-content:space-between;align-items:center;padding:11px 6px;opacity:0.72;">${renderActionIconHtml(tweetActionIconPaths.reply, metrics.replyCount)}${renderActionIconHtml(tweetActionIconPaths.retweet, metrics.retweetCount)}${renderActionIconHtml(tweetActionIconPaths.like, metrics.likeCount)}${renderActionIconHtml(tweetActionIconPaths.bookmark, metrics.bookmarkCount)}</div>`;
}

function renderTimestampHtml(tweetDate, sourceUrl) {
  const dateLabel = String(tweetDate || "").trim() || "날짜";
  const { sourceHost } = resolveSourceMeta(sourceUrl);
  return `<div style="padding:2px 0 11px 0;border-bottom:1px solid ${DIVIDER_BORDER};"><small style="font-size:13px;opacity:0.62;line-height:1.3;">${escapeHtml(dateLabel)} · ${escapeHtml(sourceHost)}</small></div>`;
}

function renderSourceUrlHtml(sourceUrl) {
  // 커뮤니티(루리웹 등)에서 https://x.com/... 링크가 자동 트윗 임베드로 중복 변환되는 것을 막기 위해
  // 프로토콜을 뺀 표시용 출처 텍스트로 출력한다.
  const trimmedUrl = String(sourceUrl || "").trim();
  const displayUrl = trimmedUrl.replace(/^https?:\/\//i, "");
  if (!displayUrl) {
    return "";
  }

  return `<div style="padding-top:8px;border-top:1px solid ${DIVIDER_BORDER};"><small style="font-size:11px;opacity:0.46;word-break:break-all;line-height:1.3;display:block;">${escapeHtml(displayUrl)}</small></div>`;
}

function renderQuoteHtml(state, tracker) {
  if (!state.showQuote) {
    return "";
  }

  const quoteName = String(state.quoteAuthorName || "").trim();
  const quoteHandle = normalizeHandle(state.quoteAuthorHandle, "");
  const quoteText = formatQuoteText(state.quoteText, state.quoteTextMode);
  const quoteMedia = state.showQuoteMedia
    ? getVisibleMediaItems(state.quoteDataUrls)
    : [];

  if (!quoteName && !quoteHandle && !quoteText && !quoteMedia.length) {
    return "";
  }

  const avatarHtml = toExportImageUrl(
    state.quoteAuthorProfileImageSrc,
    state.quoteAuthorProfileImageRemoteUrl,
  )
    ? renderAvatarHtml(
        state.quoteAuthorProfileImageSrc,
        quoteName || quoteHandle || "X",
        22,
        state.quoteAuthorProfileImageRemoteUrl,
      )
    : "";

  const headHtml =
    quoteName || quoteHandle
      ? `<div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;">${avatarHtml}<div style="line-height:1.3;"><b style="font-size:14px;font-weight:700;">${escapeHtml(toDisplayText(quoteName || "인용 글"))}</b>${quoteHandle ? ` <small style="font-size:12px;opacity:0.65;">${escapeHtml(toDisplayText(quoteHandle))}</small>` : ""}</div></div>`
      : "";

  const mediaHtml = renderMediaHtml(
    quoteMedia,
    state.quoteMediaLayout,
    "인용 트윗 이미지",
    tracker,
  );

  const textHtml = quoteText
    ? `<div style="line-height:1.5;word-break:break-word;margin-bottom:${mediaHtml ? "10px" : "0"};"><span style="font-size:15px;line-height:1.5;">${formatRichTextHtml(quoteText)}</span></div>`
    : "";

  return `<div style="border:1px solid ${CARD_BORDER};border-radius:14px;padding:12px 14px;margin-bottom:14px;">${headHtml}${textHtml}${mediaHtml}</div>`;
}

function renderPostBlockHtml(post, options = {}) {
  const {
    compactHeader = false,
    showActions = true,
    showFooter = true,
    isContinuation = false,
    quoteHtml = "",
    communityMediaHtml = "",
    bodyFontPx = BODY_FONT_PX.xlarge,
    tracker = null,
  } = options;

  const displayName = String(post.authorName || "").trim() || "X User";
  const handle = normalizeHandle(post.authorHandle, "");
  const initialSeed = displayName || handle.replace(/^@/, "") || "X";
  const text = String(post.text || "").trim();
  const translation = String(post.translationText || "").trim();
  // 사용자가 커뮤니티에 직접 올린 태그(<video>/<img ...>)를 입력했으면
  // 메인 트윗의 기본 썸네일/이미지 대신 해당 미디어를 카드 안에 바로 삽입한다.
  const mediaHtml = communityMediaHtml
    ? communityMediaHtml
    : renderMediaHtml(
        post.media || [],
        post.mediaLayout,
        "트윗 이미지",
        tracker,
      );

  const headHtml = compactHeader
    ? ""
    : `<div style="display:flex;align-items:center;gap:11px;margin-bottom:14px;">${renderAvatarHtml(post.avatarSrc, initialSeed, 44, post.avatarRemoteUrl)}<div style="min-width:0;line-height:1.28;"><b style="font-size:16px;font-weight:700;display:block;word-break:break-word;">${escapeHtml(toDisplayText(displayName))}</b>${handle ? `<small style="font-size:13px;opacity:0.65;display:block;word-break:break-word;margin-top:1px;">${escapeHtml(toDisplayText(handle))}</small>` : ""}</div>${renderXLogoHtml()}</div>`;

  // 모바일 커뮤니티에서 div font-size가 덮어씌워지는 경우를 대비해 span에 본문 크기를 직접 지정한다.
  const bodyHtml = text
    ? `<div style="line-height:1.58;word-break:break-word;margin-bottom:14px;"><span style="font-size:${bodyFontPx}px;line-height:1.58;">${formatRichTextHtml(text)}</span></div>`
    : "";

  const translationHtml = translation
    ? `<div style="background:${SUBTLE_SURFACE};border-left:3px solid ${ACCENT_COLOR};border-radius:10px;padding:11px 13px;margin-bottom:14px;line-height:1.55;word-break:break-word;"><span style="font-size:${bodyFontPx}px;line-height:1.55;">${formatRichTextHtml(translation)}</span></div>`
    : "";

  // 실제 X 상세 화면 순서: 본문/미디어/인용 -> 날짜·출처 -> 반응 수치 -> 출처 URL
  const timestampHtml = showFooter
    ? renderTimestampHtml(post.tweetDate, post.sourceUrl)
    : "";
  const actionsHtml = showActions ? renderActionsHtml(post) : "";
  const sourceUrlHtml = showFooter ? renderSourceUrlHtml(post.sourceUrl) : "";

  const blockStyle = isContinuation
    ? `padding-top:14px;margin-top:14px;border-top:1px solid ${DIVIDER_BORDER};`
    : "";

  return `<div${blockStyle ? ` style="${blockStyle}"` : ""}>${headHtml}${bodyHtml}${translationHtml}${mediaHtml}${quoteHtml}${timestampHtml}${actionsHtml}${sourceUrlHtml}</div>`;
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
        avatarRemoteUrl: String(item.authorProfileImageRemoteUrl || "").trim(),
        text: stripLeadingReplyMentions(
          String(item.text || "").replace(/\r\n/g, "\n"),
        ).trim(),
        translationText: String(item.translationText || "")
          .replace(/\r\n/g, "\n")
          .trim(),
        media: state.showReplyMedia ? getVisibleMediaItems(item.dataUrls) : [],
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
    avatarRemoteUrl: String(state.profileImageRemoteUrl || "").trim(),
    text: String(state.tweetText || "")
      .replace(/\r\n/g, "\n")
      .trim(),
    translationText: String(state.translationText || "")
      .replace(/\r\n/g, "\n")
      .trim(),
    media: getVisibleMediaItems(state.imageDataUrls),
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

export function buildTweetHtmlExport(state = {}) {
  const tracker = { omittedLocalImages: 0 };
  const posts = buildOrderedPosts(state);
  const quoteHtml = renderQuoteHtml(state, tracker);
  const communityMediaItems = parseCommunityMediaTags(state.communityMediaHtml);
  const communityMediaHtml = renderCommunityMediaHtml(communityMediaItems);
  const bodyFontPx = resolveBodyFontPx(state.captureFontSize);
  const isMerged = state.threadLayout === "merged" && posts.length > 1;
  const cardStyle = `border:1px solid ${CARD_BORDER};border-radius:16px;padding:18px 18px 14px;box-sizing:border-box;`;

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
          communityMediaHtml: post.isMain ? communityMediaHtml : "",
          bodyFontPx,
          tracker,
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
          communityMediaHtml: post.isMain ? communityMediaHtml : "",
          bodyFontPx,
          tracker,
        });
        return `<div style="${cardStyle}${marginBottom}">${content}</div>`;
      })
      .join("");
  }

  return {
    html: `<div style="max-width:540px;margin:12px auto;font-family:${FONT_STACK};box-sizing:border-box;">${innerHtml}</div>`,
    omittedLocalImages: tracker.omittedLocalImages,
    communityMediaCount: communityMediaItems.length,
  };
}

export function buildTweetHtmlSnippet(state = {}) {
  return buildTweetHtmlExport(state).html;
}
