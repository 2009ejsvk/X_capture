import {
  MAX_REPLY_PARENTS,
  createReplyParentState,
  hasRenderableReply,
  normalizeVerifiedType,
} from "../domain/tweet-model.js?v=reply-choice-20261213";
import {
  clearImageSourceCache,
  normalizeMediaItems,
  toDisplayImageSrc,
  toDisplayImageSrcs,
} from "../media.js?v=reply-choice-20261213";
import {
  formatDateLabel,
  normalizeHandle,
  normalizeUrl,
  parseHandle,
  sanitizeFetchedTweetText,
} from "../utils.js?v=reply-choice-20261213";
import {
  fetchReplyParentsFromVx,
  fetchTweetFromOembed,
  fetchTweetFromVx,
  formatOembedError,
  parseOembedHtml,
} from "../twitter-api.js?v=reply-choice-20261213";

function markVideoThumbnailItems(items, isVideoThumbnailOnly) {
  const list = Array.isArray(items) ? items : [];
  if (!isVideoThumbnailOnly) {
    return list;
  }
  return list.map((item) =>
    typeof item === "string"
      ? { src: item, visible: true, isVideoThumbnail: true }
      : { ...item, isVideoThumbnail: true },
  );
}

async function normalizeReplyParents(replyParentMetas, options = {}) {
  return await Promise.all(
    (Array.isArray(replyParentMetas) ? replyParentMetas : [])
      .slice(0, MAX_REPLY_PARENTS)
      .map(async (meta) => {
        const normalizedMeta = meta && typeof meta === "object" ? meta : {};
        const [authorProfileImageSrc, videoPosterSrc, dataUrls] =
          await Promise.all([
            toDisplayImageSrc(
              normalizedMeta.authorProfileImageUrl || "",
              options,
            ),
            toDisplayImageSrc(normalizedMeta.videoThumbnailUrl || "", options),
            toDisplayImageSrcs(
              markVideoThumbnailItems(
                normalizedMeta.imageUrls,
                normalizedMeta.videoThumbnailOnly,
              ),
              options,
            ),
          ]);

        return createReplyParentState({
          ...normalizedMeta,
          authorHandle: normalizeHandle(normalizedMeta.authorHandle, ""),
          authorProfileImageSrc,
          authorProfileImageRemoteUrl: String(
            normalizedMeta.authorProfileImageUrl || "",
          ).trim(),
          videoPosterSrc,
          videoPosterRemoteUrl: String(
            normalizedMeta.videoThumbnailUrl || "",
          ).trim(),
          dataUrls,
        });
      }),
  );
}

export function getTweetUrls(input) {
  const urls = new Map();
  const candidates = String(input || "").matchAll(/https?:\/\/[^\s<>"',;]+/gi);
  for (const [candidate] of candidates) {
    try {
      const { tweetId, preferredUrl } = normalizeUrl(candidate);
      if (!urls.has(tweetId)) {
        urls.set(tweetId, preferredUrl);
      }
    } catch {
      // 함께 붙여넣은 본문이나 다른 웹사이트의 링크는 건너뛴다.
    }
  }
  return [...urls.values()];
}

export async function loadTweetBatch(requests, options = {}) {
  const results = [];
  for (const [index, request] of requests.entries()) {
    options.signal?.throwIfAborted();
    options.onBatchProgress?.(index + 1, requests.length);
    try {
      const result = await loadTweetFromUrl(request.url, {
        ...options,
        includeReplyParents: request.includeReplyParents,
      });
      results.push({ ...request, ...result });
    } catch (error) {
      if (options.signal?.aborted) {
        throw error;
      }
      results.push({ ...request, error });
    }
  }
  options.signal?.throwIfAborted();
  return results;
}

export async function loadTweetFromUrl(tweetUrl, options = {}) {
  const normalized = normalizeUrl(tweetUrl);
  // 새로 불러올 때는 이전 트윗의 이미지 캐시를 재사용하지 않는다.
  clearImageSourceCache();
  let imageUrls = [];
  let videoUrls = [];
  let videoThumbnailOnly = false;
  let videoInsertIndex = null;
  let videoThumbnailUrl = "";
  let profileImageUrl = "";
  let quoteMeta = null;
  let replyParentMetas = [];
  let replyParentId = "";
  let replyParentHandle = "";
  let usedFallback = false;
  let fallbackStatusMessage = "";

  const patch = {
    authorVerifiedType: "",
    quoteAuthorVerifiedType: "",
    translationText: "",
    communityMediaHtml: "",
  };

  try {
    const result = await fetchTweetFromOembed(normalized, options);
    const payload = result.payload;
    const parsed = parseOembedHtml(payload.html);
    let vxText = "";

    Object.assign(patch, {
      sourceUrl: payload.url || result.usedUrl || normalized.canonicalUrl,
      authorName: (payload.author_name || "").trim() || "X User",
      authorHandle: parseHandle(
        payload.author_url || "",
        payload.author_name || "x",
      ),
      replyParents: [],
      quoteAuthorName: "",
      quoteAuthorHandle: "",
      quoteAuthorProfileImageSrc: "",
      quoteText: "",
      quoteDataUrls: [],
      replyCount: "0",
      retweetCount: "0",
      likeCount: "0",
      bookmarkCount: "0",
      tweetDate: formatDateLabel(payload.date || parsed.dateLabel),
      tweetText: sanitizeFetchedTweetText(parsed.text),
    });
    imageUrls = payload.thumbnail_url ? [payload.thumbnail_url] : [];

    try {
      const vxMeta = await fetchTweetFromVx(normalized.tweetId, options);
      vxText = sanitizeFetchedTweetText(vxMeta.tweetText || "");
      if (vxText) {
        patch.tweetText = vxText;
      }
      if (vxMeta.profileImageUrl) {
        profileImageUrl = vxMeta.profileImageUrl;
      }
      if (Array.isArray(vxMeta.imageUrls) && vxMeta.imageUrls.length) {
        imageUrls = vxMeta.imageUrls;
        videoThumbnailOnly = Boolean(vxMeta.videoThumbnailOnly);
      }
      if (Array.isArray(vxMeta.videoUrls) && vxMeta.videoUrls.length) {
        videoUrls = vxMeta.videoUrls;
      }
      if (Number.isInteger(vxMeta.videoInsertIndex)) {
        videoInsertIndex = vxMeta.videoInsertIndex;
      }
      if (vxMeta.videoThumbnailUrl) {
        videoThumbnailUrl = vxMeta.videoThumbnailUrl;
      }
      if (vxMeta.authorName) {
        patch.authorName = vxMeta.authorName;
      }
      if (vxMeta.authorHandle) {
        patch.authorHandle = vxMeta.authorHandle;
      }
      patch.authorVerifiedType = normalizeVerifiedType(
        vxMeta.authorVerifiedType,
      );
      patch.replyCount = vxMeta.replyCount || "0";
      patch.retweetCount = vxMeta.retweetCount || "0";
      patch.likeCount = vxMeta.likeCount || "0";
      patch.bookmarkCount = vxMeta.bookmarkCount || "0";
      if (vxMeta.tweetDate) {
        patch.tweetDate = vxMeta.tweetDate;
      }
      if (vxMeta.sourceUrl) {
        patch.sourceUrl = vxMeta.sourceUrl;
      }
      quoteMeta = vxMeta.quote || null;
      replyParentMetas = Array.isArray(vxMeta.replyParents)
        ? vxMeta.replyParents
        : [];
      replyParentId = String(vxMeta.replyParentId || "").trim();
      replyParentHandle = String(vxMeta.replyParentHandle || "").trim();
    } catch (error) {
      if (options.signal && options.signal.aborted) {
        throw error;
      }
    }
  } catch (oembedError) {
    if (options.signal && options.signal.aborted) {
      throw oembedError;
    }

    const fallback = await fetchTweetFromVx(normalized.tweetId, options);
    usedFallback = true;

    Object.assign(patch, {
      sourceUrl: fallback.sourceUrl || normalized.canonicalUrl,
      authorName: fallback.authorName,
      authorHandle: fallback.authorHandle,
      authorVerifiedType: normalizeVerifiedType(fallback.authorVerifiedType),
      tweetDate: fallback.tweetDate,
      tweetText: sanitizeFetchedTweetText(fallback.tweetText || ""),
      replyCount: fallback.replyCount || "0",
      retweetCount: fallback.retweetCount || "0",
      likeCount: fallback.likeCount || "0",
      bookmarkCount: fallback.bookmarkCount || "0",
    });
    profileImageUrl = fallback.profileImageUrl || "";
    imageUrls = Array.isArray(fallback.imageUrls) ? fallback.imageUrls : [];
    videoThumbnailOnly = Boolean(fallback.videoThumbnailOnly);
    videoUrls = Array.isArray(fallback.videoUrls) ? fallback.videoUrls : [];
    videoInsertIndex = Number.isInteger(fallback.videoInsertIndex)
      ? fallback.videoInsertIndex
      : null;
    videoThumbnailUrl = fallback.videoThumbnailUrl || "";
    quoteMeta = fallback.quote || null;
    replyParentMetas = Array.isArray(fallback.replyParents)
      ? fallback.replyParents
      : [];
    replyParentId = String(fallback.replyParentId || "").trim();
    replyParentHandle = String(fallback.replyParentHandle || "").trim();
    fallbackStatusMessage = `${formatOembedError(oembedError)} 보조 경로로 불러왔습니다.`;
  }

  const [
    profileImageSrc,
    quoteAuthorProfileImageSrc,
    videoPosterSrc,
    mainImages,
    quoteImages,
  ] = await Promise.all([
    toDisplayImageSrc(profileImageUrl, options),
    toDisplayImageSrc(
      quoteMeta ? quoteMeta.authorProfileImageUrl : "",
      options,
    ),
    toDisplayImageSrc(videoThumbnailUrl, options),
    toDisplayImageSrcs(
      markVideoThumbnailItems(imageUrls, videoThumbnailOnly),
      options,
    ),
    toDisplayImageSrcs(
      quoteMeta && Array.isArray(quoteMeta.imageUrls)
        ? quoteMeta.imageUrls
        : [],
      options,
    ),
  ]);

  const replyParents = await normalizeReplyParents(replyParentMetas, options);

  Object.assign(patch, {
    profileImageSrc,
    profileImageRemoteUrl: String(profileImageUrl || "").trim(),
    imageDataUrls: normalizeMediaItems(mainImages),
    videoUrls: Array.isArray(videoUrls) ? videoUrls : [],
    videoInsertIndex,
    videoPosterSrc,
    videoPosterRemoteUrl: String(videoThumbnailUrl || "").trim(),
    quoteAuthorName: quoteMeta ? quoteMeta.authorName || "" : "",
    quoteAuthorHandle: quoteMeta ? quoteMeta.authorHandle || "" : "",
    quoteAuthorVerifiedType: quoteMeta
      ? normalizeVerifiedType(quoteMeta.authorVerifiedType)
      : "",
    quoteAuthorProfileImageSrc: quoteMeta ? quoteAuthorProfileImageSrc : "",
    quoteAuthorProfileImageRemoteUrl: quoteMeta
      ? String(quoteMeta.authorProfileImageUrl || "").trim()
      : "",
    quoteText: quoteMeta ? quoteMeta.text || "" : "",
    quoteDataUrls: normalizeMediaItems(quoteImages),
    replyParents: replyParents.filter(hasRenderableReply),
  });

  return {
    patch,
    usedFallback,
    fallbackStatusMessage,
    replyParentId,
    replyParentHandle,
  };
}

export async function loadReplyParentsFromId(parentTweetId, options = {}) {
  const replyParentMetas = await fetchReplyParentsFromVx(
    parentTweetId,
    options,
  );
  const replyParents = await normalizeReplyParents(replyParentMetas, options);
  return replyParents.filter(hasRenderableReply).reverse();
}
