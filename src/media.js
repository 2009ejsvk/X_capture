import { fetchWithTimeout } from "./services/http.js?v=community-media-order-20261212";

const imageSourceCache = new Map();
const displayToRemoteUrl = new Map();

export const DEFAULT_MEDIA_LAYOUT = "vertical";

export function isVideoThumbnailUrl(url) {
  return /\/(?:ext_tw_video_thumb|amplify_video_thumb|tweet_video_thumb|media_video_thumb)\//i.test(
    String(url || ""),
  );
}

export function normalizeMediaLayout(layout) {
  return ["row", "grid", "five"].includes(layout)
    ? layout
    : DEFAULT_MEDIA_LAYOUT;
}

export function normalizeMediaItems(items) {
  const seen = new Set();

  return (Array.isArray(items) ? items : [])
    .map((item) => {
      if (typeof item === "string") {
        const src = item.trim();
        return src ? { src, visible: true } : null;
      }

      if (!item || typeof item !== "object") {
        return null;
      }

      const src = String(item.src || item.url || "").trim();
      if (!src) {
        return null;
      }

      const remoteUrl = String(item.remoteUrl || "").trim();
      const posterSrc = String(item.posterSrc || "").trim();
      const posterRemoteUrl = String(item.posterRemoteUrl || "").trim();
      return {
        src,
        visible: item.visible !== false,
        ...(remoteUrl ? { remoteUrl } : {}),
        ...(item.isVideoThumbnail ? { isVideoThumbnail: true } : {}),
        ...(item.mediaType === "video" ? { mediaType: "video" } : {}),
        ...(item.source === "community" ? { source: "community" } : {}),
        ...(posterSrc ? { posterSrc } : {}),
        ...(posterRemoteUrl ? { posterRemoteUrl } : {}),
      };
    })
    .filter((item) => {
      // Independent attachments can contain the same encoded pixels.
      if (item?.src.startsWith("data:")) return true;
      if (!item || seen.has(item.src)) {
        return false;
      }
      seen.add(item.src);
      return true;
    })
    .slice(0, MAX_MEDIA_ITEMS);
}

// X 는 글 하나에 이미지를 최대 20장까지 붙일 수 있다.
export const MAX_MEDIA_ITEMS = 20;

export function getVisibleMediaSrcs(items) {
  return normalizeMediaItems(items)
    .filter((item) => item.visible)
    .map((item) => item.src);
}

export function getVisibleMediaItems(items) {
  return normalizeMediaItems(items).filter((item) => item.visible);
}

function isFallbackVideoThumbnail(item) {
  return Boolean(
    item &&
    (item.isVideoThumbnail === true ||
      isVideoThumbnailUrl(item.remoteUrl || item.src)),
  );
}

export function syncCommunityMediaToPost(post, parsedItems) {
  if (!post || typeof post !== "object") {
    return false;
  }

  const parsed =
    Array.isArray(parsedItems) && parsedItems.length ? parsedItems[0] : null;
  const current = normalizeMediaItems(post.imageDataUrls);
  const existingIndex = current.findIndex(
    (item) => item.source === "community",
  );
  const existing = existingIndex !== -1 ? current[existingIndex] : null;

  if (!parsed) {
    if (!existing) {
      return false;
    }
    const remaining = current.filter((_, index) => index !== existingIndex);
    if (
      existing.mediaType === "video" &&
      existing.posterSrc &&
      remaining.length === 0
    ) {
      remaining.push({
        src: existing.posterSrc,
        ...(existing.posterRemoteUrl
          ? { remoteUrl: existing.posterRemoteUrl }
          : {}),
        visible: true,
        isVideoThumbnail: true,
      });
    }
    post.imageDataUrls = normalizeMediaItems(remaining);
    return true;
  }

  const fallbackThumb = current.find(isFallbackVideoThumbnail);
  const isVideo = parsed.type === "video";
  const posterSrc = isVideo
    ? existing?.posterSrc || fallbackThumb?.src || post.videoPosterSrc || ""
    : "";
  const posterRemoteUrl = isVideo
    ? existing?.posterRemoteUrl ||
      fallbackThumb?.remoteUrl ||
      (fallbackThumb && /^https?:\/\//i.test(fallbackThumb.src)
        ? fallbackThumb.src
        : "") ||
      post.videoPosterRemoteUrl ||
      ""
    : "";

  const nextItem = {
    src: parsed.src,
    remoteUrl: parsed.src,
    visible: existing ? existing.visible : true,
    source: "community",
    ...(isVideo ? { mediaType: "video" } : {}),
    ...(posterSrc ? { posterSrc } : {}),
    ...(posterRemoteUrl ? { posterRemoteUrl } : {}),
  };

  if (existingIndex !== -1) {
    const next = current.map((item, index) =>
      index === existingIndex ? nextItem : item,
    );
    post.imageDataUrls = normalizeMediaItems(
      isVideo ? next.filter((item) => !isFallbackVideoThumbnail(item)) : next,
    );
    return true;
  }

  if (isVideo) {
    const thumbIndex = current.findIndex(isFallbackVideoThumbnail);
    const filtered = current.filter((item) => !isFallbackVideoThumbnail(item));
    const insertAt = Number.isInteger(post.videoInsertIndex)
      ? Math.min(Math.max(post.videoInsertIndex, 0), filtered.length)
      : thumbIndex !== -1
        ? thumbIndex
        : 0;
    filtered.splice(insertAt, 0, nextItem);
    post.imageDataUrls = normalizeMediaItems(filtered);
    return true;
  }

  post.imageDataUrls = normalizeMediaItems([nextItem, ...current]);
  return true;
}

async function dataUrlFromRemoteImage(imageUrl, options = {}) {
  if (!imageUrl) {
    return "";
  }

  try {
    const response = await fetchWithTimeout(imageUrl, {
      signal: options.signal,
      timeoutMs: options.timeoutMs || 10000,
    });
    if (!response.ok) {
      return "";
    }

    const blob = await response.blob();
    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () =>
        resolve(typeof reader.result === "string" ? reader.result : "");
      reader.onerror = () => reject(new Error("이미지 변환 실패"));
      reader.readAsDataURL(blob);
    });
  } catch (error) {
    return "";
  }
}

export function clearImageSourceCache() {
  imageSourceCache.clear();
  displayToRemoteUrl.clear();
}

export function resolveRemoteImageUrl(src) {
  const value = String(src || "").trim();
  if (!value) {
    return "";
  }
  if (/^https?:\/\//i.test(value)) {
    return value;
  }
  return displayToRemoteUrl.get(value) || "";
}

export async function toDisplayImageSrc(imageUrl, options = {}) {
  const normalizedUrl = String(imageUrl || "").trim();
  if (!normalizedUrl) {
    return "";
  }

  if (!options.signal && imageSourceCache.has(normalizedUrl)) {
    return imageSourceCache.get(normalizedUrl);
  }

  const loader = dataUrlFromRemoteImage(normalizedUrl, options).then(
    (dataUrl) => {
      // 변환 실패(원본 URL 그대로)는 캐시하지 않는다. 일시적 네트워크 오류가
      // 세션 내내 고정되는 것을 막기 위함이다.
      if (!dataUrl) {
        imageSourceCache.delete(normalizedUrl);
        return normalizedUrl;
      }
      if (/^https?:\/\//i.test(normalizedUrl)) {
        displayToRemoteUrl.set(dataUrl, normalizedUrl);
      }
      return dataUrl;
    },
  );

  if (!options.signal) {
    imageSourceCache.set(normalizedUrl, loader);
  }

  return loader;
}

export async function toDisplayImageSrcs(imageUrls, options = {}) {
  const items = normalizeMediaItems(imageUrls).slice(0, MAX_MEDIA_ITEMS);

  if (!items.length) {
    return [];
  }

  const converted = await Promise.all(
    items.map(async (item) => {
      const displaySrc = await toDisplayImageSrc(item.src, options);
      if (!displaySrc) {
        return null;
      }
      const remoteUrl =
        item.remoteUrl ||
        (displaySrc !== item.src && /^https?:\/\//i.test(item.src)
          ? item.src
          : "");
      return {
        src: displaySrc,
        visible: item.visible,
        ...(remoteUrl ? { remoteUrl } : {}),
        ...(item.isVideoThumbnail ? { isVideoThumbnail: true } : {}),
      };
    }),
  );
  return normalizeMediaItems(converted.filter(Boolean));
}
