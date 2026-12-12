import {
  captureElementsAsImages,
  waitForCaptureImages,
} from "./src/capture.js?v=reply-choice-20261213";
import { createCaptureFilename } from "./src/capture/filename.js?v=reply-choice-20261213";
import { buildTweetHtmlExport } from "./src/capture/html-export.js?v=reply-choice-20261213";
import { planTargetPages } from "./src/capture/pages.js?v=reply-choice-20261213";
import {
  enhanceSelectAsChips,
  syncChips,
} from "./src/app/chips.js?v=reply-choice-20261213";
import { getElements } from "./src/app/elements.js?v=reply-choice-20261213";
import {
  getTweetUrls,
  loadReplyParentsFromId,
  loadTweetBatch,
} from "./src/app/tweet-loader.js?v=reply-choice-20261213";
import { normalizeCaptureSettings } from "./src/domain/capture-settings.js?v=reply-choice-20261213";
import {
  createInitialState,
  createPost,
  hasPostEdits,
  normalizeVerifiedType,
  restorePostDraft,
} from "./src/domain/tweet-model.js?v=reply-choice-20261213";
import {
  MAX_MEDIA_ITEMS,
  normalizeMediaLayout,
  normalizeMediaItems,
} from "./src/media.js?v=reply-choice-20261213";
import { createRenderer } from "./src/render.js?v=reply-choice-20261213";
import {
  sanitizeFetchedTweetText,
  stripLeadingReplyMentions,
} from "./src/utils.js?v=reply-choice-20261213";

(function () {
  const LEGACY_DRAFT_KEY = "x-capture:draft:v1";
  const DRAFT_KEY = "x-capture:draft:v2";
  const DRAFT_SAVE_DELAY_MS = 400;
  const elements = getElements();

  const state = createInitialState();
  const renderer = createRenderer(elements, state, {
    onStateChange: scheduleDraftSave,
    onCopyPostHtml: copyThreadHtml,
    onPreviewPostHtml: openHtmlPreview,
    onMovePost: moveOrderedPost,
    onEditPost: editCard,
    onOpenMediaTab: () => {
      setEditorTab("media");
      openSheet("editor");
      elements.editorPanel.scrollTop = 0;
    },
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
    const postCount = state.posts.length - retryCount;
    elements.openThreadBtn.classList.toggle("hidden", state.posts.length < 2);
    const countLabel = `${postCount}개 글`;
    if (elements.postCountBadge.textContent !== countLabel) {
      elements.postCountBadge.textContent = countLabel;
    }
    elements.openThreadBtn.textContent = `목록 ${postCount}`;
    elements.fetchBtn.textContent = hasWorkingPost() ? "링크 추가" : "불러오기";
    elements.retryPostsBtn.classList.toggle("hidden", !retryCount);
    elements.retryPostsBtn.textContent = `실패한 링크 다시 시도 (${retryCount})`;
    const videoCount = getVideoDownloads().length;
    elements.downloadVideoBtn.classList.toggle("hidden", videoCount === 0);
    elements.downloadVideoBtn.querySelector("span").textContent =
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
  let pendingReplyChoiceResolver = null;

  const tabs = {
    post: [elements.editorPostTab, elements.postEditorSection, "글 편집"],
    media: [
      elements.editorMediaTab,
      elements.mediaEditorSection,
      "이미지 편집",
    ],
    list: [elements.editorListTab, elements.postListSection, "글 목록"],
    style: [
      elements.editorStyleTab,
      elements.styleEditorSection,
      "스타일 · 저장 설정",
    ],
  };

  function setEditorTab(nextTab) {
    const previousTab = activeEditorTab;
    const requestedTab = tabs[nextTab];
    activeEditorTab =
      requestedTab && !requestedTab[0].disabled ? nextTab : "post";

    elements.editorSheetTitle.textContent = tabs[activeEditorTab][2];
    if (previousTab !== activeEditorTab) elements.editorStack.scrollTop = 0;
    if (activeEditorTab === "list") renderer.renderPostList();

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

  let sheetOpener = null;

  function setWorkspaceInert(inert) {
    elements.studioHeader.inert = inert;
    elements.previewPanel.inert = inert;
    elements.actionDock.inert = inert;
  }

  function openSheet(name) {
    if (previewExpanded) setPreviewExpanded(false);
    if (desktopQuery.matches || document.body.dataset.sheet) return;
    sheetOpener = document.activeElement;
    document.body.dataset.sheet = name;
    elements.editorPanel.setAttribute("role", "dialog");
    elements.editorPanel.setAttribute("aria-modal", "true");
    setWorkspaceInert(true);
    tabs[activeEditorTab][0].focus({ preventScroll: true });
  }

  function closeSheet() {
    if (!document.body.dataset.sheet) return;
    delete document.body.dataset.sheet;
    elements.editorPanel.removeAttribute("role");
    elements.editorPanel.removeAttribute("aria-modal");
    setWorkspaceInert(false);
    if (!desktopQuery.matches) {
      const trigger =
        sheetOpener?.isConnected && sheetOpener !== document.body
          ? sheetOpener
          : elements.openEditorBtn;
      trigger.focus({ preventScroll: true });
    }
    sheetOpener = null;
  }

  function scrollEditedCardIntoView() {
    window.requestAnimationFrame(() => {
      const card = elements.captureArea.querySelector(".tweet-card.is-editing");
      if (card) {
        const stage = elements.previewStage;
        const inset = document.body.dataset.sheet
          ? Math.max(
              0,
              stage.getBoundingClientRect().bottom -
                elements.editorPanel.offsetTop,
            )
          : 0;
        scrollWithin(stage, card, inset);
      }
    });
  }

  function scrollWithin(panel, element, bottomInset = 0) {
    const { top, bottom } = element.getBoundingClientRect();
    const visibleTop = panel.getBoundingClientRect().top + 6;
    const visibleBottom =
      panel.getBoundingClientRect().bottom - bottomInset - 6;
    if (top < visibleTop) {
      panel.scrollTop += top - visibleTop;
    } else if (bottom > visibleBottom) {
      panel.scrollTop += Math.min(top - visibleTop, bottom - visibleBottom);
    }
  }

  function editCard(post) {
    if (!post || post.pendingUrl) {
      return;
    }
    renderer.setEditingTarget(post);
    elements.imageInput.value = "";
    elements.quoteImageInput.value = "";
    applyStateToInputs();
    setEditorTab("post");
    renderPreview();
    openSheet("editor");
    elements.editorStack.scrollTop = 0;
    scrollEditedCardIntoView();
    scheduleDraftSave();
  }

  function switchPost(direction) {
    const posts = state.posts.filter((post) => !post.pendingUrl);
    editCard(posts[posts.indexOf(renderer.getEditingTarget()) + direction]);
  }

  function syncFromEditors(event) {
    const post = renderer.getEditingTarget();
    const input = event.currentTarget;
    if (input === elements.tweetDate) {
      post.dateEdited = true;
    }
    if (input === elements.mediaLayout || input === elements.quoteMediaLayout) {
      post[input.id] = normalizeMediaLayout(input.value);
    } else if (
      input === elements.authorVerifiedType ||
      input === elements.quoteAuthorVerifiedType
    ) {
      post[input.id] = normalizeVerifiedType(input.value);
    } else if (input === elements.showImagesToggle) {
      post.showImages = input.checked;
    } else if (input === elements.showQuoteToggle) {
      post.showQuote = input.checked;
    } else if (input === elements.showQuoteMediaToggle) {
      post.showQuoteMedia = input.checked;
    } else if (Object.hasOwn(post, input.id)) {
      post[input.id] = input.value;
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

    state.threadLayout =
      elements.threadLayout.value === "merged" ? "merged" : "separate";
    state.showAllQuotes = elements.showAllQuotesToggle.checked;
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
    const snapshot = {
      ...state,
      sourceUrlInput: elements.tweetUrl.value,
      selectedPostIndex: state.posts.indexOf(renderer.getEditingTarget()),
    };

    try {
      window.localStorage.setItem(DRAFT_KEY, JSON.stringify(snapshot));
      return;
    } catch {
      // Image data URLs can exceed the storage quota.
    }

    try {
      window.localStorage.setItem(
        DRAFT_KEY,
        JSON.stringify({
          ...snapshot,
          posts: snapshot.posts.map((post) =>
            post.pendingUrl
              ? post
              : {
                  ...post,
                  profileImageSrc: "",
                  imageDataUrls: [],
                  quoteDataUrls: [],
                  quoteAuthorProfileImageSrc: "",
                },
          ),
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

    const { sourceUrlInput, imagesOmitted, selectedPostIndex, ...draftState } =
      draft;
    Object.assign(state, restorePostDraft(draftState));
    renderer.setEditingTarget(state.posts[selectedPostIndex]);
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
    return state.posts.some((post) => !post.pendingUrl && hasPostEdits(post));
  }

  function getPendingPosts() {
    return state.posts
      .filter((post) => post.pendingUrl)
      .map((post) => ({
        url: post.pendingUrl,
        includeReplyParents: false,
      }));
  }

  function getPostId(url) {
    return String(url || "").match(/\/status\/(\d+)/i)?.[1];
  }

  function getExistingPostIds() {
    return new Set(
      state.posts
        .flatMap((post) =>
          [post.inputUrl, post.sourceUrl, post.pendingUrl].map(getPostId),
        )
        .filter(Boolean),
    );
  }

  function closeReplyChoice(choice = "single") {
    if (elements.replyChoice?.open) {
      elements.replyChoice.close();
    }
    const resolve = pendingReplyChoiceResolver;
    pendingReplyChoiceResolver = null;
    if (resolve) {
      resolve(choice);
    }
  }

  function askReplyLoadMode(targets) {
    if (
      !elements.replyChoice ||
      typeof elements.replyChoice.showModal !== "function"
    ) {
      return Promise.resolve("single");
    }

    if (pendingReplyChoiceResolver) {
      closeReplyChoice("cancel");
    }

    const replyTargets = Array.isArray(targets) ? targets : [];
    const target = replyTargets[0];
    if (replyTargets.length > 1) {
      elements.replyChoiceMessage.textContent = `불러온 글 중 ${replyTargets.length}개가 다른 글에 달린 답글입니다. 이전 답글을 모두 이어서 불러올까요, 아니면 불러온 글만 단독으로 유지할까요?`;
    } else if (target?.replyParentHandle) {
      elements.replyChoiceMessage.textContent = `${target.replyParentHandle}님의 글에 달린 답글입니다. 이전 답글을 모두 이어서 불러올까요, 아니면 이 글만 단독으로 불러올까요?`;
    } else {
      elements.replyChoiceMessage.textContent =
        "다른 글에 달린 답글입니다. 이전 답글을 모두 이어서 불러올까요, 아니면 이 글만 단독으로 불러올까요?";
    }

    return new Promise((resolve) => {
      pendingReplyChoiceResolver = resolve;
      elements.replyChoice.showModal();
      elements.loadReplyThreadBtn?.focus();
    });
  }

  function applyLoadedPosts(results) {
    const loaded = results.filter((result) => result.patch);
    if (!loaded.length) {
      return [];
    }
    const byUrl = new Map(loaded.map((result) => [result.url, result]));
    const keepBlank = hasWorkingPost();
    const createdTargets = [];
    state.posts = state.posts.flatMap((post) => {
      if (!post.pendingUrl) {
        return keepBlank ? [post] : [];
      }
      const result = byUrl.get(post.pendingUrl);
      if (!result) {
        return [post];
      }
      const { replyParents, ...values } = result.patch;
      const createdPost = createPost({ ...values, inputUrl: result.url });
      if (result.replyParentId && !replyParents.length) {
        createdTargets.push({
          post: createdPost,
          replyParentId: result.replyParentId,
          replyParentHandle: result.replyParentHandle || "",
        });
      }
      return [...replyParents.slice().reverse(), createdPost];
    });
    return createdTargets;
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
      const existing = getExistingPostIds();
      requests = urls
        .filter((url) => !existing.has(getPostId(url)))
        .map((url) => ({ url, includeReplyParents: false }));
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
      state.posts.push(
        ...requests.map(({ url, includeReplyParents }) => ({
          pendingUrl: url,
          includeReplyParents,
        })),
      );
      renderer.updatePostNavigation();
      refreshThreadControls();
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
      const createdTargets = applyLoadedPosts(results);
      if (selected === renderer.getEditingTarget()) {
        renderer.updatePostNavigation();
        refreshThreadControls();
      } else {
        applyStateToInputs();
      }
      setEditorTab(activeEditorTab);
      renderPreview();
      scheduleDraftSave();

      const loadedCount = results.filter(({ patch }) => patch).length;
      const remaining = getPendingPosts().length;
      const existingIds = getExistingPostIds();
      const replyTargets = createdTargets.filter(
        (target) =>
          target.replyParentId && !existingIds.has(target.replyParentId),
      );
      let replyStatusMessage = "";
      let replyStatusType = "success";

      if (replyTargets.length && !controller.signal.aborted) {
        setStatus("");
        const choice = await askReplyLoadMode(replyTargets);
        if (controller.signal.aborted) {
          return;
        }
        if (choice === "thread") {
          let totalAddedParents = 0;
          let progressCount = 0;
          for (const target of replyTargets) {
            controller.signal.throwIfAborted();
            const stopAtIds = getExistingPostIds();
            if (stopAtIds.has(target.replyParentId)) {
              continue;
            }
            const parentPosts = await loadReplyParentsFromId(
              target.replyParentId,
              {
                signal: controller.signal,
                stopAtIds,
                onProgress: () => {
                  progressCount += 1;
                  setStatus(
                    `이전 답글 ${progressCount}개째 불러오는 중…`,
                    "progress",
                  );
                },
              },
            );
            if (!parentPosts.length) {
              continue;
            }
            const currentIndex = state.posts.indexOf(target.post);
            if (currentIndex < 0) {
              continue;
            }
            state.posts.splice(currentIndex, 0, ...parentPosts);
            target.post.tweetText = sanitizeFetchedTweetText(
              stripLeadingReplyMentions(target.post.tweetText),
              {
                stripShortLinks:
                  normalizeMediaItems(target.post.imageDataUrls).length > 0,
              },
            );
            totalAddedParents += parentPosts.length;
          }

          applyStateToInputs();
          setEditorTab(activeEditorTab);
          renderPreview();
          scheduleDraftSave();

          if (totalAddedParents > 0) {
            replyStatusMessage = remaining
              ? `이전 답글 ${totalAddedParents}개를 포함해 불러왔습니다. 실패한 링크 ${remaining}개를 다시 시도할 수 있습니다.`
              : `이전 답글 ${totalAddedParents}개를 함께 불러왔습니다.`;
            replyStatusType = remaining ? "error" : "success";
          } else {
            replyStatusMessage =
              "이전 답글을 불러오지 못해 현재 글만 유지했습니다.";
            replyStatusType = "error";
          }
        } else if (choice === "single" && !remaining) {
          replyStatusMessage =
            loadedCount > 1
              ? `X 게시글 ${loadedCount}개를 단독으로 불러왔습니다.`
              : "이 글만 단독으로 불러왔습니다.";
        }
      }

      setStatus(
        replyStatusMessage ||
          (remaining
            ? `${loadedCount}개 불러왔습니다. 실패한 링크 ${remaining}개를 다시 시도할 수 있습니다.`
            : results[0].fallbackStatusMessage && results.length === 1
              ? results[0].fallbackStatusMessage
              : `X 게시글 ${loadedCount}개를 불러왔습니다.`),
        replyStatusMessage ? replyStatusType : remaining ? "error" : "success",
      );
      if (
        autoCapture &&
        loadedCount &&
        !remaining &&
        !controller.signal.aborted
      ) {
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
      if (elements.replyChoice?.open) {
        closeReplyChoice("cancel");
      }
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
    const post = renderer.getEditingTarget();
    const input = event.target;
    const files = Array.from(input.files || []).slice(0, MAX_MEDIA_ITEMS);
    if (!files.length) {
      return;
    }

    input.value = "";
    try {
      const loaded = await Promise.all(files.map(readFileAsDataUrl));
      if (!state.posts.includes(post)) {
        return;
      }
      const previousCount = normalizeMediaItems(post[target.stateKey]).length;
      const nextImages = normalizeMediaItems([
        ...normalizeMediaItems(post[target.stateKey]),
        ...loaded.filter(Boolean),
      ]);
      post[target.stateKey] = nextImages;
      if (target.section && target.section.tagName === "DETAILS") {
        target.section.open = true;
      }
      if (renderer.getEditingTarget() === post) {
        applyStateToInputs();
      }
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
    const post = renderer.getEditingTarget();
    post[target.stateKey] = [];
    if (target.stateKey === "imageDataUrls") {
      post.communityMediaHtml = "";
    }
    if (target.input) {
      target.input.value = "";
    }
    applyStateToInputs();
    renderPreview();
    scheduleDraftSave();
    setStatus(`${target.label}를 모두 제거했습니다.`);
  }

  async function runCapture(
    targets,
    delivery = "zip",
    post = state.posts.find(
      (item) => !item.pendingUrl && item.visible !== false,
    ),
  ) {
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
          authorHandle: post?.authorHandle,
          authorName: post?.authorName,
          tweetDate: post?.tweetDate,
          sourceUrl: post?.sourceUrl,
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
    if (!target && !renderer.getCaptureCards().length) {
      setStatus("복사할 글이 표시되어 있지 않습니다.", "error");
      return;
    }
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
    if (!target && !renderer.getCaptureCards().length) {
      setStatus("미리 볼 글이 표시되어 있지 않습니다.", "error");
      return;
    }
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

  function moveOrderedPost(post, direction) {
    const from = state.posts.indexOf(post);
    const next = from + direction;
    if (from < 0 || next < 0 || next >= state.posts.length) {
      return;
    }
    const active = renderer.getEditingTarget();
    state.posts.splice(from, 1);
    state.posts.splice(next, 0, post);
    renderer.setEditingTarget(active);
    renderer.updatePostNavigation();
    renderPreview();
    scheduleDraftSave();
    const row = elements.postList.querySelector(`[data-post-index="${next}"]`);
    const button =
      row?.querySelector(`[data-move-post="${direction}"]:enabled`) ||
      row?.querySelector("[data-move-post]:enabled");
    button?.focus({ preventScroll: true });
    if (row) {
      scrollWithin(elements.editorStack, row);
    }
  }

  function getVideoDownloads() {
    return state.posts.flatMap((post) =>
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
    elements.saveChoice.close();
  }

  function getSplitPages() {
    return planTargetPages(elements.captureArea).map((page) => ({
      element: elements.captureArea,
      ...page,
    }));
  }

  // 글이 여러 개이거나 너무 길면 어떻게 나눠 받을지 먼저 묻는다.
  async function onCapture() {
    if (
      isCapturing ||
      elements.captureBtn.disabled ||
      elements.saveChoice.open ||
      elements.replyChoice?.open
    ) {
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
    if (!cards.length) {
      setStatus("저장할 글이 표시되어 있지 않습니다.", "error");
      return;
    }
    const canSaveEach = state.threadLayout === "separate" && cards.length > 1;
    const splitPages = getSplitPages();
    const canSplit = splitPages.length > 1;

    for (const [button, primary] of [
      [elements.saveEachBtn, canSaveEach],
      [elements.saveOneBtn, !canSaveEach],
    ]) {
      button.classList.toggle("btn-accent", primary);
      button.classList.toggle("btn-ghost", !primary);
    }
    if (!canSaveEach && !canSplit) {
      return runCapture([elements.captureArea]);
    }

    elements.saveEachBtn.textContent = `글마다 따로 저장 (${cards.length}장)`;
    elements.saveEachBtn.classList.toggle("hidden", !canSaveEach);
    elements.saveSplitBtn.textContent = `길이에 맞춰 나눠 저장 (${splitPages.length}장)`;
    elements.saveSplitBtn.classList.toggle("hidden", !canSplit);
    elements.saveChoiceHint.classList.toggle("hidden", !canSplit);
    elements.saveChoice.showModal();
    (canSaveEach ? elements.saveEachBtn : elements.saveOneBtn).focus();
  }

  function saveSingleCard(post) {
    const index = state.posts.indexOf(post);
    const card = elements.previewPostList.querySelector(
      `[data-post-index="${index}"]`,
    );
    if (!card) {
      setStatus("미리보기에 표시된 글만 저장할 수 있습니다.", "error");
      return;
    }
    return runCapture([card], "zip", post);
  }

  function resetEditors() {
    activeFetchController?.abort();
    closeReplyChoice("cancel");
    queuedPaste = false;
    const snapshot = JSON.stringify({
      ...state,
      sourceUrlInput: elements.tweetUrl.value,
      selectedPostIndex: state.posts.indexOf(renderer.getEditingTarget()),
    });

    Object.assign(state, createInitialState());
    renderer.setEditingTarget(null);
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
        const { sourceUrlInput, selectedPostIndex, ...previous } =
          JSON.parse(snapshot);
        Object.assign(state, createInitialState(), previous);
        renderer.setEditingTarget(state.posts[selectedPostIndex]);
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
    elements.previewFocusBtn.querySelector("span").textContent = previewExpanded
      ? "편집으로 돌아가기"
      : "확대";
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
    elements.authorVerifiedType.addEventListener("change", syncFromEditors);
    elements.tweetDate.addEventListener("input", syncFromEditors);
    elements.tweetText.addEventListener("input", syncFromEditors);
    elements.translationText.addEventListener("input", syncFromEditors);
    elements.replyCount.addEventListener("input", syncFromEditors);
    elements.retweetCount.addEventListener("input", syncFromEditors);
    elements.likeCount.addEventListener("input", syncFromEditors);
    elements.bookmarkCount.addEventListener("input", syncFromEditors);
    elements.mediaLayout.addEventListener("change", syncFromEditors);
    elements.threadLayout.addEventListener("change", syncFromEditors);
    elements.showImagesToggle.addEventListener("change", syncFromEditors);
    elements.showAllQuotesToggle.addEventListener("change", syncFromEditors);
    elements.enableAllQuotesBtn.addEventListener("click", () => {
      elements.showAllQuotesToggle.checked = true;
      elements.showAllQuotesToggle.dispatchEvent(new Event("change"));
      elements.quoteText.focus();
    });
    elements.prevPostBtn.addEventListener("click", () => switchPost(-1));
    elements.nextPostBtn.addEventListener("click", () => switchPost(1));
    elements.showQuoteToggle.addEventListener("change", syncFromEditors);
    elements.showQuoteMediaToggle.addEventListener("change", syncFromEditors);
    elements.quoteTextMode.addEventListener("change", syncFromEditors);
    elements.quoteMediaLayout.addEventListener("change", syncFromEditors);
    elements.quoteAuthorName.addEventListener("input", syncFromEditors);
    elements.quoteAuthorHandle.addEventListener("input", syncFromEditors);
    elements.quoteAuthorVerifiedType.addEventListener(
      "change",
      syncFromEditors,
    );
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
    const postImageTarget = {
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
      addImagesFromInput(event, postImageTarget);
    });
    elements.removeImageBtn.addEventListener("click", () => {
      removeAllImages(postImageTarget);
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
    elements.loadReplyThreadBtn?.addEventListener("click", () =>
      closeReplyChoice("thread"),
    );
    elements.keepSinglePostBtn?.addEventListener("click", () =>
      closeReplyChoice("single"),
    );
    elements.replyChoice?.addEventListener("click", (event) => {
      if (event.target === elements.replyChoice) {
        closeReplyChoice("single");
      }
    });
    elements.replyChoice?.addEventListener("cancel", (event) => {
      event.preventDefault();
      closeReplyChoice("single");
    });
    elements.replyChoice?.addEventListener("close", () => {
      if (pendingReplyChoiceResolver) {
        closeReplyChoice("single");
      }
    });
    elements.savePostOnlyBtn.addEventListener("click", () =>
      saveSingleCard(renderer.getEditingTarget()),
    );
    elements.toastActionBtn.addEventListener("click", () => {
      if (toastAction) {
        toastAction();
      }
    });
    elements.resetBtn.addEventListener("click", resetEditors);

    // 미리보기의 글을 누르면 그 글의 편집 창이 열린다.
    elements.captureArea.addEventListener("keydown", (event) => {
      if (
        event.target.matches(".tweet-card") &&
        ["Enter", " "].includes(event.key) &&
        !event.ctrlKey &&
        !event.metaKey
      ) {
        event.preventDefault();
        event.target.click();
        tabs.post[0].focus({ preventScroll: true });
      }
    });
    elements.captureArea.addEventListener("click", (event) => {
      if (event.target.closest("a, video")) {
        return;
      }
      const card = event.target.closest(".tweet-card");
      if (!card || !elements.captureArea.contains(card)) {
        return;
      }
      editCard(state.posts[Number(card.dataset.postIndex)]);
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
    for (const [button, name] of [
      [elements.openThreadBtn, "list"],
      [elements.openStyleBtn, "style"],
      [elements.openEditorBtn, "post"],
    ]) {
      button.addEventListener("click", () => {
        setEditorTab(name);
        openSheet("editor");
      });
    }
    elements.closeEditorSheetBtn.addEventListener("click", closeSheet);
    elements.sheetBackdrop.addEventListener("click", closeSheet);
    desktopQuery.addEventListener("change", () => {
      closeSheet();
      if (previewExpanded) setPreviewExpanded(false);
    });

    const names = Object.keys(tabs);
    names.forEach((name, index) => {
      const [button] = tabs[name];
      button.addEventListener("click", () => setEditorTab(name));
      button.addEventListener("keydown", (event) => {
        const next = {
          ArrowLeft: (index + names.length - 1) % names.length,
          ArrowRight: (index + 1) % names.length,
          Home: 0,
          End: names.length - 1,
        }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        setEditorTab(names[next]);
        tabs[activeEditorTab][0].focus();
      });
    });
    elements.previewFocusBtn.addEventListener("click", () => {
      setPreviewExpanded(!previewExpanded);
    });

    document.addEventListener("keydown", (event) => {
      if (elements.htmlPreview.open || elements.imageDownloads.open) {
        return;
      }
      if (event.key === "Escape") {
        if (elements.replyChoice?.open) {
          event.preventDefault();
          closeReplyChoice("single");
          return;
        }
        if (elements.saveChoice.open) {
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

      if (elements.replyChoice?.open || elements.saveChoice.open) return;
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
        const panel = focused?.closest(".editor-stack");
        if (keyboardOpen && panel && !desktopQuery.matches) {
          window.requestAnimationFrame(() => {
            scrollWithin(panel, focused);
          });
        }
      };
      viewport.addEventListener("resize", syncKeyboardInset);
      viewport.addEventListener("scroll", syncKeyboardInset);
    }

    enhanceSelectAsChips(elements.batchDelivery);
    enhanceSelectAsChips(elements.threadLayout);
    enhanceSelectAsChips(elements.authorVerifiedType);
    enhanceSelectAsChips(elements.mediaLayout);
    enhanceSelectAsChips(elements.quoteAuthorVerifiedType);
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
