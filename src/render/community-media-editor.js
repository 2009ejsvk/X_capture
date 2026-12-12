import { parseCommunityMediaTags } from "../capture/html-export.js?v=mixed-media-export-20261212";

export function createCommunityMediaEditor(
  template,
  post,
  onChange,
  onCopy,
  onPreview,
) {
  const container = template.content.firstElementChild.cloneNode(true);
  const input = container.querySelector("textarea");
  const badge = container.querySelector("[data-media-badge]");
  const clear = container.querySelector("[data-clear-media]");

  function refresh() {
    input.value = post.communityMediaHtml || "";
    updateFeedback();
  }

  function updateFeedback() {
    const [media] = parseCommunityMediaTags(input.value);
    clear.disabled = !input.value;
    badge.textContent = media
      ? media.type === "video"
        ? "영상 인식됨"
        : "이미지 인식됨"
      : input.value.trim()
        ? "사용할 수 있는 영상·이미지 없음"
        : "HTML 복사에 적용";
  }

  function saveInput() {
    post.communityMediaHtml = input.value;
    updateFeedback();
    onChange();
  }

  input.addEventListener("input", saveInput);
  clear.addEventListener("click", () => {
    input.value = "";
    saveInput();
    input.focus({ preventScroll: true });
  });
  container.querySelector("[data-copy-post]").addEventListener("click", onCopy);
  container
    .querySelector("[data-preview-post]")
    .addEventListener("click", onPreview);
  badge.setAttribute("aria-live", "polite");
  refresh();
  return { container, refresh };
}
