import { normalizeCaptureFontSize } from "../domain/capture-settings.js?v=verified-badge-20261213";
import {
  formatQuoteText,
  getVisiblePostQuote,
} from "../domain/tweet-model.js?v=verified-badge-20261213";
import {
  getVisibleMediaItems,
  isVideoThumbnailUrl,
  normalizeMediaItems,
  normalizeMediaLayout,
  resolveRemoteImageUrl,
} from "../media.js?v=verified-badge-20261213";
import { resolveSourceMeta } from "../render/source-meta.js?v=verified-badge-20261213";
import { tokenizeTextLinks } from "../render/text.js?v=verified-badge-20261213";
import { tweetActionIconPaths } from "../render/tweet-action-icons.js?v=verified-badge-20261213";
import { renderVerifiedBadgeHtml } from "../render/verified-badge.js?v=verified-badge-20261213";
import {
  normalizeHandle,
  toDisplayText,
} from "../utils.js?v=verified-badge-20261213";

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

function isVideoThumbnailItem(item) {
  if (!item || typeof item !== "object") {
    return isVideoThumbnailUrl(item);
  }
  if (item.isVideoThumbnail === true) {
    return true;
  }
  const src = String(item.src || "").trim();
  const remoteUrl = String(item.remoteUrl || "").trim();
  return isVideoThumbnailUrl(toExportImageUrl(src, remoteUrl) || src);
}

export function parseCommunityMediaTags(rawInput) {
  const text = String(rawInput || "").trim();
  const tagPattern =
    /<!--[\s\S]*?(?:-->|$)|<(script|style|textarea|title|template)(?=[\s>])(?:"[^"]*"|'[^']*'|[^'">])*?>[\s\S]*?(?:<\/\1\s*>|$)|<(\/?[a-z][\w:-]*)(?=[\s/>])((?:"[^"]*"|'[^']*'|[^'">])*)>/gi;
  const attributePattern =
    /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  let inVideo = false;
  let hasMarkup = false;
  for (const [, , name, attributes] of text.matchAll(tagPattern)) {
    hasMarkup = true;
    const tag = name?.toLowerCase();
    if (tag === "video" || tag === "/video") {
      inVideo = tag === "video";
    }
    if (tag !== "video" && tag !== "img" && !(tag === "source" && inVideo)) {
      continue;
    }
    const source = [...attributes.matchAll(attributePattern)].find(
      ([, attribute]) => attribute.toLowerCase() === "src",
    );
    const src = (source?.[2] ?? source?.[3] ?? source?.[4] ?? "")
      .trim()
      .replace(/&(?:amp|#0*38|#x0*26);/gi, "&")
      .replace(/^\/\//, "https://");
    if (isSafeHttpUrl(src)) {
      return [{ type: tag === "img" ? "image" : "video", src }];
    }
  }

  // URL을 직접 붙여넣은 경우도 지원한다.
  const url = hasMarkup ? "" : text.match(/https?:\/\/[^\s"'<>]+/i)?.[0];
  if (url) {
    const type = /\.(?:mp4|webm|mov)(?:$|[?#])/i.test(url) ? "video" : "image";
    return [{ type, src: url }];
  }
  return [];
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

  const quoteBadgeHtml = renderVerifiedBadgeHtml(
    state.quoteAuthorVerifiedType,
    15,
  );
  const headHtml =
    quoteName || quoteHandle
      ? `<div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;">${avatarHtml}<div style="line-height:1.3;"><b style="font-size:14px;font-weight:700;display:inline-flex;align-items:center;gap:3px;vertical-align:middle;"><span>${escapeHtml(toDisplayText(quoteName || "인용 글"))}</span>${quoteBadgeHtml}</b>${quoteHandle ? ` <small style="font-size:12px;opacity:0.65;vertical-align:middle;">${escapeHtml(toDisplayText(quoteHandle))}</small>` : ""}</div></div>`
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

function renderSyncedMediaRuns(mediaItems, layout, tracker) {
  const hasVideo = mediaItems.some((item) => item.mediaType === "video");
  const filtered = hasVideo
    ? mediaItems.filter((item) => !isVideoThumbnailItem(item))
    : mediaItems;
  if (!filtered.length) {
    return "";
  }

  const parts = [];
  let imageRun = [];
  const flushImages = () => {
    if (!imageRun.length) {
      return;
    }
    parts.push(renderMediaHtml(imageRun, layout, "트윗 이미지", tracker));
    imageRun = [];
  };

  for (const item of filtered) {
    if (item.mediaType === "video") {
      flushImages();
      parts.push(renderCommunityMediaHtml([{ type: "video", src: item.src }]));
    } else {
      imageRun.push(item);
    }
  }
  flushImages();
  return parts.join("");
}

function renderPostMediaHtml(
  post,
  communityMediaItems,
  tracker,
  hasSyncedCommunity = false,
) {
  const mediaItems = post.media || [];
  if (hasSyncedCommunity) {
    return renderSyncedMediaRuns(mediaItems, post.mediaLayout, tracker);
  }
  if (!communityMediaItems.length) {
    return renderMediaHtml(
      mediaItems,
      post.mediaLayout,
      "트윗 이미지",
      tracker,
    );
  }

  const communityHtml = renderCommunityMediaHtml(communityMediaItems);
  const hasCommunityVideo = communityMediaItems.some(
    (item) => item.type === "video",
  );
  if (!hasCommunityVideo) {
    return communityHtml;
  }

  // 동영상만 있는 글에서 자동 추출된 영상 썸네일만 제거하고, 함께 첨부된 실제 사진은 유지한다.
  const remainingPhotos = mediaItems.filter(
    (item) => !isVideoThumbnailItem(item),
  );
  if (!remainingPhotos.length) {
    return communityHtml;
  }

  const normalizedLayout = normalizeMediaLayout(post.mediaLayout);
  const insertIndex = Number.isInteger(post.videoInsertIndex)
    ? Math.min(Math.max(post.videoInsertIndex, 0), remainingPhotos.length)
    : 0;

  if (insertIndex === 0) {
    return (
      communityHtml +
      renderMediaHtml(remainingPhotos, post.mediaLayout, "트윗 이미지", tracker)
    );
  }

  if (insertIndex >= remainingPhotos.length) {
    return (
      renderMediaHtml(
        remainingPhotos,
        post.mediaLayout,
        "트윗 이미지",
        tracker,
      ) + communityHtml
    );
  }

  if (normalizedLayout === "vertical") {
    return (
      renderMediaHtml(
        remainingPhotos.slice(0, insertIndex),
        "vertical",
        "트윗 이미지",
        tracker,
      ) +
      communityHtml +
      renderMediaHtml(
        remainingPhotos.slice(insertIndex),
        "vertical",
        "트윗 이미지",
        tracker,
      )
    );
  }

  return (
    renderMediaHtml(remainingPhotos, post.mediaLayout, "트윗 이미지", tracker) +
    communityHtml
  );
}

function renderPostBlockHtml(post, options = {}) {
  const {
    compactHeader = false,
    showActions = true,
    showFooter = true,
    isContinuation = false,
    quoteHtml = "",
    communityMediaItems = [],
    hasSyncedCommunity = false,
    bodyFontPx = BODY_FONT_PX.xlarge,
    tracker = null,
    metricsPost = post,
  } = options;

  const displayName = String(post.authorName || "").trim() || "X User";
  const handle = normalizeHandle(post.authorHandle, "");
  const initialSeed = displayName || handle.replace(/^@/, "") || "X";
  const text = String(post.text || "").trim();
  const translation = String(post.translationText || "").trim();
  const mediaHtml = renderPostMediaHtml(
    post,
    communityMediaItems,
    tracker,
    hasSyncedCommunity,
  );

  const badgeHtml = renderVerifiedBadgeHtml(post.authorVerifiedType, 17);
  const headHtml = compactHeader
    ? ""
    : `<div style="display:flex;align-items:center;gap:11px;margin-bottom:14px;">${renderAvatarHtml(post.avatarSrc, initialSeed, 44, post.avatarRemoteUrl)}<div style="min-width:0;line-height:1.28;"><b style="font-size:16px;font-weight:700;display:inline-flex;align-items:center;gap:4px;max-width:100%;word-break:break-word;vertical-align:top;"><span>${escapeHtml(toDisplayText(displayName))}</span>${badgeHtml}</b>${handle ? `<small style="font-size:13px;opacity:0.65;display:block;word-break:break-word;margin-top:1px;">${escapeHtml(toDisplayText(handle))}</small>` : ""}</div>${renderXLogoHtml()}</div>`;

  // 모바일 커뮤니티에서 div font-size가 덮어씌워지는 경우를 대비해 span에 본문 크기를 직접 지정한다.
  const bodyHtml = text
    ? `<div style="line-height:1.58;word-break:break-word;margin-bottom:14px;"><span style="font-size:${bodyFontPx}px;line-height:1.58;">${formatRichTextHtml(text)}</span></div>`
    : "";

  const translationHtml = translation
    ? `<div style="background:${SUBTLE_SURFACE};border-left:3px solid ${ACCENT_COLOR};border-radius:10px;padding:11px 13px;margin-bottom:14px;line-height:1.55;word-break:break-word;"><span style="font-size:${bodyFontPx}px;line-height:1.55;">${formatRichTextHtml(translation)}</span></div>`
    : "";

  // 실제 X 상세 화면 순서: 본문/미디어/인용 -> 날짜·출처 -> 반응 수치 -> 출처 URL
  const timestampHtml = showFooter
    ? renderTimestampHtml(metricsPost.tweetDate, metricsPost.sourceUrl)
    : "";
  const actionsHtml = showActions ? renderActionsHtml(metricsPost) : "";
  const sourceUrlHtml = showFooter ? renderSourceUrlHtml(post.sourceUrl) : "";

  const blockStyle = isContinuation
    ? `padding-top:14px;margin-top:14px;border-top:1px solid ${DIVIDER_BORDER};`
    : "";

  return `<div${blockStyle ? ` style="${blockStyle}"` : ""}>${headHtml}${bodyHtml}${translationHtml}${mediaHtml}${quoteHtml}${timestampHtml}${actionsHtml}${sourceUrlHtml}</div>`;
}

function handleKey(value) {
  return normalizeHandle(value, "").replace(/^@/, "").toLowerCase();
}

function buildOrderedPosts(state, target) {
  return (state.posts || [])
    .filter(
      (post) =>
        !post.pendingUrl && (target ? target === post : post.visible !== false),
    )
    .map((post) => ({
      ...post,
      avatarSrc: post.profileImageSrc,
      avatarRemoteUrl: post.profileImageRemoteUrl,
      text: post.tweetText,
      media:
        post.showImages !== false
          ? getVisibleMediaItems(post.imageDataUrls)
          : [],
      quoteState: getVisiblePostQuote(state, post),
    }));
}

export function buildTweetHtmlExport(state = {}, target) {
  const tracker = { omittedLocalImages: 0 };
  const posts = buildOrderedPosts(state, target);
  let communityMediaCount = 0;
  const bodyFontPx = resolveBodyFontPx(state.captureFontSize);
  const isMerged = state.threadLayout === "merged" && posts.length > 1;
  const cardStyle = `border:1px solid ${CARD_BORDER};border-radius:16px;padding:18px 18px 14px;box-sizing:border-box;`;
  const renderPost = (post, options = {}) => {
    const hasSyncedCommunity = normalizeMediaItems(post.imageDataUrls).some(
      (item) => item.source === "community",
    );
    const items = hasSyncedCommunity
      ? []
      : parseCommunityMediaTags(post.communityMediaHtml);
    communityMediaCount += hasSyncedCommunity
      ? post.media.filter((item) => item.source === "community").length
      : items.length;
    return renderPostBlockHtml(post, {
      ...options,
      quoteHtml: post.quoteState
        ? renderQuoteHtml(post.quoteState, tracker)
        : "",
      communityMediaItems: items,
      hasSyncedCommunity,
      bodyFontPx,
      tracker,
    });
  };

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
        return renderPost(post, {
          compactHeader: Boolean(sameAuthor),
          showActions: isLast,
          showFooter: isLast,
          isContinuation: index > 0,
          metricsPost: posts[0],
        });
      })
      .join("");
    innerHtml = `<div style="${cardStyle}">${blocks}</div>`;
  } else {
    innerHtml = posts
      .map((post, index) => {
        const marginBottom =
          index < posts.length - 1 ? "margin-bottom:12px;" : "";
        const content = renderPost(post);
        return `<div style="${cardStyle}${marginBottom}">${content}</div>`;
      })
      .join("");
  }

  return {
    html: `<div style="max-width:540px;margin:12px auto;font-family:${FONT_STACK};box-sizing:border-box;">${innerHtml}</div>`,
    omittedLocalImages: tracker.omittedLocalImages,
    communityMediaCount,
  };
}

export function buildTweetHtmlSnippet(state = {}) {
  return buildTweetHtmlExport(state).html;
}
