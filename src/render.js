import {
  normalizeHandle,
  toDisplayText,
} from "./utils.js?v=quote-controls-20261210";
import {
  isGameCaptureFontFamily,
  normalizeCaptureGameFontScope,
  normalizeCaptureFontFamily,
  normalizeCaptureFontSize,
  normalizeCaptureSettings,
  normalizeCaptureOutlineColor,
  normalizeCaptureOutlineWidth,
  normalizeStylePreset,
} from "./domain/capture-settings.js?v=quote-controls-20261210";
import {
  getVisibleMediaSrcs,
  normalizeMediaItems,
} from "./media.js?v=quote-controls-20261210";
import {
  formatQuoteText,
  getVisiblePostQuote,
  hasQuoteContent,
} from "./domain/tweet-model.js?v=quote-controls-20261210";
import { createCommunityMediaEditor } from "./render/community-media-editor.js?v=quote-controls-20261210";
import { createMediaSelector } from "./render/media-selector.js?v=quote-controls-20261210";
import { populateTweetMedia } from "./render/media.js?v=quote-controls-20261210";
import { createTweetCard } from "./render/tweet-card.js?v=quote-controls-20261210";
import { renderTextWithLinks } from "./render/text.js?v=quote-controls-20261210";

export function createRenderer(elements, state, options) {
  let selectedPost = null;

  function getEditingTarget() {
    if (state.posts.includes(selectedPost)) {
      return selectedPost;
    }
    return state.posts.find((post) => !post.pendingUrl);
  }

  function setEditingTarget(post) {
    selectedPost = post && !post.pendingUrl ? post : null;
  }

  function applyMediaSelector(post, key, container, label) {
    const update = (items, rebuild = false) => {
      post[key] = items;
      renderPreview();
      if (rebuild) {
        applyMediaSelector(post, key, container, label);
      }
      options.onStateChange();
    };
    const selector = createMediaSelector(
      label,
      post[key],
      (index, visible) => {
        const items = normalizeMediaItems(post[key]);
        items[index].visible = visible;
        update(items);
      },
      {
        onMove: (fromIndex, toIndex) => {
          const items = normalizeMediaItems(post[key]);
          const [item] = items.splice(fromIndex, 1);
          items.splice(toIndex, 0, item);
          update(items, true);
        },
        onRemove: (index) => {
          const items = normalizeMediaItems(post[key]);
          items.splice(index, 1);
          update(items, true);
        },
      },
    );
    container.replaceChildren(...(selector ? [selector] : []));
    container.classList.toggle("hidden", !selector);
  }

  function renderPostList() {
    const active = getEditingTarget();
    const rows = state.posts.map((post, index) => {
      const row = document.createElement("section");
      row.className = "reply-editor-item thread-editor-card";
      row.classList.toggle("is-muted", post.visible === false);
      row.dataset.postIndex = String(index);
      const header = document.createElement("header");
      header.className = "reply-editor-header";
      const sequence = document.createElement("span");
      sequence.className = "thread-editor-sequence";
      sequence.textContent = String(index + 1);
      const edit = document.createElement("button");
      edit.className = "reply-editor-toggle";
      edit.type = "button";
      edit.disabled = Boolean(post.pendingUrl);
      if (post === active) {
        edit.setAttribute("aria-current", "true");
      }
      const title = document.createElement("span");
      title.className = "reply-editor-title";
      title.textContent = post.pendingUrl
        ? "불러오기 대기"
        : toDisplayText(
            [post.authorName, post.authorHandle].filter(Boolean).join(" "),
          );
      const snippet = document.createElement("span");
      snippet.className = "reply-editor-snippet";
      snippet.textContent = toDisplayText(
        post.pendingUrl ||
          post.tweetText.split("\n").find((line) => line.trim()) ||
          "본문 없음",
      );
      edit.append(title, snippet);
      edit.addEventListener("click", () => options.onEditPost(post));
      header.append(sequence, edit);

      if (!post.pendingUrl) {
        const label = document.createElement("label");
        label.className = "check-option reply-visibility-option";
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.checked = post.visible !== false;
        checkbox.setAttribute("aria-label", `${index + 1}번째 글 표시`);
        checkbox.addEventListener("change", () => {
          post.visible = checkbox.checked;
          row.classList.toggle("is-muted", !post.visible);
          renderPreview();
          options.onStateChange();
        });
        label.append(checkbox, "표시");
        header.appendChild(label);
      }
      if (state.posts.length > 1) {
        const moves = document.createElement("div");
        moves.className = "post-move-controls";
        for (const [direction, word, icon] of [
          [-1, "위로", "↑"],
          [1, "아래로", "↓"],
        ]) {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "btn btn-ghost btn-small";
          button.textContent = icon;
          button.dataset.movePost = String(direction);
          button.setAttribute("aria-label", `${index + 1}번째 글 ${word} 이동`);
          button.disabled =
            index + direction < 0 || index + direction >= state.posts.length;
          button.addEventListener("click", () =>
            options.onMovePost(post, direction),
          );
          moves.appendChild(button);
        }
        header.appendChild(moves);
      }
      row.appendChild(header);
      return row;
    });
    elements.postList.replaceChildren(...rows);
  }

  function updatePostNavigation() {
    const post = getEditingTarget();
    const postIndex = state.posts.indexOf(post);
    const mediaCount = normalizeMediaItems(post.imageDataUrls).length;
    elements.editorPostTab.textContent =
      state.posts.length > 1 ? `글 ${postIndex + 1}` : "글";
    elements.editorMediaTab.textContent = mediaCount
      ? `이미지 ${mediaCount}`
      : "이미지";
    elements.editorListTab.textContent = `글 목록 ${state.posts.filter((item) => !item.pendingUrl).length}`;
    renderPostList();
  }

  function applyStateToInputs() {
    const post = getEditingTarget();
    updatePostNavigation();
    elements.showAllQuotesToggle.checked = state.showAllQuotes !== false;
    elements.threadLayout.value = state.threadLayout;

    for (const field of [
      "authorName",
      "authorHandle",
      "tweetDate",
      "tweetText",
      "translationText",
      "replyCount",
      "retweetCount",
      "likeCount",
      "bookmarkCount",
      "quoteAuthorName",
      "quoteAuthorHandle",
      "quoteText",
    ]) {
      elements[field].value = toDisplayText(post[field]);
    }
    for (const field of ["mediaLayout", "quoteTextMode", "quoteMediaLayout"]) {
      elements[field].value = post[field];
    }
    elements.showImagesToggle.checked = post.showImages !== false;
    elements.showQuoteToggle.checked = post.showQuote !== false;
    elements.showQuoteMediaToggle.checked = post.showQuoteMedia !== false;
    elements.quoteEditorSection.classList.toggle(
      "hidden",
      !hasQuoteContent(post),
    );

    const capture = normalizeCaptureSettings(state);
    for (const field of [
      "stylePreset",
      "captureFontSize",
      "captureFontFamily",
      "captureGameFontScope",
      "captureOutlineWidth",
      "captureOutlineColor",
      "exportFormat",
      "exportScale",
    ]) {
      elements[field].value = capture[field];
    }
    elements.captureTextShadow.checked = capture.captureTextShadow;
    applyMediaSelector(
      post,
      "imageDataUrls",
      elements.imageSelector,
      "첨부 이미지 선택",
    );
    applyMediaSelector(
      post,
      "quoteDataUrls",
      elements.quoteImageSelector,
      "인용글 이미지 선택",
    );
    const { container } = createCommunityMediaEditor(
      elements.communityMediaTemplate,
      post,
      options.onStateChange,
      () => options.onCopyPostHtml(post),
      () => options.onPreviewPostHtml(post),
    );
    elements.postCommunityMedia.replaceChildren(container);
  }

  function createQuoteCard(post) {
    const quote =
      elements.quoteTemplate.content.firstElementChild.cloneNode(true);
    const media = post.showQuoteMedia
      ? getVisibleMediaSrcs(post.quoteDataUrls)
      : [];
    const author = toDisplayText(post.quoteAuthorName).trim();
    const handle = normalizeHandle(post.quoteAuthorHandle, "");
    const text = formatQuoteText(post.quoteText, post.quoteTextMode);
    if (
      !author &&
      !handle &&
      !text &&
      !post.quoteAuthorProfileImageSrc &&
      !media.length
    ) {
      return null;
    }
    const avatar = quote.querySelector(".quote-avatar");
    if (post.quoteAuthorProfileImageSrc) {
      avatar.crossOrigin = "anonymous";
      avatar.referrerPolicy = "no-referrer";
      avatar.src = post.quoteAuthorProfileImageSrc;
      avatar.classList.remove("hidden");
      avatar.addEventListener("error", () => avatar.classList.add("hidden"));
    }
    quote.querySelector(".quote-name").textContent = author || "원문";
    quote.querySelector(".quote-handle").textContent = handle;
    renderTextWithLinks(quote.querySelector(".quote-text"), text);
    const mediaNode = quote.querySelector(".quote-media");
    populateTweetMedia(
      mediaNode,
      media,
      "인용글 이미지",
      post.quoteMediaLayout,
    );
    mediaNode
      .querySelectorAll("img")
      .forEach((image) => (image.className = "quote-image"));
    return quote;
  }

  function renderPreview() {
    const area = elements.captureArea;
    area.dataset.stylePreset = normalizeStylePreset(state.stylePreset);
    area.dataset.fontSize = normalizeCaptureFontSize(state.captureFontSize);
    const font = normalizeCaptureFontFamily(state.captureFontFamily);
    const usesGameFont = isGameCaptureFontFamily(font);
    area.dataset.fontFamily = font;
    area.dataset.fontScope = usesGameFont
      ? normalizeCaptureGameFontScope(state.captureGameFontScope)
      : "all";
    area.dataset.textShadow = state.captureTextShadow === true ? "on" : "off";
    area.style.setProperty(
      "--capture-outline-width",
      `${normalizeCaptureOutlineWidth(state.captureOutlineWidth)}px`,
    );
    area.style.setProperty(
      "--capture-outline-color",
      normalizeCaptureOutlineColor(state.captureOutlineColor),
    );
    elements.captureFontSample.dataset.fontFamily = font;
    elements.captureGameFontScope.disabled = !usesGameFont;

    const merged = state.threadLayout === "merged";
    const active = getEditingTarget();
    const cards = [];
    let previousHandle = "";
    state.posts.forEach((post, index) => {
      if (post.pendingUrl || post.visible === false) {
        return;
      }
      const card = createTweetCard(post);
      const quote = getVisiblePostQuote(state, post);
      if (quote && hasQuoteContent(quote)) {
        const quoteCard = createQuoteCard(quote);
        if (quoteCard) {
          card.querySelector(".tweet-media").after(quoteCard);
        }
      }
      card.dataset.postIndex = String(index);
      card.classList.toggle("is-editing", post === active);
      const handle = normalizeHandle(post.authorHandle, "").toLowerCase();
      card.classList.toggle(
        "is-merge-continuation",
        merged && Boolean(handle) && handle === previousHandle,
      );
      previousHandle = handle;
      cards.push(card);
    });
    const showSummary = merged && cards.length > 1;
    area.dataset.threadLayout = showSummary ? "merged" : "separate";
    if (showSummary) {
      const summary = document.createElement("div");
      summary.className = "merged-thread-summary";
      const first = cards[0];
      const last = cards.at(-1);
      const actions = first.querySelector(".tweet-actions").cloneNode(true);
      const footer = first.querySelector(".tweet-foot").cloneNode(true);
      footer.querySelector(".tweet-original-url")?.remove();
      const lastUrl = last.querySelector(".tweet-original-url");
      if (lastUrl) {
        footer.appendChild(lastUrl.cloneNode(true));
      }
      summary.append(actions, footer);
      last.appendChild(summary);
    }
    elements.previewPostList.replaceChildren(...cards);
  }

  function getCaptureCards() {
    return Array.from(elements.previewPostList.children);
  }

  function getThreadText() {
    return state.posts
      .filter((post) => !post.pendingUrl && post.visible !== false)
      .map((post) => toDisplayText(post.tweetText).trim())
      .filter(Boolean)
      .join("\n\n");
  }

  return {
    applyStateToInputs,
    getCaptureCards,
    getEditingTarget,
    getThreadText,
    renderPostList,
    renderPreview,
    setEditingTarget,
    updatePostNavigation,
  };
}
