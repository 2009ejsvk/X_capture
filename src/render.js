import {
  currentDateTimeLabel,
  normalizeHandle,
  stripLeadingReplyMentions,
  toDisplayText,
} from "./utils.js?v=post-editor-20261210";
import {
  isGameCaptureFontFamily,
  normalizeCaptureGameFontScope,
  normalizeCaptureFontFamily,
  normalizeCaptureFontSize,
  normalizeCaptureOutlineColor,
  normalizeCaptureOutlineWidth,
  normalizeExportFormat,
  normalizeExportScale,
  normalizeStylePreset,
} from "./domain/capture-settings.js?v=post-editor-20261210";
import {
  MAX_MEDIA_ITEMS,
  normalizeMediaLayout,
  getVisibleMediaSrcs,
  normalizeMediaItems,
} from "./media.js?v=post-editor-20261210";
import {
  formatQuoteText,
  normalizeQuoteTextMode,
} from "./domain/tweet-model.js?v=post-editor-20261210";
import { getOrderedPosts } from "./domain/post-order.js?v=post-editor-20261210";
import { createCommunityMediaEditor } from "./render/community-media-editor.js?v=post-editor-20261210";
import { createMediaSelector } from "./render/media-selector.js?v=post-editor-20261210";
import { populateTweetMedia } from "./render/media.js?v=post-editor-20261210";
import { createReplyTweetCard } from "./render/reply-card.js?v=post-editor-20261210";
import { resolveSourceMeta } from "./render/source-meta.js?v=post-editor-20261210";
import { renderTextWithLinks } from "./render/text.js?v=post-editor-20261210";

export function createRenderer(elements, state, options = {}) {
  // 편집 시트가 가리키는 글: "main", 이전 글의 stateIndex, 또는 null.
  let editingTarget = null;
  let openReplyIndex = null;
  const mainCard = elements.captureArea.querySelector(".tweet-card");
  const mainCommunityEditor = createCommunityMediaEditor(
    elements.communityMediaTemplate,
    state,
    notifyStateChange,
    () => options.onCopyPostHtml("main"),
    () => options.onPreviewPostHtml("main"),
  );
  elements.mainCommunityMedia.appendChild(mainCommunityEditor.container);
  const quoteTemplate = elements.previewQuote.cloneNode(true);
  quoteTemplate.removeAttribute("id");
  quoteTemplate
    .querySelectorAll("[id]")
    .forEach((node) => node.removeAttribute("id"));

  function normalizeThreadLayout(value) {
    return value === "merged" ? "merged" : "separate";
  }

  function handleKey(value) {
    return normalizeHandle(value, "").replace(/^@/, "").toLowerCase();
  }
  function readImageFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () =>
        resolve(typeof reader.result === "string" ? reader.result : "");
      reader.onerror = () => reject(new Error("이미지를 읽지 못했습니다."));
      reader.readAsDataURL(file);
    });
  }

  function reorderMediaItems(items, fromIndex, toIndex) {
    const next = normalizeMediaItems(items);
    if (
      !next[fromIndex] ||
      toIndex < 0 ||
      toIndex >= next.length ||
      fromIndex === toIndex
    ) {
      return null;
    }

    const [moved] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, moved);
    return next;
  }

  function removeMediaItem(items, index) {
    const next = normalizeMediaItems(items);
    if (!next[index]) {
      return null;
    }

    next.splice(index, 1);
    return next;
  }

  function notifyStateChange() {
    if (typeof options.onStateChange === "function") {
      options.onStateChange();
    }
  }

  function createMoveControls(target, position, count) {
    const controls = document.createElement("div");
    controls.className = "post-move-controls";
    for (const [direction, label, icon] of [
      [-1, "위로", "↑"],
      [1, "아래로", "↓"],
    ]) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "btn btn-ghost btn-small";
      button.textContent = icon;
      button.dataset.movePost = String(direction);
      button.setAttribute("aria-label", `${position + 1}번째 글 ${label} 이동`);
      button.disabled =
        position + direction < 0 || position + direction >= count;
      button.addEventListener("click", () =>
        options.onMovePost(target, direction),
      );
      controls.appendChild(button);
    }
    return controls;
  }

  function renderReplyEditors() {
    if (!elements.replyEditorList) {
      return;
    }

    const orderedPosts = getOrderedPosts(state);
    elements.replyEditorList.innerHTML = "";

    if (orderedPosts.length === 1) {
      elements.replyEditorList.classList.add("hidden");
      return;
    }

    orderedPosts.forEach(({ item, target: stateIndex }, orderIndex) => {
      const isOpen = openReplyIndex === stateIndex;
      const isMain = stateIndex === "main";
      const editorItem = document.createElement("section");
      editorItem.className = "reply-editor-item thread-editor-card";
      editorItem.classList.toggle("is-open", isOpen);
      editorItem.classList.toggle("is-muted", item.visible === false);
      editorItem.dataset.replyIndex = String(stateIndex);

      const header = document.createElement("header");
      header.className = "reply-editor-header";

      const sequence = document.createElement("span");
      sequence.className = "thread-editor-sequence";
      sequence.textContent = String(orderIndex + 1);

      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = "reply-editor-toggle";
      if (!isMain && !item.pendingUrl) {
        toggle.setAttribute("aria-expanded", String(isOpen));
      }
      toggle.disabled = Boolean(item.pendingUrl);
      const title = document.createElement("span");
      title.className = "reply-editor-title";
      const snippet = document.createElement("span");
      snippet.className = "reply-editor-snippet";
      toggle.appendChild(title);
      toggle.appendChild(snippet);
      toggle.addEventListener("click", () => {
        if (isMain) {
          options.onEditMainPost();
          return;
        }
        openReplyIndex = isOpen ? null : stateIndex;
        editingTarget = openReplyIndex;
        renderReplyEditors();
        renderPreview();
        if (!isOpen && typeof options.onEditTargetChange === "function") {
          options.onEditTargetChange();
        }
      });
      const updateTitle = () => {
        const currentItem = state.replyParents[stateIndex] || item;
        const authorName = String(currentItem.authorName || "").trim();
        const authorHandle = normalizeHandle(currentItem.authorHandle, "");
        title.textContent = toDisplayText(
          (item.pendingUrl
            ? "불러오기 실패"
            : [authorName, authorHandle].filter(Boolean).join(" ")) ||
            `글 ${orderIndex + 1}`,
        );
        const firstLine = String(
          item.pendingUrl || (isMain ? item.tweetText : currentItem.text) || "",
        )
          .split("\n")
          .find((line) => line.trim());
        snippet.textContent = toDisplayText(
          firstLine ? firstLine.trim() : "본문 없음",
        );
      };
      updateTitle();

      const visibilityRow = document.createElement("label");
      visibilityRow.className = "check-option reply-visibility-option";
      const visibilityToggle = document.createElement("input");
      visibilityToggle.type = "checkbox";
      visibilityToggle.checked = item.visible !== false;
      visibilityToggle.addEventListener("change", (event) => {
        if (!state.replyParents[stateIndex]) {
          return;
        }
        state.replyParents[stateIndex].visible = Boolean(event.target.checked);
        editorItem.classList.toggle("is-muted", !event.target.checked);
        renderPreview();
        notifyStateChange();
      });
      const visibilityText = document.createElement("span");
      visibilityText.textContent = "표시";
      visibilityRow.appendChild(visibilityToggle);
      visibilityRow.appendChild(visibilityText);

      header.appendChild(sequence);
      header.appendChild(toggle);
      if (!isMain && !item.pendingUrl) {
        header.appendChild(visibilityRow);
      }
      header.appendChild(
        createMoveControls(stateIndex, orderIndex, orderedPosts.length),
      );
      editorItem.appendChild(header);

      // 접힌 글은 한 줄 요약만 그린다. 스레드가 길어도 화면이 늘어나지 않는다.
      if (!isOpen) {
        elements.replyEditorList.appendChild(editorItem);
        return;
      }

      const fields = document.createElement("div");
      fields.className = "reply-editor-grid reply-editor-body";

      const metaSection = document.createElement("details");
      metaSection.className = "editor-subsection";
      const metaSummary = document.createElement("summary");
      const metaSummaryTitle = document.createElement("span");
      metaSummaryTitle.textContent = "작성자 · 날짜 · 반응 수";
      const metaSummaryHint = document.createElement("small");
      metaSummaryHint.textContent = "필요할 때만 수정";
      metaSummary.appendChild(metaSummaryTitle);
      metaSummary.appendChild(metaSummaryHint);
      metaSection.appendChild(metaSummary);
      const metaFields = document.createElement("div");
      metaFields.className = "editor-grid editor-subsection-content";
      metaSection.appendChild(metaFields);

      const appendField = (property, labelText, fieldOptions = {}) => {
        const group = document.createElement("div");
        group.className = "field-group";
        if (fieldOptions.full) {
          group.classList.add("field-span-full");
        }

        const inputId = `reply-${property}-${stateIndex}`;
        const label = document.createElement("label");
        label.htmlFor = inputId;
        label.textContent = labelText;

        let input;
        if (fieldOptions.type === "textarea") {
          input = document.createElement("textarea");
          input.rows = fieldOptions.rows || 4;
          input.placeholder = fieldOptions.placeholder || "";
        } else if (fieldOptions.type === "select") {
          input = document.createElement("select");
          fieldOptions.options.forEach(({ value, text }) => {
            const option = document.createElement("option");
            option.value = value;
            option.textContent = text;
            input.appendChild(option);
          });
        } else {
          input = document.createElement("input");
          input.type = "text";
          if (fieldOptions.inputMode) {
            input.inputMode = fieldOptions.inputMode;
          }
          if (fieldOptions.maxLength) {
            input.maxLength = fieldOptions.maxLength;
          }
        }

        input.id = inputId;
        input.value = String(item[property] || "");
        input.addEventListener(
          fieldOptions.type === "select" ? "change" : "input",
          (event) => {
            if (!state.replyParents[stateIndex]) {
              return;
            }
            state.replyParents[stateIndex][property] = event.target.value;
            if (
              property === "authorName" ||
              property === "authorHandle" ||
              property === "text"
            ) {
              updateTitle();
            }
            renderPreview();
            notifyStateChange();
          },
        );

        group.appendChild(label);
        group.appendChild(input);
        (fieldOptions.container || fields).appendChild(group);
      };

      appendField("authorName", "작성자명", {
        maxLength: 40,
        container: metaFields,
      });
      appendField("authorHandle", "핸들", {
        maxLength: 40,
        container: metaFields,
      });
      appendField("tweetDate", "날짜", {
        full: true,
        maxLength: 40,
        container: metaFields,
      });
      appendField("text", "본문", {
        type: "textarea",
        rows: 5,
        full: true,
        placeholder: "본문을 입력하세요.",
      });
      appendField("translationText", "번역", {
        type: "textarea",
        rows: 4,
        full: true,
        placeholder: "번역 내용을 입력하세요.",
      });

      const metrics = document.createElement("div");
      metrics.className = "metrics-grid field-span-full reply-metrics-grid";
      [
        ["replyCount", "댓글"],
        ["retweetCount", "리트윗"],
        ["likeCount", "좋아요"],
        ["bookmarkCount", "북마크"],
      ].forEach(([property, labelText]) => {
        const group = document.createElement("div");
        group.className = "field-group";
        const inputId = `reply-${property}-${stateIndex}`;
        const label = document.createElement("label");
        label.htmlFor = inputId;
        label.textContent = labelText;
        const input = document.createElement("input");
        input.id = inputId;
        input.type = "text";
        input.inputMode = "numeric";
        input.maxLength = 20;
        input.value = String(item[property] || "0");
        input.addEventListener("input", (event) => {
          if (!state.replyParents[stateIndex]) {
            return;
          }
          state.replyParents[stateIndex][property] = event.target.value;
          renderPreview();
          notifyStateChange();
        });
        group.appendChild(label);
        group.appendChild(input);
        metrics.appendChild(group);
      });
      metaFields.appendChild(metrics);
      fields.appendChild(metaSection);

      appendField("mediaLayout", "이미지 배치", {
        type: "select",
        full: true,
        options: [
          { value: "vertical", text: "세로" },
          { value: "row", text: "가로 한 줄" },
          { value: "five", text: "5장씩 줄바꿈" },
          { value: "grid", text: "두 칸 격자" },
        ],
      });
      editorItem.appendChild(fields);

      const mediaEdit = document.createElement("div");
      mediaEdit.className = "field-group reply-media-edit";
      const mediaInputId = `reply-image-input-${stateIndex}`;
      const mediaLabel = document.createElement("label");
      mediaLabel.htmlFor = mediaInputId;
      mediaLabel.textContent = "이미지 수정 · 추가";

      const mediaRow = document.createElement("div");
      mediaRow.className = "image-row";
      const mediaInput = document.createElement("input");
      mediaInput.id = mediaInputId;
      mediaInput.type = "file";
      mediaInput.accept = "image/*";
      mediaInput.multiple = true;
      mediaInput.addEventListener("change", async (event) => {
        if (!state.replyParents[stateIndex]) {
          return;
        }
        const currentItems = normalizeMediaItems(
          state.replyParents[stateIndex].dataUrls,
        );
        const remainingSlots = Math.max(
          MAX_MEDIA_ITEMS - currentItems.length,
          0,
        );
        const files = Array.from(event.target.files || []).slice(
          0,
          remainingSlots,
        );
        event.target.value = "";
        if (!files.length) {
          return;
        }

        try {
          const loaded = await Promise.all(
            files.map((file) => readImageFileAsDataUrl(file)),
          );
          if (!state.replyParents.includes(item)) {
            return;
          }
          item.dataUrls = normalizeMediaItems([
            ...normalizeMediaItems(item.dataUrls),
            ...loaded.filter(Boolean),
          ]);
          renderPreview();
          renderReplyEditors();
          notifyStateChange();
        } catch (error) {
          mediaInput.setCustomValidity("이미지를 읽지 못했습니다.");
          mediaInput.reportValidity();
          mediaInput.setCustomValidity("");
        }
      });

      const removeMediaButton = document.createElement("button");
      removeMediaButton.className = "btn btn-ghost reply-media-remove";
      removeMediaButton.type = "button";
      removeMediaButton.textContent = "전체 삭제";
      removeMediaButton.disabled = !normalizeMediaItems(item.dataUrls).length;
      removeMediaButton.addEventListener("click", () => {
        if (!state.replyParents[stateIndex]) {
          return;
        }
        state.replyParents[stateIndex].dataUrls = [];
        renderPreview();
        renderReplyEditors();
        notifyStateChange();
      });

      mediaRow.appendChild(mediaInput);
      mediaRow.appendChild(removeMediaButton);
      mediaEdit.appendChild(mediaLabel);
      mediaEdit.appendChild(mediaRow);
      const mediaHint = document.createElement("small");
      mediaHint.className = "reply-media-hint";
      mediaHint.textContent = `이미지가 없어도 추가할 수 있으며 최대 ${MAX_MEDIA_ITEMS}장까지 가능합니다.`;
      mediaEdit.appendChild(mediaHint);
      editorItem.appendChild(mediaEdit);

      const mediaSelector = createMediaSelector(
        `${title.textContent} 이미지 선택`,
        item.dataUrls,
        (index, visible) => {
          if (!state.replyParents[stateIndex]) {
            return;
          }
          const items = normalizeMediaItems(
            state.replyParents[stateIndex].dataUrls,
          );
          if (!items[index]) {
            return;
          }
          items[index].visible = visible;
          state.replyParents[stateIndex].dataUrls = items;
          renderPreview();
          notifyStateChange();
        },
        {
          onMove: (fromIndex, toIndex) => {
            if (!state.replyParents[stateIndex]) {
              return;
            }
            const next = reorderMediaItems(
              state.replyParents[stateIndex].dataUrls,
              fromIndex,
              toIndex,
            );
            if (!next) {
              return;
            }
            state.replyParents[stateIndex].dataUrls = next;
            renderPreview();
            renderReplyEditors();
            notifyStateChange();
          },
          onRemove: (index) => {
            if (!state.replyParents[stateIndex]) {
              return;
            }
            const next = removeMediaItem(
              state.replyParents[stateIndex].dataUrls,
              index,
            );
            if (!next) {
              return;
            }
            state.replyParents[stateIndex].dataUrls = next;
            renderPreview();
            renderReplyEditors();
            notifyStateChange();
          },
        },
      );
      if (mediaSelector) {
        mediaSelector.classList.add("reply-inline-media");
        editorItem.appendChild(mediaSelector);
      }

      const communityEditor = createCommunityMediaEditor(
        elements.communityMediaTemplate,
        item,
        notifyStateChange,
        () => options.onCopyPostHtml(stateIndex),
        () => options.onPreviewPostHtml(stateIndex),
      );
      editorItem.appendChild(communityEditor.container);

      if (typeof options.onSaveCard === "function") {
        const saveOne = document.createElement("button");
        saveOne.type = "button";
        saveOne.className = "btn btn-ghost reply-save-one";
        saveOne.textContent = "이 글만 이미지로 저장";
        saveOne.disabled = item.visible === false;
        saveOne.addEventListener("click", () => {
          options.onSaveCard(stateIndex);
        });
        editorItem.appendChild(saveOne);
      }

      elements.replyEditorList.appendChild(editorItem);
    });

    elements.replyEditorList.classList.remove("hidden");
  }

  function renderMediaSelectors() {
    if (elements.mainImageSelector) {
      elements.mainImageSelector.innerHTML = "";
      const selector = createMediaSelector(
        "메인 이미지 선택",
        state.imageDataUrls,
        (index, visible) => {
          const items = normalizeMediaItems(state.imageDataUrls);
          if (!items[index]) {
            return;
          }
          items[index].visible = visible;
          state.imageDataUrls = items;
          renderPreview();
          renderMediaSelectors();
          notifyStateChange();
        },
        {
          onMove: (fromIndex, toIndex) => {
            const next = reorderMediaItems(
              state.imageDataUrls,
              fromIndex,
              toIndex,
            );
            if (!next) {
              return;
            }
            state.imageDataUrls = next;
            renderPreview();
            renderMediaSelectors();
            notifyStateChange();
          },
          onRemove: (index) => {
            const next = removeMediaItem(state.imageDataUrls, index);
            if (!next) {
              return;
            }
            state.imageDataUrls = next;
            renderPreview();
            applyStateToInputs();
            notifyStateChange();
          },
        },
      );
      if (selector) {
        elements.mainImageSelector.appendChild(selector);
        elements.mainImageSelector.classList.remove("hidden");
      } else {
        elements.mainImageSelector.classList.add("hidden");
      }
    }

    if (elements.quoteImageSelector) {
      elements.quoteImageSelector.innerHTML = "";
      const selector = createMediaSelector(
        "리트윗 원문 이미지 선택",
        state.quoteDataUrls,
        (index, visible) => {
          const items = normalizeMediaItems(state.quoteDataUrls);
          if (!items[index]) {
            return;
          }
          items[index].visible = visible;
          state.quoteDataUrls = items;
          renderPreview();
          renderMediaSelectors();
          notifyStateChange();
        },
        {
          onMove: (fromIndex, toIndex) => {
            const next = reorderMediaItems(
              state.quoteDataUrls,
              fromIndex,
              toIndex,
            );
            if (!next) {
              return;
            }
            state.quoteDataUrls = next;
            renderPreview();
            renderMediaSelectors();
            notifyStateChange();
          },
          onRemove: (index) => {
            const next = removeMediaItem(state.quoteDataUrls, index);
            if (!next) {
              return;
            }
            state.quoteDataUrls = next;
            renderPreview();
            renderMediaSelectors();
            notifyStateChange();
          },
        },
      );
      if (selector) {
        elements.quoteImageSelector.appendChild(selector);
        elements.quoteImageSelector.classList.remove("hidden");
      } else {
        elements.quoteImageSelector.classList.add("hidden");
      }
    }
  }

  function applyStateToInputs() {
    const hasReplyThread = Boolean(
      Array.isArray(state.replyParents) && state.replyParents.length,
    );
    const hasQuoteEditorContent = Boolean(
      String(state.quoteAuthorName || "").trim() ||
      String(state.quoteAuthorHandle || "").trim() ||
      String(state.quoteText || "").trim() ||
      String(state.quoteAuthorProfileImageSrc || "").trim() ||
      normalizeMediaItems(state.quoteDataUrls).length,
    );
    const mediaCount = normalizeMediaItems(state.imageDataUrls).length;
    elements.editorMediaTab.textContent = mediaCount
      ? `이미지 ${mediaCount}`
      : "이미지";
    elements.editorReplyTab.textContent = hasReplyThread
      ? `글 목록 ${1 + state.replyParents.filter((item) => !item.pendingUrl).length}`
      : "글 목록";
    elements.threadEditorTitle.textContent = state.multiPost
      ? "글 목록과 순서"
      : "대화의 이전 글";
    elements.threadVisibilityLabel.textContent = state.multiPost
      ? "추가 글 표시"
      : "답글 표시";
    elements.editorReplyTab.disabled = !hasReplyThread;

    elements.authorName.value = toDisplayText(state.authorName);
    elements.authorHandle.value = toDisplayText(state.authorHandle);
    elements.tweetDate.value = state.tweetDate;
    elements.tweetText.value = toDisplayText(state.tweetText);
    elements.translationText.value = toDisplayText(state.translationText);
    elements.replyCount.value = state.replyCount;
    elements.retweetCount.value = state.retweetCount;
    elements.likeCount.value = state.likeCount;
    elements.bookmarkCount.value = state.bookmarkCount;
    elements.mediaLayout.value = state.mediaLayout;
    mainCommunityEditor.refresh();
    if (elements.threadLayout) {
      elements.threadLayout.value = normalizeThreadLayout(state.threadLayout);
    }
    elements.showReplyToggle.checked = Boolean(state.showReply);
    elements.showReplyMediaToggle.checked = Boolean(state.showReplyMedia);
    elements.showQuoteToggle.checked = Boolean(state.showQuote);
    elements.showQuoteMediaToggle.checked = Boolean(state.showQuoteMedia);
    elements.quoteTextMode.value = normalizeQuoteTextMode(state.quoteTextMode);
    elements.quoteMediaLayout.value = state.quoteMediaLayout;
    elements.quoteAuthorName.value = toDisplayText(state.quoteAuthorName);
    elements.quoteAuthorHandle.value = toDisplayText(state.quoteAuthorHandle);
    elements.quoteText.value = toDisplayText(state.quoteText);
    elements.stylePreset.value = normalizeStylePreset(state.stylePreset);
    elements.captureFontSize.value = normalizeCaptureFontSize(
      state.captureFontSize,
    );
    elements.captureFontFamily.value = normalizeCaptureFontFamily(
      state.captureFontFamily,
    );
    elements.captureGameFontScope.value = normalizeCaptureGameFontScope(
      state.captureGameFontScope,
    );
    elements.captureOutlineWidth.value = normalizeCaptureOutlineWidth(
      state.captureOutlineWidth,
    );
    elements.captureOutlineColor.value = normalizeCaptureOutlineColor(
      state.captureOutlineColor,
    );
    elements.captureTextShadow.checked = state.captureTextShadow === true;
    elements.exportFormat.value = normalizeExportFormat(state.exportFormat);
    elements.exportScale.value = normalizeExportScale(state.exportScale);
    elements.quoteEditorSection.classList.toggle(
      "hidden",
      !hasQuoteEditorContent,
    );
    renderReplyEditors();
    renderMediaSelectors();
  }

  function applyImageSource(imageElement, source) {
    const nextSource = String(source || "").trim();
    if (!nextSource) {
      imageElement.removeAttribute("src");
      return false;
    }

    const currentSource = String(imageElement.getAttribute("src") || "").trim();
    if (currentSource !== nextSource) {
      // Clear previous bitmap first to avoid stale frame capture while switching.
      imageElement.removeAttribute("src");
      imageElement.src = nextSource;
    }

    return true;
  }

  function renderReplyList() {
    mainCard.querySelector(".merged-thread-summary")?.remove();
    const merged = normalizeThreadLayout(state.threadLayout) === "merged";
    let previousHandle = null;
    const cards = [];
    for (const { item, target } of getOrderedPosts(state)) {
      let card = mainCard;
      if (target !== "main") {
        if (!state.showReply || item.visible === false || item.pendingUrl) {
          continue;
        }
        const hasMedia =
          state.showReplyMedia && getVisibleMediaSrcs(item.dataUrls).length;
        if (
          !item.linkedPost &&
          !item.text?.trim() &&
          !item.translationText?.trim() &&
          !hasMedia
        ) {
          continue;
        }
        card = createReplyTweetCard(item, {
          showReplyMedia: state.showReplyMedia,
          mediaLayout: normalizeMediaLayout(item.mediaLayout),
        });
        card.dataset.replyIndex = String(target);
        if (item.quote) {
          const quote = quoteTemplate.cloneNode(true);
          renderQuote(quote, {
            ...item.quote,
            showQuote: true,
            showQuoteMedia: true,
          });
          card.querySelector(".tweet-media").after(quote);
        }
      }
      const currentHandle = handleKey(item.authorHandle);
      card.classList.toggle("is-editing", editingTarget === target);
      card.classList.toggle(
        "is-merge-continuation",
        merged && Boolean(currentHandle) && previousHandle === currentHandle,
      );
      previousHandle = currentHandle;
      cards.push(card);
    }
    const showSummary = merged && cards.length > 1;
    elements.captureArea.dataset.threadLayout = showSummary
      ? "merged"
      : "separate";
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
      summary
        .querySelectorAll("[id]")
        .forEach((node) => node.removeAttribute("id"));
      last.appendChild(summary);
    }
    elements.previewReplyList.replaceChildren(...cards);
    elements.previewReplyList.classList.remove("hidden");
  }

  function getMainCard() {
    return mainCard;
  }

  // 저장 대상이 되는 카드 목록(화면에 보이는 순서).
  function getCaptureCards() {
    return Array.from(elements.previewReplyList.children);
  }

  // 미리보기에 보이는 글의 본문을 위에서부터 순서대로 이어 붙인다.
  function getThreadText() {
    const normalize = (value) =>
      toDisplayText(
        stripLeadingReplyMentions(String(value || "").replace(/\r\n/g, "\n")),
      ).trim();
    return getOrderedPosts(state)
      .filter(
        ({ item, target }) =>
          target === "main" ||
          (state.showReply && item.visible !== false && !item.pendingUrl),
      )
      .map(({ item, target }) => {
        const isMain = target === "main";
        const text = isMain ? state.tweetText : item.text;
        const stripMentions = isMain
          ? state.replyParents.some((post) => !post.pendingUrl) &&
            !state.multiPost
          : !item.linkedPost;
        return stripMentions ? normalize(text) : toDisplayText(text).trim();
      })
      .filter(Boolean)
      .join("\n\n");
  }

  function setEditingTarget(target) {
    editingTarget =
      target === "main" || Number.isInteger(target) ? target : null;
    const nextOpenReply = Number.isInteger(editingTarget)
      ? editingTarget
      : null;
    if (nextOpenReply !== openReplyIndex) {
      openReplyIndex = nextOpenReply;
      renderReplyEditors();
    }
    renderPreview();
  }

  function getOpenReplyEditor() {
    return openReplyIndex === null
      ? null
      : elements.replyEditorList.querySelector(
          `[data-reply-index="${openReplyIndex}"]`,
        );
  }

  function renderQuote(quote, post) {
    const avatar = quote.querySelector(".quote-avatar");
    const name = quote.querySelector(".quote-name");
    const handle = quote.querySelector(".quote-handle");
    const text = quote.querySelector(".quote-text");
    const media = quote.querySelector(".quote-media");
    const quoteName = String(post.quoteAuthorName || "").trim();
    const quoteHandle = normalizeHandle(post.quoteAuthorHandle, "");
    const quoteAuthorProfileImageSrc = String(
      post.quoteAuthorProfileImageSrc || "",
    ).trim();
    const quoteText = String(post.quoteText || "")
      .replace(/\r\n/g, "\n")
      .trim();
    const quoteMedia = getVisibleMediaSrcs(post.quoteDataUrls);
    const showQuote = Boolean(post.showQuote);
    const showQuoteMedia = Boolean(post.showQuoteMedia);
    const hasQuoteText = Boolean(quoteName || quoteHandle || quoteText);
    const hasQuoteMedia = Boolean(quoteMedia.length);
    const quoteVisible =
      showQuote &&
      (hasQuoteText ||
        quoteAuthorProfileImageSrc ||
        (showQuoteMedia && hasQuoteMedia));

    media.innerHTML = "";
    if (showQuoteMedia && quoteMedia.length) {
      populateTweetMedia(
        media,
        quoteMedia,
        "인용 트윗 이미지",
        post.quoteMediaLayout,
      );
      media.querySelectorAll("img").forEach((image) => {
        image.className = "quote-image";
      });
    } else {
      media.classList.add("hidden");
      media.removeAttribute("data-count");
    }

    if (quoteVisible) {
      if (quoteAuthorProfileImageSrc) {
        avatar.crossOrigin = "anonymous";
        avatar.referrerPolicy = "no-referrer";
        applyImageSource(avatar, quoteAuthorProfileImageSrc);
        avatar.classList.remove("hidden");
      } else {
        avatar.removeAttribute("src");
        avatar.classList.add("hidden");
      }
      name.textContent = toDisplayText(quoteName || "원문");
      handle.textContent = toDisplayText(quoteHandle || "");
      renderTextWithLinks(text, formatQuoteText(quoteText, post.quoteTextMode));
      quote.classList.remove("hidden");
      return;
    }

    avatar.removeAttribute("src");
    avatar.classList.add("hidden");
    name.textContent = "";
    handle.textContent = "";
    text.textContent = "";
    quote.classList.add("hidden");
  }

  function renderPreview() {
    elements.captureArea.dataset.stylePreset = normalizeStylePreset(
      state.stylePreset,
    );
    elements.captureArea.dataset.fontSize = normalizeCaptureFontSize(
      state.captureFontSize,
    );
    const captureFontFamily = normalizeCaptureFontFamily(
      state.captureFontFamily,
    );
    const usesGameFont = isGameCaptureFontFamily(captureFontFamily);
    const captureFontScope = usesGameFont
      ? normalizeCaptureGameFontScope(state.captureGameFontScope)
      : "all";
    elements.captureArea.dataset.fontFamily = captureFontFamily;
    elements.captureArea.dataset.fontScope = captureFontScope;
    elements.captureArea.dataset.textShadow =
      state.captureTextShadow === true ? "on" : "off";
    elements.captureArea.style.setProperty(
      "--capture-outline-width",
      `${normalizeCaptureOutlineWidth(state.captureOutlineWidth)}px`,
    );
    elements.captureArea.style.setProperty(
      "--capture-outline-color",
      normalizeCaptureOutlineColor(state.captureOutlineColor),
    );
    if (elements.captureFontSample) {
      elements.captureFontSample.dataset.fontFamily = captureFontFamily;
    }
    elements.captureGameFontScope.disabled = !usesGameFont;

    const trimmedName = state.authorName.trim() || "X User";
    const trimmedHandle = state.authorHandle.trim() || "@x";
    const handleWithPrefix = trimmedHandle.startsWith("@")
      ? trimmedHandle
      : `@${trimmedHandle}`;

    elements.previewName.textContent = toDisplayText(trimmedName);
    elements.previewHandle.textContent = toDisplayText(handleWithPrefix);
    elements.previewDate.textContent =
      state.tweetDate.trim() || currentDateTimeLabel();
    const rawText = String(state.tweetText || "").replace(/\r\n/g, "\n");
    const displayText =
      !state.multiPost &&
      Array.isArray(state.replyParents) &&
      state.replyParents.some((item) => !item.pendingUrl)
        ? stripLeadingReplyMentions(rawText)
        : rawText;
    renderTextWithLinks(
      elements.previewText,
      /\S/.test(displayText) ? toDisplayText(displayText) : "",
    );

    if (elements.previewTranslation && elements.previewTranslationText) {
      const rawTranslation = String(state.translationText || "").replace(
        /\r\n/g,
        "\n",
      );
      if (/\S/.test(rawTranslation)) {
        elements.previewTranslationText.textContent =
          toDisplayText(rawTranslation);
        elements.previewTranslation.classList.remove("hidden");
      } else {
        elements.previewTranslationText.textContent = "";
        elements.previewTranslation.classList.add("hidden");
      }
    }

    elements.previewReplyCount.textContent = state.replyCount.trim() || "0";
    elements.previewRetweetCount.textContent = state.retweetCount.trim() || "0";
    elements.previewLikeCount.textContent = state.likeCount.trim() || "0";
    elements.previewBookmarkCount.textContent =
      state.bookmarkCount.trim() || "0";

    const initial = trimmedName.charAt(0).toUpperCase();
    elements.previewAvatarInitial.textContent = initial || "X";
    if (state.profileImageSrc) {
      elements.previewAvatarImage.crossOrigin = "anonymous";
      elements.previewAvatarImage.referrerPolicy = "no-referrer";
      applyImageSource(elements.previewAvatarImage, state.profileImageSrc);
      elements.previewAvatarImage.classList.remove("hidden");
      elements.previewAvatarInitial.classList.add("hidden");
    } else {
      elements.previewAvatarImage.removeAttribute("src");
      elements.previewAvatarImage.classList.add("hidden");
      elements.previewAvatarInitial.classList.remove("hidden");
    }

    populateTweetMedia(
      elements.previewMedia,
      state.imageDataUrls,
      "트윗 첨부 이미지",
      state.mediaLayout,
    );
    renderQuote(elements.previewQuote, state);

    const { sourceHost } = resolveSourceMeta(state.sourceUrl);
    elements.previewSource.textContent = sourceHost;

    const trimmedSourceUrl = String(state.sourceUrl || "").trim();
    if (trimmedSourceUrl) {
      elements.previewOriginalUrl.textContent = trimmedSourceUrl;
      elements.previewOriginalUrl.classList.remove("hidden");
    } else {
      elements.previewOriginalUrl.textContent = "";
      elements.previewOriginalUrl.classList.add("hidden");
    }
    renderReplyList();
  }

  return {
    applyStateToInputs,
    getCaptureCards,
    getMainCard,
    getEditingTarget: () => editingTarget,
    getOpenReplyEditor,
    getThreadText,
    renderPreview,
    setEditingTarget,
  };
}
