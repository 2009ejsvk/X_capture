import { normalizeMediaItems } from "../media.js?v=community-media-order-20261212";

export function createMediaSelector(
  titleText,
  mediaItems,
  onToggle,
  actions = {},
) {
  const normalizedMedia = normalizeMediaItems(mediaItems);
  if (!normalizedMedia.length) {
    return null;
  }

  const wrapper = document.createElement("section");
  wrapper.className = "reply-editor-item";

  const title = document.createElement("p");
  title.className = "reply-editor-title";
  title.textContent = titleText;
  wrapper.appendChild(title);

  const grid = document.createElement("div");
  grid.className = "media-selector-grid";

  const createIconButton = (label, symbol, disabled, handler) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn btn-ghost media-selector-action";
    button.textContent = symbol;
    button.title = label;
    button.setAttribute("aria-label", label);
    button.disabled = disabled;
    button.addEventListener("click", handler);
    return button;
  };

  normalizedMedia.forEach((item, index) => {
    const isCommunity = item.source === "community";
    const isVideo = item.mediaType === "video";
    const entry = document.createElement("div");
    entry.className = isCommunity
      ? "media-selector-item is-community"
      : "media-selector-item";

    const mediaWrap = document.createElement("div");
    mediaWrap.className = "media-selector-media";

    if (isVideo) {
      const thumb = document.createElement("video");
      thumb.className = "media-selector-thumb media-selector-video";
      thumb.muted = true;
      thumb.playsInline = true;
      thumb.preload = "metadata";
      thumb.setAttribute("referrerpolicy", "no-referrer");
      if (item.posterSrc) {
        thumb.poster = item.posterSrc;
      }
      thumb.src = item.src;
      mediaWrap.appendChild(thumb);
    } else {
      const thumb = document.createElement("img");
      thumb.className = "media-selector-thumb";
      thumb.alt = `${titleText} ${index + 1}`;
      thumb.loading = "lazy";
      thumb.referrerPolicy = "no-referrer";
      if (!isCommunity) {
        thumb.crossOrigin = "anonymous";
      }
      thumb.src = item.src;
      mediaWrap.appendChild(thumb);
    }

    if (isCommunity) {
      const badge = document.createElement("span");
      badge.className = "media-selector-badge";
      badge.textContent = isVideo ? "루리웹 영상" : "루리웹 이미지";
      mediaWrap.appendChild(badge);
    }

    const label = document.createElement("label");
    label.className = "media-selector-check";

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = item.visible !== false;
    checkbox.addEventListener("change", (event) => {
      onToggle(index, Boolean(event.target.checked));
    });

    const text = document.createElement("span");
    text.textContent = isCommunity
      ? isVideo
        ? "루리웹 영상"
        : "루리웹 이미지"
      : `이미지 ${index + 1}`;

    label.appendChild(checkbox);
    label.appendChild(text);
    entry.appendChild(mediaWrap);
    entry.appendChild(label);

    if (actions.onMove || actions.onRemove) {
      const actionRow = document.createElement("div");
      actionRow.className = "media-selector-actions";

      if (actions.onMove) {
        actionRow.appendChild(
          createIconButton("앞으로 이동", "←", index === 0, () => {
            actions.onMove(index, index - 1);
          }),
        );
        actionRow.appendChild(
          createIconButton(
            "뒤로 이동",
            "→",
            index === normalizedMedia.length - 1,
            () => {
              actions.onMove(index, index + 1);
            },
          ),
        );
      }

      if (actions.onRemove) {
        actionRow.appendChild(
          createIconButton("이 이미지 삭제", "✕", false, () => {
            actions.onRemove(index);
          }),
        );
      }

      entry.appendChild(actionRow);
    }

    grid.appendChild(entry);
  });

  wrapper.appendChild(grid);
  return wrapper;
}
