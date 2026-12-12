import {
  normalizeHandle,
  toDisplayText,
} from "./utils.js?v=verified-badge-20261213";
import {
  isGameCaptureFontFamily,
  normalizeCaptureGameFontScope,
  normalizeCaptureFontFamily,
  normalizeCaptureFontSize,
  normalizeCaptureSettings,
  normalizeCaptureOutlineColor,
  normalizeCaptureOutlineWidth,
  normalizeStylePreset,
} from "./domain/capture-settings.js?v=verified-badge-20261213";
import {
  getVisibleMediaSrcs,
  normalizeMediaItems,
  syncCommunityMediaToPost,
} from "./media.js?v=verified-badge-20261213";
import {
  formatQuoteText,
  getVisiblePostQuote,
  hasQuoteContent,
  normalizeVerifiedType,
} from "./domain/tweet-model.js?v=verified-badge-20261213";
import { parseCommunityMediaTags } from "./capture/html-export.js?v=verified-badge-20261213";
import { createCommunityMediaEditor } from "./render/community-media-editor.js?v=verified-badge-20261213";
import { createMediaSelector } from "./render/media-selector.js?v=verified-badge-20261213";
import { populateTweetMedia } from "./render/media.js?v=verified-badge-20261213";
import { createTweetCard } from "./render/tweet-card.js?v=verified-badge-20261213";
import { renderTextWithLinks } from "./render/text.js?v=verified-badge-20261213";
import { createVerifiedBadgeElement } from "./render/verified-badge.js?v=verified-badge-20261213";

export function createRenderer(elements, state, options) {
  let selectedPost = null;
  let communityEditorRefresh = null;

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
          const [removed] = items.splice(index, 1);
          if (key === "imageDataUrls" && removed?.source === "community") {
            post.communityMediaHtml = "";
            if (
              removed.mediaType === "video" &&
              removed.posterSrc &&
              items.length === 0
            ) {
              items.push({
                src: removed.posterSrc,
                ...(removed.posterRemoteUrl
                  ? { remoteUrl: removed.posterRemoteUrl }
                  : {}),
                visible: true,
                isVideoThumbnail: true,
              });
            }
            communityEditorRefresh?.();
          }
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
      if (!post.pendingUrl) {
        const badges = document.createElement("span");
        badges.className = "post-badges";
        const images = normalizeMediaItems(post.imageDataUrls).length;
        for (const text of [
          images && `이미지 ${images}`,
          hasQuoteContent(post) && "인용",
          post.translationText.trim() && "번역",
          post.videoUrls?.length && "영상",
        ]) {
          if (!text) continue;
          const badge = document.createElement("small");
          badge.textContent = text;
          badges.appendChild(badge);
        }
        if (badges.childElementCount) edit.appendChild(badges);
      }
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

  function updateEditorSummary() {
    const post = getEditingTarget();
    const posts = state.posts.filter((item) => !item.pendingUrl);
    const index = posts.indexOf(post);
    const handle = normalizeHandle(
      post.authorHandle,
      post.authorName || "X User",
    );
    const mediaCount = normalizeMediaItems(post.imageDataUrls).length;
    const quoteMediaCount = normalizeMediaItems(post.quoteDataUrls).length;
    const quoteCount = posts.filter(hasQuoteContent).length;
    const quotesHidden = state.showAllQuotes === false;

    elements.postSwitcher.classList.toggle("hidden", posts.length < 2);
    const activeLabel = `${index + 1} / ${posts.length} · ${handle}`;
    if (elements.activePostLabel.textContent !== activeLabel)
      elements.activePostLabel.textContent = activeLabel;
    elements.prevPostBtn.disabled = index <= 0;
    elements.nextPostBtn.disabled = index >= posts.length - 1;
    elements.postMetaSummary.textContent = `${handle} · 좋아요 ${post.likeCount || "0"}`;
    elements.quoteDetailSummary.textContent = [
      normalizeHandle(post.quoteAuthorHandle, post.quoteAuthorName),
      post.quoteTextMode === "preview" ? "160자" : "전체",
      quoteMediaCount ? `이미지 ${quoteMediaCount}` : "",
    ]
      .filter(Boolean)
      .join(" · ");

    elements.quoteCountBadge.classList.toggle("hidden", !quoteCount);
    const quoteLabel = `인용 ${quoteCount}`;
    if (elements.quoteCountBadge.textContent !== quoteLabel)
      elements.quoteCountBadge.textContent = quoteLabel;
    elements.quoteEditorSection.classList.toggle(
      "hidden",
      !hasQuoteContent(post),
    );
    elements.quoteHiddenBanner.classList.toggle("hidden", !quotesHidden);
    elements.quoteEditor.classList.toggle("hidden", quotesHidden);
    elements.removeImageBtn.disabled = !mediaCount;
    elements.removeQuoteImageBtn.disabled = !quoteMediaCount;
    const mediaBadge = elements.editorMediaTab.querySelector(".tab-count");
    mediaBadge.textContent = mediaCount;
    mediaBadge.classList.toggle("hidden", !mediaCount);
    elements.editorListTab.querySelector(".tab-count").textContent =
      posts.length;
  }

  function updatePostNavigation() {
    updateEditorSummary();
    renderPostList();
  }

  function syncPostCommunityMedia(post) {
    if (
      post &&
      !post.pendingUrl &&
      post.communityMediaHtml &&
      !normalizeMediaItems(post.imageDataUrls).some(
        (item) => item.source === "community",
      )
    ) {
      syncCommunityMediaToPost(
        post,
        parseCommunityMediaTags(post.communityMediaHtml),
      );
    }
  }

  function applyStateToInputs() {
    const post = getEditingTarget();
    syncPostCommunityMedia(post);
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
    elements.authorVerifiedType.value = normalizeVerifiedType(
      post.authorVerifiedType,
    );
    elements.quoteAuthorVerifiedType.value = normalizeVerifiedType(
      post.quoteAuthorVerifiedType,
    );
    elements.showImagesToggle.checked = post.showImages !== false;
    elements.showQuoteToggle.checked = post.showQuote !== false;
    elements.showQuoteMediaToggle.checked = post.showQuoteMedia !== false;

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
    const communityEditor = createCommunityMediaEditor(
      elements.communityMediaTemplate,
      post,
      () => {
        syncCommunityMediaToPost(
          post,
          parseCommunityMediaTags(post.communityMediaHtml),
        );
        applyMediaSelector(
          post,
          "imageDataUrls",
          elements.imageSelector,
          "첨부 이미지 선택",
        );
        renderPreview();
        options.onStateChange();
      },
      () => options.onCopyPostHtml(post),
      () => options.onPreviewPostHtml(post),
      () => options.onOpenMediaTab?.(),
    );
    communityEditorRefresh = communityEditor.refresh;
    elements.postCommunityMedia.replaceChildren(communityEditor.container);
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
    const quoteNameNode = quote.querySelector(".quote-name");
    quoteNameNode.textContent = author || "원문";
    quote.querySelector(".quote-verified-badge")?.remove();
    const quoteVerifiedBadge = createVerifiedBadgeElement(
      post.quoteAuthorVerifiedType,
      "verified-badge quote-verified-badge",
    );
    if (quoteVerifiedBadge) {
      quoteNameNode.after(quoteVerifiedBadge);
    }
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
    state.posts.forEach(syncPostCommunityMedia);
    updateEditorSummary();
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
      card.tabIndex = 0;
      card.setAttribute("aria-label", `${index + 1}번째 글 편집`);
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
