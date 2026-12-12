import { getVisibleMediaSrcs } from "../media.js?v=mixed-media-export-20261212";

export function populateTweetMedia(container, mediaItems, altPrefix, layout) {
  container.innerHTML = "";
  const normalizedMedia = getVisibleMediaSrcs(mediaItems);

  if (!normalizedMedia.length) {
    container.classList.add("hidden");
    container.removeAttribute("data-count");
    container.removeAttribute("data-layout");
    container.removeAttribute("data-odd");
    return false;
  }

  container.dataset.count = String(normalizedMedia.length);
  container.dataset.layout = normalizedMedia.length >= 2 ? layout : "single";
  // 홀수 장을 나란히 놓으면 첫 장을 한 줄 전체로 써서 빈칸이 생기지 않게 한다.
  container.dataset.odd = String(normalizedMedia.length % 2 === 1);
  container.classList.remove("hidden");

  const inRow = container.dataset.layout === "row";
  let shortestHeight = Infinity;
  container.style.removeProperty("--media-row-height");

  normalizedMedia.forEach((src, index) => {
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
    image.crossOrigin = "anonymous";
    image.src = src;
    container.appendChild(image);
  });

  return true;
}
