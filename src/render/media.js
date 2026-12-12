import { getVisibleMediaItems } from "../media.js?v=community-media-order-20261212";

export function populateTweetMedia(container, mediaItems, altPrefix, layout) {
  container.innerHTML = "";
  const normalizedMedia = getVisibleMediaItems(mediaItems);

  if (!normalizedMedia.length) {
    container.classList.add("hidden");
    container.removeAttribute("data-count");
    container.removeAttribute("data-layout");
    container.removeAttribute("data-odd");
    container.removeAttribute("data-has-video");
    return false;
  }

  const hasVideo = normalizedMedia.some((item) => item.mediaType === "video");
  container.dataset.count = String(normalizedMedia.length);
  container.dataset.layout = normalizedMedia.length >= 2 ? layout : "single";
  // 홀수 장을 나란히 놓으면 첫 장을 한 줄 전체로 써서 빈칸이 생기지 않게 한다.
  container.dataset.odd = String(normalizedMedia.length % 2 === 1);
  container.dataset.hasVideo = hasVideo ? "true" : "false";
  container.classList.remove("hidden");

  const inRow = container.dataset.layout === "row";
  let shortestHeight = Infinity;
  container.style.removeProperty("--media-row-height");

  normalizedMedia.forEach((item, index) => {
    if (item.mediaType === "video") {
      const box = document.createElement("div");
      box.className = "tweet-video-item";

      const video = document.createElement("video");
      video.className = "tweet-video";
      video.controls = true;
      video.muted = true;
      video.playsInline = true;
      video.preload = "metadata";
      video.setAttribute("referrerpolicy", "no-referrer");
      if (item.posterSrc) {
        video.poster = item.posterSrc;
      }
      video.src = item.src;

      const badge = document.createElement("span");
      badge.className = "tweet-video-badge";
      badge.textContent = "루리웹 영상";

      box.append(video, badge);

      if (item.posterSrc) {
        const poster = document.createElement("img");
        poster.className = "tweet-video-poster";
        poster.alt = `${altPrefix} ${index + 1} 썸네일`;
        poster.referrerPolicy = "no-referrer";
        poster.crossOrigin = "anonymous";
        poster.src = item.posterSrc;
        box.appendChild(poster);
      } else {
        box.dataset.noPoster = "true";
      }

      container.appendChild(box);
      return;
    }

    const image = document.createElement("img");
    image.className = "tweet-image";
    image.alt = `${altPrefix} ${index + 1}`;
    image.loading = inRow || index === 0 ? "eager" : "lazy";
    if (inRow) {
      image.addEventListener(
        "load",
        () => {
          if (image.parentElement !== container || !image.naturalHeight) return;
          // Align the row at the shortest source height so no photo is enlarged.
          shortestHeight = Math.min(shortestHeight, image.naturalHeight);
          container.style.setProperty(
            "--media-row-height",
            `${shortestHeight}px`,
          );
          image.style.setProperty(
            "--media-ratio",
            String(image.naturalWidth / image.naturalHeight),
          );
        },
        { once: true },
      );
    }
    image.referrerPolicy = "no-referrer";
    if (item.source !== "community") {
      image.crossOrigin = "anonymous";
    }
    image.src = item.src;
    container.appendChild(image);
  });

  return true;
}
