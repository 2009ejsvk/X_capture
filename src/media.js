import { fetchWithTimeout } from "./services/http.js?v=studio-redesign-20261212";

const imageSourceCache = new Map();
const displayToRemoteUrl = new Map();

export const DEFAULT_MEDIA_LAYOUT = "vertical";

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
      return {
        src,
        visible: item.visible !== false,
        ...(remoteUrl ? { remoteUrl } : {}),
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
  const uniqueUrls = normalizeMediaItems(imageUrls)
    .map((item) => item.src)
    .slice(0, MAX_MEDIA_ITEMS);

  if (!uniqueUrls.length) {
    return [];
  }

  const converted = await Promise.all(
    uniqueUrls.map(async (url) => {
      const displaySrc = await toDisplayImageSrc(url, options);
      if (!displaySrc) {
        return null;
      }
      return {
        src: displaySrc,
        visible: true,
        ...(displaySrc !== url && /^https?:\/\//i.test(url)
          ? { remoteUrl: url }
          : {}),
      };
    }),
  );
  return normalizeMediaItems(converted.filter(Boolean));
}
