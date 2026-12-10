import {
  captureElementsAsImages,
  waitForCaptureImages,
} from "./src/capture.js?v=post-editor-20261210";
import { createCaptureFilename } from "./src/capture/filename.js?v=post-editor-20261210";
import { buildTweetHtmlExport } from "./src/capture/html-export.js?v=post-editor-20261210";
import { planTargetPages } from "./src/capture/pages.js?v=post-editor-20261210";
import {
  enhanceSelectAsChips,
  syncChips,
} from "./src/app/chips.js?v=post-editor-20261210";
import { getElements } from "./src/app/elements.js?v=post-editor-20261210";
import {
  getTweetUrls,
  loadTweetBatch,
  toLinkedPost,
} from "./src/app/tweet-loader.js?v=post-editor-20261210";
import { normalizeCaptureSettings } from "./src/domain/capture-settings.js?v=post-editor-20261210";
import {
  createInitialState,
  EMPTY_POST_TEXT,
} from "./src/domain/tweet-model.js?v=post-editor-20261210";
import {
  getOrderedPosts,
  movePost,
  setPostOrder,
} from "./src/domain/post-order.js?v=post-editor-20261210";
import {
  DEFAULT_MEDIA_LAYOUT,
  MAX_MEDIA_ITEMS,
  normalizeMediaLayout,
  normalizeMediaItems,
} from "./src/media.js?v=post-editor-20261210";
import { createRenderer } from "./src/render.js?v=post-editor-20261210";

(function () {
  const LEGACY_DRAFT_KEY = "x-capture:draft:v1";
  const DRAFT_KEY = "x-capture:draft:v2";
  const DRAFT_SAVE_DELAY_MS = 400;
  const elements = getElements();

  const state = createInitialState();
  const renderer = createRenderer(elements, state, {
    onStateChange: scheduleDraftSave,
    onSaveCard: (stateIndex) => saveSingleCard(stateIndex),
    onCopyPostHtml: copyThreadHtml,
    onPreviewPostHtml: openHtmlPreview,
    onMovePost: moveOrderedPost,
    onEditMainPost: () => editCard("main"),
    onEditTargetChange: scrollEditedCardIntoView,
  });
  const desktopQuery = window.matchMedia("(min-width: 980px)");
  let toastTimer = 0;
  let toastAction = null;

  function applyStateToInputs() {
    renderer.applyStateToInputs();
    syncChips();
    refreshThreadControls();
  }

  function renderPreview() {
    renderer.renderPreview();
    syncChips();
  }

  function refreshThreadControls() {
    const retryCount = getPendingPosts().length;
    const replyCount = state.replyParents.length - retryCount;
    elements.openThreadBtn.classList.toggle(
      "hidden",
      !state.replyParents.length,
    );
    elements.openThreadBtn.textContent = `글 목록 ${replyCount + 1}`;
    elements.saveMainOnlyBtn.classList.toggle("hidden", !replyCount);
    elements.fetchBtn.textContent = hasWorkingPost() ? "링크 추가" : "불러오기";
    elements.retryPostsBtn.classList.toggle("hidden", !retryCount);
    elements.retryPostsBtn.textContent = `실패한 링크 다시 시도 (${retryCount})`;
    const videoCount = getVideoDownloads().length;
    elements.downloadVideoBtn.classList.toggle("hidden", videoCount === 0);
    elements.downloadVideoBtn.textContent =
      videoCount > 1 ? `영상 저장 (${videoCount})` : "영상 저장";
  }
  let activeFetchController = null;
  let queuedPaste = false;
  let previewExpanded = false;
  let activeEditorTab = "post";
  let isCapturing = false;
  let draftSaveTimer = 0;
  let draftRestored = false;
  let htmlPreviewResult = null;

  function setEditorTab(nextTab) {
    const tabs = {
      post: [elements.editorPostTab, elements.mainEditorSection],
      media: [elements.editorMediaTab, elements.mediaEditorSection],
      reply: [elements.editorReplyTab, elements.replyEditorSection],
    };
    const requestedTab = tabs[nextTab];
    activeEditorTab =
      requestedTab && !requestedTab[0].disabled ? nextTab : "post";

    Object.entries(tabs).forEach(([tabName, [button, panel]]) => {
      const isActive = tabName === activeEditorTab;
      button.classList.toggle("is-active", isActive);
      button.setAttribute("aria-selected", String(isActive));
      button.tabIndex = isActive ? 0 : -1;
      panel.classList.toggle("hidden", !isActive);
    });
  }

  // 상태 안내는 누른 자리와 상관없이 화면 아래 토스트로 보여 준다.
  function setStatus(message, type, action) {
    if (toastTimer) {
      window.clearTimeout(toastTimer);
      toastTimer = 0;
    }

    elements.statusText.textContent = message || "";
    elements.statusText.classList.toggle("is-error", type === "error");
    elements.statusText.classList.toggle("is-success", type === "success");
    toastAction = action && action.onAction ? action.onAction : null;
    elements.toastActionBtn.textContent = action ? action.label : "";
    elements.toastActionBtn.classList.toggle("hidden", !toastAction);
    elements.toast.classList.toggle("hidden", !message);

    if (!message) {
      return;
    }

    const duration =
      type === "progress"
        ? 60000
        : type === "error" || toastAction
          ? 8000
          : 4000;
    toastTimer = window.setTimeout(() => setStatus(""), duration);
  }

  function openSheet(name) {
    if (previewExpanded) {
      setPreviewExpanded(false);
    }
    if (name === "settings") {
      elements.captureSettingsSection.open = true;
    }

    if (desktopQuery.matches) {
      const panel =
        name === "settings" ? elements.settingsPanel : elements.editorPanel;
      const { top } = panel.getBoundingClientRect();
      if (top < 0 || top > window.innerHeight - 120) {
        panel.scrollIntoView({ block: "start" });
      }
      return;
    }

    document.body.dataset.sheet = name;
  }

  function closeSheet() {
    delete document.body.dataset.sheet;
    renderer.setEditingTarget(null);
  }

  function scrollEditedCardIntoView() {
    window.requestAnimationFrame(() => {
      const card = elements.captureArea.querySelector(".tweet-card.is-editing");
      if (card) {
        scrollWithin(
          elements.previewPanel,
          card,
          document.body.dataset.sheet ? elements.editorPanel.clientHeight : 0,
        );
      }
    });
  }

  function scrollWithin(panel, element, bottomInset = 0) {
    const { top, bottom } = element.getBoundingClientRect();
    const panelTop = panel.getBoundingClientRect().top;
    const heading = panel.querySelector(".panel-heading, .sheet-header");
    const topInset =
      heading && getComputedStyle(heading).position === "sticky"
        ? heading.getBoundingClientRect().height
        : 0;
    const visibleTop = panelTop + topInset;
    const visibleBottom = panelTop + panel.clientHeight - bottomInset;
    if (top < visibleTop) {
      panel.scrollTop += top - visibleTop;
    } else if (bottom > visibleBottom) {
      panel.scrollTop += Math.min(top - visibleTop, bottom - visibleBottom);
    }
  }

  // target: "main" 또는 이전 글의 stateIndex.
  function editCard(target) {
    setEditorTab(target === "main" ? "post" : "reply");
    renderer.setEditingTarget(target);
    openSheet("editor");
    if (!desktopQuery.matches) {
      scrollEditedCardIntoView();
    }
    window.requestAnimationFrame(() => {
      const openEditor =
        target === "main" ? null : renderer.getOpenReplyEditor();
      if (openEditor) {
        scrollWithin(elements.editorPanel, openEditor.firstElementChild);
      } else {
        elements.editorPanel.scrollTop = 0;
      }
    });
  }

  function syncFromEditors(event) {
    if (event?.currentTarget === elements.tweetDate) {
      state.hasManualPost = true;
    }
    const captureSettings = normalizeCaptureSettings({
      stylePreset: elements.stylePreset.value,
      captureFontSize: elements.captureFontSize.value,
      captureFontFamily: elements.captureFontFamily.value,
      captureGameFontScope: elements.captureGameFontScope.value,
      captureOutlineWidth: elements.captureOutlineWidth.value,
      captureOutlineColor: elements.captureOutlineColor.value,
      captureTextShadow: elements.captureTextShadow.checked,
      exportFormat: elements.exportFormat.value,
      exportScale: elements.exportScale.value,
    });

    state.authorName = elements.authorName.value;
    state.authorHandle = elements.authorHandle.value;
    state.tweetDate = elements.tweetDate.value;
    state.tweetText = elements.tweetText.value;
    state.translationText = elements.translationText.value;
    state.replyCount = elements.replyCount.value;
    state.retweetCount = elements.retweetCount.value;
    state.likeCount = elements.likeCount.value;
    state.bookmarkCount = elements.bookmarkCount.value;
    state.mediaLayout = normalizeMediaLayout(elements.mediaLayout.value);
    state.threadLayout =
      elements.threadLayout.value === "merged" ? "merged" : "separate";
    state.showReply = Boolean(elements.showReplyToggle.checked);
    state.showReplyMedia = Boolean(elements.showReplyMediaToggle.checked);
    state.showQuote = Boolean(elements.showQuoteToggle.checked);
    state.showQuoteMedia = Boolean(elements.showQuoteMediaToggle.checked);
    state.quoteTextMode =
      elements.quoteTextMode.value === "preview" ? "preview" : "full";
    state.quoteMediaLayout = normalizeMediaLayout(
      elements.quoteMediaLayout.value,
    );
    state.quoteAuthorName = elements.quoteAuthorName.value;
    state.quoteAuthorHandle = elements.quoteAuthorHandle.value;
    state.quoteText = elements.quoteText.value;
    Object.assign(state, captureSettings);
    renderPreview();
    refreshThreadControls();
    scheduleDraftSave();
  }

  function readStoredDraft() {
    try {
      const raw = window.localStorage.getItem(DRAFT_KEY);
      if (!raw) {
        return null;
      }

      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : null;
    } catch (error) {
      return null;
    }
  }

  function writeDraft() {
    draftSaveTimer = 0;
    const snapshot = { ...state, sourceUrlInput: elements.tweetUrl.value };

    try {
      window.localStorage.setItem(DRAFT_KEY, JSON.stringify(snapshot));
      return;
    } catch (error) {
      // Image data URLs are the only realistic way to blow the storage quota.
    }

    try {
      window.localStorage.setItem(
        DRAFT_KEY,
        JSON.stringify({
          ...snapshot,
          profileImageSrc: "",
          imageDataUrls: [],
          quoteDataUrls: [],
          quoteAuthorProfileImageSrc: "",
          replyParents: (Array.isArray(snapshot.replyParents)
            ? snapshot.replyParents
            : []
          ).map((item) => ({
            ...item,
            dataUrls: [],
            authorProfileImageSrc: "",
            ...(item.quote && {
              quote: {
                ...item.quote,
                quoteDataUrls: [],
                quoteAuthorProfileImageSrc: "",
              },
            }),
          })),
          imagesOmitted: true,
        }),
      );
    } catch (error) {
      // Draft persistence is best-effort.
    }
  }

  function scheduleDraftSave() {
    if (!draftRestored) {
      return;
    }

    if (draftSaveTimer) {
      window.clearTimeout(draftSaveTimer);
    }
    draftSaveTimer = window.setTimeout(writeDraft, DRAFT_SAVE_DELAY_MS);
  }

  function clearDraft() {
    if (draftSaveTimer) {
      window.clearTimeout(draftSaveTimer);
      draftSaveTimer = 0;
    }

    try {
      window.localStorage.removeItem(DRAFT_KEY);
    } catch (error) {
      // Storage cleanup is best-effort.
    }
  }

  function restoreDraft() {
    const draft = readStoredDraft();
    draftRestored = true;
    if (!draft) {
      return;
    }

    const { sourceUrlInput, imagesOmitted, ...draftState } = draft;
    Object.assign(state, createInitialState(), draftState);
    if (typeof sourceUrlInput === "string") {
      elements.tweetUrl.value = sourceUrlInput;
    }

    applyStateToInputs();
    renderPreview();
    setStatus(
      imagesOmitted
        ? "이전 작업을 복구했습니다. 용량 때문에 이미지는 복구하지 못했습니다."
        : "이전 작업을 복구했습니다.",
    );
  }

  function hasWorkingPost() {
    return Boolean(
      state.sourceUrl ||
      state.inputUrl ||
      state.hasManualPost ||
      state.tweetText !== EMPTY_POST_TEXT ||
      state.translationText ||
      state.authorName !== "X User" ||
      state.authorHandle !== "@x" ||
      state.profileImageSrc ||
      state.communityMediaHtml ||
      state.imageDataUrls.length ||
      state.quoteText ||
      state.quoteAuthorName ||
      state.quoteAuthorHandle ||
      state.quoteDataUrls.length ||
      [
        state.replyCount,
        state.retweetCount,
        state.likeCount,
        state.bookmarkCount,
      ].some((count) => count !== "0"),
    );
  }

  function getPendingPosts() {
    return getOrderedPosts(state)
      .filter(({ item }) => item.pendingUrl)
      .map(({ item }) => ({
        url: item.pendingUrl,
        includeReplyParents: item.includeReplyParents,
      }));
  }

  function getPostId(url) {
    return String(url || "").match(/\/status\/(\d+)/i)?.[1];
  }

  function applyLoadedPosts(results) {
    const workingPost = hasWorkingPost();
    const previousPosts = getOrderedPosts(state);
    const byUrl = new Map(results.map((result) => [result.url, result]));
    const mainResult = workingPost
      ? null
      : results.findLast((result) => result.patch);
    const buildEntries = (result) => {
      if (result !== mainResult) {
        return [{ item: toLinkedPost(result.patch, result.url) }];
      }
      const { replyParents, ...patch } = result.patch;
      Object.assign(state, patch, {
        inputUrl: result.url,
        mediaLayout: DEFAULT_MEDIA_LAYOUT,
        quoteMediaLayout: DEFAULT_MEDIA_LAYOUT,
      });
      return [
        ...replyParents
          .slice()
          .reverse()
          .map((item) => ({ item })),
        { item: state, target: "main" },
      ];
    };

    const posts = previousPosts.flatMap((entry) => {
      if (entry.target === "main" && mainResult) {
        return [];
      }
      const result = byUrl.get(entry.item.pendingUrl);
      return result?.patch ? buildEntries(result) : [entry];
    });

    const hasLinkedPosts = posts.some(({ item }) => item.linkedPost);
    if (
      !state.multiPost &&
      (hasLinkedPosts || (mainResult && !mainResult.includeReplyParents))
    ) {
      state.threadLayout = "merged";
      state.multiPost = true;
    }
    if (
      hasLinkedPosts &&
      !state.showReply &&
      results.some(({ patch }) => patch)
    ) {
      previousPosts.forEach(({ item, target }) => {
        if (target !== "main" && !item.pendingUrl) {
          item.visible = false;
        }
      });
      state.showReply = true;
    }
    setPostOrder(state, posts);
  }

  async function fetchPostLinks(retrying = false) {
    if (activeFetchController) {
      return;
    }
    const urls = getTweetUrls(elements.tweetUrl.value);
    const pending = getPendingPosts();
    let requests = pending;
    if (!retrying) {
      if (!urls.length) {
        setStatus("X 게시글 링크를 입력해 주세요.", "error");
        return;
      }
      const existing = new Set(
        getOrderedPosts(state).flatMap(({ item }) =>
          [item.inputUrl, item.sourceUrl, item.pendingUrl].map(getPostId),
        ),
      );
      const includeReplyParents =
        !hasWorkingPost() && !pending.length && urls.length === 1;
      requests = urls
        .filter((url) => !existing.has(getPostId(url)))
        .map((url) => ({ url, includeReplyParents }));
      if (!requests.length) {
        setStatus("이미 불러왔거나 재시도 목록에 있는 링크입니다.");
        return;
      }
    }
    if (!requests.length) {
      return;
    }

    const controller = new AbortController();
    activeFetchController = controller;
    elements.fetchBtn.disabled = true;
    elements.retryPostsBtn.disabled = true;
    if (!retrying) {
      elements.tweetUrl.value = "";
      elements.tweetUrl.blur();
      setPostOrder(
        state,
        getOrderedPosts(state).concat(
          requests.map(({ url, includeReplyParents }) => ({
            item: { pendingUrl: url, includeReplyParents },
          })),
        ),
      );
      applyStateToInputs();
      scheduleDraftSave();
    }
    const autoCapture = elements.autoCaptureToggle.checked;
    try {
      const results = await loadTweetBatch(requests, {
        signal: controller.signal,
        onProgress: (count) =>
          setStatus(`이전 글 ${count}개째 불러오는 중…`, "progress"),
        onBatchProgress: (position, total) =>
          setStatus(`X 링크 ${position}/${total} 불러오는 중…`, "progress"),
      });
      const selected = renderer.getEditingTarget();
      const editedPost = state.replyParents[selected];
      applyLoadedPosts(results);
      const selectedIndex = state.replyParents.indexOf(editedPost);
      renderer.setEditingTarget(
        selected === "main"
          ? "main"
          : selectedIndex >= 0
            ? selectedIndex
            : null,
      );
      applyStateToInputs();
      setEditorTab(activeEditorTab);
      renderPreview();
      scheduleDraftSave();

      const loadedCount = results.filter(({ patch }) => patch).length;
      const remaining = getPendingPosts().length;
      setStatus(
        remaining
          ? `${loadedCount}개 불러왔습니다. 실패한 링크 ${remaining}개를 다시 시도할 수 있습니다.`
          : results[0].fallbackStatusMessage && results.length === 1
            ? results[0].fallbackStatusMessage
            : `X 게시글 ${loadedCount}개를 불러왔습니다.`,
        remaining ? "error" : "success",
      );
      if (autoCapture && loadedCount && !remaining) {
        await runCapture([elements.captureArea]);
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        setStatus(
          error instanceof Error ? error.message : "불러오지 못했습니다.",
          "error",
        );
      }
    } finally {
      activeFetchController = null;
      elements.fetchBtn.disabled = false;
      elements.retryPostsBtn.disabled = false;
      if (queuedPaste) {
        queuedPaste = false;
        if (getTweetUrls(elements.tweetUrl.value).length) {
          fetchPostLinks();
        }
      }
    }
  }

  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () =>
        resolve(typeof reader.result === "string" ? reader.result : "");
      reader.onerror = () => reject(new Error("이미지를 읽지 못했습니다."));
      reader.readAsDataURL(file);
    });
  }

  async function addImagesFromInput(event, target) {
    const input = event.target;
    const files = Array.from(input.files || []).slice(0, MAX_MEDIA_ITEMS);
    if (!files.length) {
      return;
    }

    try {
      const loaded = await Promise.all(files.map(readFileAsDataUrl));
      const previousCount = normalizeMediaItems(state[target.stateKey]).length;
      const nextImages = normalizeMediaItems([
        ...normalizeMediaItems(state[target.stateKey]),
        ...loaded.filter(Boolean),
      ]);
      state[target.stateKey] = nextImages;
      if (target.section && target.section.tagName === "DETAILS") {
        target.section.open = true;
      }
      input.value = "";
      applyStateToInputs();
      renderPreview();
      scheduleDraftSave();
      const addedCount = Math.max(nextImages.length - previousCount, 0);
      setStatus(
        addedCount
          ? `${target.label} ${addedCount}장 추가 완료. 현재 ${nextImages.length}장입니다.`
          : `${target.label}는 최대 ${MAX_MEDIA_ITEMS}장까지 추가할 수 있습니다.`,
        addedCount ? "success" : "error",
      );
    } catch (error) {
      setStatus("이미지를 반영하지 못했습니다.", "error");
    }
  }

  function removeAllImages(target) {
    state[target.stateKey] = [];
    if (target.input) {
      target.input.value = "";
    }
    applyStateToInputs();
    renderPreview();
    scheduleDraftSave();
    setStatus(`${target.label}를 모두 제거했습니다.`);
  }

  async function runCapture(targets, delivery = "zip") {
    if (isCapturing) {
      return;
    }

    isCapturing = true;
    try {
      await captureElementsAsImages({
        targets,
        delivery,
        imageDownloads: elements.imageDownloads,
        captureButton: elements.captureBtn,
        downloadFallbackLink: elements.downloadFallbackLink,
        exportFormat: state.exportFormat,
        exportScale: state.exportScale,
        filenameOptions: {
          authorHandle: state.authorHandle,
          authorName: state.authorName,
          tweetDate: state.tweetDate,
          sourceUrl: state.sourceUrl,
        },
        setStatus,
        html2canvasImpl: window.html2canvas,
      });
    } finally {
      isCapturing = false;
    }
  }

  async function copyStringToClipboard(value) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch (error) {
      // 클립보드 API 가 막힌 브라우저에서는 임시 입력칸을 선택해 복사한다.
      const helper = document.createElement("textarea");
      helper.value = value;
      helper.setAttribute("readonly", "");
      helper.style.position = "fixed";
      helper.style.opacity = "0";
      (elements.htmlPreview.open
        ? elements.htmlPreview
        : document.body
      ).appendChild(helper);
      helper.select();
      const copied = document.execCommand("copy");
      helper.remove();
      return copied;
    }
  }

  async function copyThreadText() {
    const text = renderer.getThreadText();
    if (!text) {
      setStatus("복사할 본문이 없습니다.", "error");
      return;
    }

    const copied = await copyStringToClipboard(text);
    if (!copied) {
      setStatus(
        "복사하지 못했습니다. 브라우저의 복사 권한을 확인하세요.",
        "error",
      );
      return;
    }

    setStatus(`본문을 복사했습니다. (${Array.from(text).length}자)`, "success");
  }

  async function copyThreadHtml(target) {
    await copyHtmlResult(buildTweetHtmlExport(state, target));
  }

  async function copyHtmlResult({
    html,
    omittedLocalImages,
    communityMediaCount,
  }) {
    const copied = await copyStringToClipboard(html);
    if (!copied) {
      setStatus(
        "HTML을 복사하지 못했습니다. 브라우저의 복사 권한을 확인하세요.",
        "error",
      );
      return false;
    }

    const notes = [];
    if (communityMediaCount) {
      notes.push(`커뮤니티 미디어 ${communityMediaCount}개 포함`);
    }
    if (omittedLocalImages) {
      notes.push(
        `직접 올린 이미지 ${omittedLocalImages}장은 글쓰기에서 따로 첨부하세요`,
      );
    }
    const suffix = notes.length ? ` · ${notes.join(" · ")}` : "";
    setStatus(
      `HTML 태그를 복사했습니다. (${Array.from(html).length}자${suffix})`,
      "success",
    );
    return true;
  }

  function openHtmlPreview(target) {
    htmlPreviewResult = buildTweetHtmlExport(state, target);
    const { html, omittedLocalImages } = htmlPreviewResult;
    elements.htmlPreviewNote.textContent = `직접 올린 이미지 ${omittedLocalImages}장은 루리웹 글쓰기에서 따로 첨부하세요.`;
    elements.htmlPreviewNote.classList.toggle("hidden", !omittedLocalImages);
    elements.copyPreviewHtmlBtn.textContent = "HTML 복사";
    elements.htmlPreviewFrame.srcdoc = `<!doctype html>
      <html lang="ko">
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: http:; media-src https: http:; style-src 'unsafe-inline'">
      <style>body { margin: 8px; color: #0f1419; background: white; }</style>
      <body>${html}</body></html>`;
    elements.htmlPreview.showModal();
  }

  function moveOrderedPost(target, direction) {
    const selected = renderer.getEditingTarget();
    const editedPost = state.replyParents[selected];
    const nextTarget = movePost(state, target, direction);
    if (nextTarget === null) {
      return;
    }
    const nextIndex = state.replyParents.indexOf(editedPost);
    renderer.setEditingTarget(
      selected === "main" ? "main" : nextIndex >= 0 ? nextIndex : null,
    );
    applyStateToInputs();
    renderPreview();
    scheduleDraftSave();
    const row = elements.replyEditorList.querySelector(
      `[data-reply-index="${nextTarget}"]`,
    );
    const button =
      row?.querySelector(`[data-move-post="${direction}"]:enabled`) ||
      row?.querySelector("[data-move-post]:enabled");
    button?.focus({ preventScroll: true });
    if (row) {
      scrollWithin(elements.editorPanel, row.firstElementChild);
    }
  }

  function getVideoDownloads() {
    return getOrderedPosts(state).flatMap(({ item: post }) =>
      (post.videoUrls || []).filter(Boolean).map((url) => ({ post, url })),
    );
  }

  async function downloadTweetVideos() {
    const downloads = getVideoDownloads();
    if (!downloads.length) {
      setStatus("저장할 트윗 영상이 없습니다.", "error");
      return;
    }

    elements.downloadVideoBtn.disabled = true;
    setStatus(
      downloads.length > 1
        ? `영상 ${downloads.length}개를 내려받는 중...`
        : "영상을 내려받는 중...",
      "progress",
    );

    let savedCount = 0;
    try {
      const timestamp = new Date();
      for (const [index, { url: videoUrl, post }] of downloads.entries()) {
        const filename = createCaptureFilename(
          {
            authorHandle: post.authorHandle,
            authorName: post.authorName,
            tweetDate: post.tweetDate,
            sourceUrl: post.sourceUrl,
            pageIndex: index + 1,
            pageCount: downloads.length,
          },
          "mp4",
          timestamp,
        );

        try {
          const response = await fetch(videoUrl, {
            referrerPolicy: "no-referrer",
          });
          if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
          }
          const blob = await response.blob();
          const objectUrl = URL.createObjectURL(blob);
          const link = document.createElement("a");
          link.href = objectUrl;
          link.download = filename;
          document.body.appendChild(link);
          link.click();
          link.remove();
          window.setTimeout(() => URL.revokeObjectURL(objectUrl), 10000);
          savedCount += 1;
        } catch (error) {
          // CORS나 브라우저 제한으로 직접 저장이 실패하면 referrer 없이 새 탭으로 연다.
          const fallbackLink = document.createElement("a");
          fallbackLink.href = videoUrl;
          fallbackLink.target = "_blank";
          fallbackLink.rel = "noopener noreferrer";
          document.body.appendChild(fallbackLink);
          fallbackLink.click();
          fallbackLink.remove();
        }
      }

      setStatus(
        savedCount
          ? `영상 ${savedCount}개를 저장했습니다. 루리웹에 올린 뒤 해당 글의 편집창에 HTML을 붙여넣으세요.`
          : "새 탭에서 영상을 열었습니다. 우클릭으로 저장해 주세요.",
        "success",
      );
    } finally {
      elements.downloadVideoBtn.disabled = false;
    }
  }

  function closeSaveChoice() {
    elements.saveChoice.classList.add("hidden");
  }

  function getSplitPages() {
    return planTargetPages(elements.captureArea).map((page) => ({
      element: elements.captureArea,
      ...page,
    }));
  }

  // 글이 여러 개이거나 너무 길면 어떻게 나눠 받을지 먼저 묻는다.
  async function onCapture() {
    if (isCapturing) {
      return;
    }
    // 미리보기 이미지는 늦게 불러오므로, 다 불러온 뒤에 길이를 재야 한다.
    // 그렇지 않으면 아직 높이가 0인 이미지 때문에 짧다고 잘못 판단한다.
    elements.captureBtn.disabled = true;
    try {
      await waitForCaptureImages(elements.captureArea);
    } finally {
      elements.captureBtn.disabled = false;
    }

    const cards = renderer.getCaptureCards();
    const canSaveEach = state.threadLayout !== "merged" && cards.length > 1;
    const splitPages = getSplitPages();
    const canSplit = splitPages.length > 1;

    if (!canSaveEach && !canSplit) {
      return runCapture([elements.captureArea]);
    }

    elements.saveEachBtn.textContent = `글마다 따로 저장 (${cards.length}장)`;
    elements.saveEachBtn.classList.toggle("hidden", !canSaveEach);
    elements.saveSplitBtn.textContent = `길이에 맞춰 나눠 저장 (${splitPages.length}장)`;
    elements.saveSplitBtn.classList.toggle("hidden", !canSplit);
    elements.saveChoiceHint.classList.toggle("hidden", !canSplit);
    elements.saveChoice.classList.remove("hidden");
    elements.saveOneBtn.focus();
  }

  function saveSingleCard(target) {
    const card =
      target === "main"
        ? renderer.getMainCard()
        : elements.captureArea.querySelector(
            `.tweet-card[data-reply-index="${target}"]`,
          );
    if (!card) {
      setStatus("미리보기에 표시된 글만 저장할 수 있습니다.", "error");
      return Promise.resolve();
    }

    return runCapture([card]);
  }

  function resetEditors() {
    activeFetchController?.abort();
    queuedPaste = false;
    const snapshot = JSON.stringify({
      ...state,
      sourceUrlInput: elements.tweetUrl.value,
    });

    Object.assign(state, createInitialState());
    elements.tweetUrl.value = "";
    elements.imageInput.value = "";
    clearDraft();
    closeSheet();
    setEditorTab("post");
    applyStateToInputs();
    renderPreview();
    setStatus("입력값을 초기화했습니다.", undefined, {
      label: "되돌리기",
      onAction: () => {
        const { sourceUrlInput, ...previous } = JSON.parse(snapshot);
        Object.assign(state, createInitialState(), previous);
        elements.tweetUrl.value = sourceUrlInput || "";
        applyStateToInputs();
        renderPreview();
        scheduleDraftSave();
        setStatus("초기화 전 상태로 되돌렸습니다.", "success");
      },
    });
  }

  function onClearTweetUrl() {
    queuedPaste = false;
    elements.tweetUrl.value = "";
    elements.tweetUrl.focus();
    scheduleDraftSave();
  }

  function setPreviewExpanded(nextExpanded) {
    previewExpanded = nextExpanded;
    document.body.classList.toggle("is-preview-expanded", previewExpanded);
    elements.previewFocusBtn.textContent = previewExpanded
      ? "편집으로 돌아가기"
      : "미리보기 확대";
    elements.previewFocusBtn.setAttribute(
      "aria-pressed",
      String(previewExpanded),
    );

    if (previewExpanded) {
      elements.previewFocusBtn.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    }
  }

  function clearLegacyDraft() {
    try {
      window.localStorage.removeItem(LEGACY_DRAFT_KEY);
    } catch (error) {
      // Storage cleanup is best-effort.
    }
  }

  function wireEvents() {
    elements.fetchBtn.addEventListener("click", () => fetchPostLinks());
    elements.retryPostsBtn.addEventListener("click", () =>
      fetchPostLinks(true),
    );
    elements.clearUrlBtn.addEventListener("click", onClearTweetUrl);
    elements.tweetUrl.addEventListener("input", scheduleDraftSave);
    elements.tweetUrl.addEventListener("paste", () => {
      window.setTimeout(() => {
        if (getTweetUrls(elements.tweetUrl.value).length) {
          if (activeFetchController) {
            queuedPaste = true;
          } else {
            fetchPostLinks();
          }
        }
      }, 0);
    });

    elements.authorName.addEventListener("input", syncFromEditors);
    elements.authorHandle.addEventListener("input", syncFromEditors);
    elements.tweetDate.addEventListener("input", syncFromEditors);
    elements.tweetText.addEventListener("input", syncFromEditors);
    elements.translationText.addEventListener("input", syncFromEditors);
    elements.replyCount.addEventListener("input", syncFromEditors);
    elements.retweetCount.addEventListener("input", syncFromEditors);
    elements.likeCount.addEventListener("input", syncFromEditors);
    elements.bookmarkCount.addEventListener("input", syncFromEditors);
    elements.mediaLayout.addEventListener("change", syncFromEditors);
    elements.threadLayout.addEventListener("change", syncFromEditors);
    elements.showReplyToggle.addEventListener("change", syncFromEditors);
    elements.showReplyMediaToggle.addEventListener("change", syncFromEditors);
    elements.showQuoteToggle.addEventListener("change", syncFromEditors);
    elements.showQuoteMediaToggle.addEventListener("change", syncFromEditors);
    elements.quoteTextMode.addEventListener("change", syncFromEditors);
    elements.quoteMediaLayout.addEventListener("change", syncFromEditors);
    elements.quoteAuthorName.addEventListener("input", syncFromEditors);
    elements.quoteAuthorHandle.addEventListener("input", syncFromEditors);
    elements.quoteText.addEventListener("input", syncFromEditors);
    elements.stylePreset.addEventListener("change", syncFromEditors);
    elements.captureFontSize.addEventListener("change", syncFromEditors);
    elements.captureFontFamily.addEventListener("change", syncFromEditors);
    elements.captureGameFontScope.addEventListener("change", syncFromEditors);
    elements.captureOutlineWidth.addEventListener("change", syncFromEditors);
    elements.captureOutlineColor.addEventListener("input", syncFromEditors);
    elements.captureTextShadow.addEventListener("change", syncFromEditors);
    elements.exportFormat.addEventListener("change", syncFromEditors);
    elements.exportScale.addEventListener("change", syncFromEditors);
    elements.previewAvatarImage.addEventListener("error", () => {
      state.profileImageSrc = "";
      renderPreview();
    });
    elements.previewQuoteAvatar.addEventListener("error", () => {
      state.quoteAuthorProfileImageSrc = "";
      renderPreview();
    });
    const mainImageTarget = {
      stateKey: "imageDataUrls",
      label: "첨부 이미지",
      input: elements.imageInput,
      section: elements.mediaEditorSection,
    };
    const quoteImageTarget = {
      stateKey: "quoteDataUrls",
      label: "리트윗 원문 이미지",
      input: elements.quoteImageInput,
      section: elements.quoteEditorSection,
    };

    elements.imageInput.addEventListener("change", (event) => {
      addImagesFromInput(event, mainImageTarget);
    });
    elements.removeImageBtn.addEventListener("click", () => {
      removeAllImages(mainImageTarget);
    });
    elements.quoteImageInput.addEventListener("change", (event) => {
      addImagesFromInput(event, quoteImageTarget);
    });
    elements.removeQuoteImageBtn.addEventListener("click", () => {
      removeAllImages(quoteImageTarget);
    });
    elements.captureBtn.addEventListener("click", onCapture);
    elements.saveOneBtn.addEventListener("click", () => {
      closeSaveChoice();
      runCapture([elements.captureArea]);
    });
    elements.saveEachBtn.addEventListener("click", () => {
      closeSaveChoice();
      runCapture(renderer.getCaptureCards(), elements.batchDelivery.value);
    });
    elements.saveSplitBtn.addEventListener("click", () => {
      closeSaveChoice();
      runCapture(getSplitPages(), elements.batchDelivery.value);
    });
    elements.saveCancelBtn.addEventListener("click", closeSaveChoice);
    elements.saveChoice.addEventListener("click", (event) => {
      if (event.target === elements.saveChoice) {
        closeSaveChoice();
      }
    });
    elements.saveMainOnlyBtn.addEventListener("click", () => {
      saveSingleCard("main");
    });
    elements.toastActionBtn.addEventListener("click", () => {
      if (toastAction) {
        toastAction();
      }
    });
    elements.resetBtn.addEventListener("click", resetEditors);

    // 미리보기의 글을 누르면 그 글의 편집 창이 열린다.
    elements.captureArea.addEventListener("click", (event) => {
      if (event.target.closest("a")) {
        return;
      }
      const card = event.target.closest(".tweet-card");
      if (!card || !elements.captureArea.contains(card)) {
        return;
      }
      const replyIndex = card.dataset.replyIndex;
      editCard(replyIndex === undefined ? "main" : Number(replyIndex));
    });
    elements.copyTextBtn.addEventListener("click", copyThreadText);
    elements.copyHtmlBtn.addEventListener("click", () => copyThreadHtml());
    elements.previewHtmlBtn.addEventListener("click", () => openHtmlPreview());
    elements.copyPreviewHtmlBtn.addEventListener("click", async () => {
      const result = htmlPreviewResult;
      if (result) {
        const copied = await copyHtmlResult(result);
        if (htmlPreviewResult === result) {
          elements.copyPreviewHtmlBtn.textContent = copied
            ? "복사 완료"
            : "복사 다시 시도";
        }
      }
    });
    elements.htmlPreview.addEventListener("close", () => {
      htmlPreviewResult = null;
      elements.htmlPreviewFrame.removeAttribute("srcdoc");
    });
    if (elements.downloadVideoBtn) {
      elements.downloadVideoBtn.addEventListener("click", downloadTweetVideos);
    }
    elements.openThreadBtn.addEventListener("click", () => {
      setEditorTab("reply");
      renderer.setEditingTarget(null);
      openSheet("editor");
      elements.editorPanel.scrollTop = 0;
    });
    elements.openStyleBtn.addEventListener("click", () => {
      renderer.setEditingTarget(null);
      openSheet("settings");
    });
    elements.closeEditorSheetBtn.addEventListener("click", closeSheet);
    elements.closeSettingsSheetBtn.addEventListener("click", closeSheet);
    desktopQuery.addEventListener("change", () => {
      delete document.body.dataset.sheet;
    });

    elements.editorPostTab.addEventListener("click", () => {
      setEditorTab("post");
      renderer.setEditingTarget("main");
    });
    elements.editorMediaTab.addEventListener("click", () => {
      setEditorTab("media");
      renderer.setEditingTarget("main");
    });
    elements.editorReplyTab.addEventListener("click", () => {
      setEditorTab("reply");
      renderer.setEditingTarget(null);
    });
    elements.previewFocusBtn.addEventListener("click", () => {
      setPreviewExpanded(!previewExpanded);
    });

    document.addEventListener("keydown", (event) => {
      if (elements.htmlPreview.open) {
        return;
      }
      if (event.key === "Escape") {
        if (!elements.saveChoice.classList.contains("hidden")) {
          event.preventDefault();
          closeSaveChoice();
          return;
        }
        if (document.body.dataset.sheet) {
          event.preventDefault();
          closeSheet();
          return;
        }
        if (previewExpanded) {
          event.preventDefault();
          setPreviewExpanded(false);
          return;
        }
      }

      if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
        event.preventDefault();
        onCapture();
      }
    });

    // 화면 키보드가 올라오면 시트를 키보드 바로 위로 올리고 높이를 줄인다.
    // 고정 배치 요소는 키보드를 모르기 때문에 visualViewport 로 직접 맞춘다.
    const viewport = window.visualViewport;
    if (viewport) {
      const syncKeyboardInset = () => {
        const inset = Math.max(
          0,
          document.documentElement.clientHeight -
            viewport.offsetTop -
            viewport.height,
        );
        const keyboardOpen = inset > 120;
        const rootStyle = document.documentElement.style;
        document.body.classList.toggle("has-keyboard", keyboardOpen);
        rootStyle.setProperty("--kb-inset", `${keyboardOpen ? inset : 0}px`);
        rootStyle.setProperty("--vv-height", `${viewport.height}px`);

        const focused = document.activeElement;
        const panel = focused?.closest(".editor-panel, .settings-panel");
        if (keyboardOpen && panel && !desktopQuery.matches) {
          window.requestAnimationFrame(() => {
            scrollWithin(panel, focused);
          });
        }
      };
      viewport.addEventListener("resize", syncKeyboardInset);
      viewport.addEventListener("scroll", syncKeyboardInset);
    }

    enhanceSelectAsChips(elements.threadLayout);
    enhanceSelectAsChips(elements.mediaLayout);
    enhanceSelectAsChips(elements.quoteTextMode);
    enhanceSelectAsChips(elements.quoteMediaLayout);
    enhanceSelectAsChips(elements.stylePreset);
    enhanceSelectAsChips(elements.captureFontSize);
    enhanceSelectAsChips(elements.captureFontFamily, {
      scroll: true,
      fontPreview: true,
    });
    enhanceSelectAsChips(elements.captureGameFontScope);
    enhanceSelectAsChips(elements.captureOutlineWidth, { short: true });
    enhanceSelectAsChips(elements.exportFormat);
    enhanceSelectAsChips(elements.exportScale);

    window.addEventListener("beforeunload", () => {
      if (draftSaveTimer) {
        window.clearTimeout(draftSaveTimer);
        writeDraft();
      }
    });
  }

  clearLegacyDraft();
  wireEvents();
  applyStateToInputs();
  setEditorTab(activeEditorTab);
  renderPreview();
  restoreDraft();
})();
