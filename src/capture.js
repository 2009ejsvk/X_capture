import {
  resolveCaptureScale,
  resolveExportFormat,
} from "./domain/capture-settings.js?v=ordered-save-20261203";
import { createCaptureFilename } from "./capture/filename.js?v=ordered-save-20261203";

import { downloadZip } from "../vendor/client-zip-2.5.1.js?v=ordered-save-20261203";

let activeDownloadHref = "";

function waitForDocumentVisible(setStatus) {
  if (
    typeof document === "undefined" ||
    document.visibilityState === "visible"
  ) {
    return Promise.resolve();
  }

  if (typeof setStatus === "function") {
    setStatus("브라우저 화면으로 돌아오면 저장을 계속합니다.");
  }

  return new Promise((resolve) => {
    const onVisible = () => {
      if (document.visibilityState !== "visible") {
        return;
      }

      document.removeEventListener("visibilitychange", onVisible);
      resolve();
    };

    document.addEventListener("visibilitychange", onVisible);
  });
}

function refreshDownloadFallbackLink(link, href, filename) {
  if (!link) {
    return;
  }

  link.href = href;
  link.download = filename;
  link.classList.remove("hidden");
}

async function downloadBlob(blob, filename, options = {}) {
  const { downloadFallbackLink, setStatus } = options;

  if (activeDownloadHref) {
    URL.revokeObjectURL(activeDownloadHref);
    activeDownloadHref = "";
  }

  const href = URL.createObjectURL(blob);
  activeDownloadHref = href;
  refreshDownloadFallbackLink(downloadFallbackLink, href, filename);

  await waitForDocumentVisible(setStatus);

  const link = document.createElement("a");
  link.href = href;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

function getExtensionFromMimeType(mimeType, fallbackExtension) {
  if (mimeType === "image/jpeg") {
    return "jpg";
  }

  if (mimeType === "image/webp") {
    return "webp";
  }

  if (mimeType === "image/png") {
    return "png";
  }

  return fallbackExtension;
}

function canvasToBlob(canvas, exportConfig) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (result) => {
        if (result) {
          resolve({
            blob: result,
            extension: getExtensionFromMimeType(
              result.type,
              exportConfig.extension,
            ),
          });
          return;
        }

        if (exportConfig.mimeType !== "image/png") {
          canvas.toBlob((pngResult) => {
            if (pngResult) {
              resolve({
                blob: pngResult,
                extension: "png",
              });
            } else {
              reject(new Error("이미지 생성 실패"));
            }
          }, "image/png");
          return;
        }

        reject(new Error("이미지 생성 실패"));
      },
      exportConfig.mimeType,
      exportConfig.quality,
    );
  });
}

function waitForNextFrame() {
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) {
        return;
      }

      settled = true;
      resolve();
    };

    requestAnimationFrame(finish);
    window.setTimeout(finish, 80);
  });
}

function waitForImageReady(image, timeoutMs) {
  if (!image || !(image instanceof HTMLImageElement)) {
    return Promise.resolve();
  }

  const source = String(image.getAttribute("src") || "").trim();
  if (!source || image.classList.contains("hidden")) {
    return Promise.resolve();
  }

  if (image.complete && image.naturalWidth > 0) {
    if (typeof image.decode === "function") {
      return image.decode().catch(() => {});
    }
    return Promise.resolve();
  }

  return new Promise((resolve) => {
    let settled = false;
    let timerId = 0;
    const cleanup = () => {
      image.removeEventListener("load", onSettled);
      image.removeEventListener("error", onSettled);
      if (timerId) {
        clearTimeout(timerId);
        timerId = 0;
      }
    };
    const onSettled = () => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      resolve();
    };

    image.addEventListener("load", onSettled, { once: true });
    image.addEventListener("error", onSettled, { once: true });
    timerId = window.setTimeout(onSettled, timeoutMs);
  });
}

function prepareCaptureImages(captureArea) {
  const images = Array.from(captureArea.querySelectorAll("img")).filter(
    (image) => image instanceof HTMLImageElement,
  );

  images.forEach((image) => {
    image.loading = "eager";
    image.decoding = "sync";
  });

  return images.filter((image) => {
    return (
      Boolean(String(image.getAttribute("src") || "").trim()) &&
      !image.classList.contains("hidden")
    );
  });
}

export async function waitForCaptureImages(captureArea) {
  if (!captureArea) {
    return;
  }

  await waitForNextFrame();
  await waitForNextFrame();

  const images = prepareCaptureImages(captureArea);

  if (!images.length) {
    return;
  }

  await Promise.all(images.map((image) => waitForImageReady(image, 6000)));
  await waitForNextFrame();
}

async function waitForCaptureFonts() {
  if (!document.fonts || !document.fonts.ready) {
    return;
  }

  await Promise.race([
    document.fonts.ready,
    new Promise((resolve) => window.setTimeout(resolve, 10000)),
  ]);
}

function getCaptureViewport(captureArea) {
  const rect = captureArea.getBoundingClientRect();
  const scrollX = window.scrollX || window.pageXOffset || 0;
  const scrollY = window.scrollY || window.pageYOffset || 0;
  const documentElement = document.documentElement;
  const body = document.body;

  return {
    windowWidth: Math.ceil(
      Math.max(
        window.innerWidth,
        documentElement.scrollWidth,
        body ? body.scrollWidth : 0,
        rect.right + scrollX,
      ),
    ),
    windowHeight: Math.ceil(
      Math.max(
        window.innerHeight,
        documentElement.scrollHeight,
        body ? body.scrollHeight : 0,
        rect.bottom + scrollY,
      ),
    ),
  };
}

export function describeCaptureError(error) {
  const name = error && error.name ? String(error.name) : "";
  const message = error && error.message ? String(error.message) : "";

  if (name === "SecurityError" || /tainted|cross-origin/i.test(message)) {
    return "이미지 저장 실패: 외부 이미지의 보안 정책(CORS) 때문에 캔버스를 읽을 수 없습니다. 이미지를 직접 업로드해 보세요.";
  }

  if (/allocation|memory|size|too large/i.test(message)) {
    return "이미지 저장 실패: 캡처 크기가 너무 큽니다. 내보내기 배율을 낮춰 보세요.";
  }

  if (message) {
    return `이미지 저장 실패: ${message}`;
  }

  return "이미지 저장에 실패했습니다.";
}

// targets 의 항목은 요소 하나이거나, 요소의 일부 구간 { element, y, height } 이다.
function toSlice(entry) {
  if (entry && entry.element) {
    return entry;
  }
  return { element: entry };
}

async function renderElementToBlob(
  slice,
  { exportFormat, exportScale, html2canvasImpl },
) {
  const target = slice.element;
  await waitForCaptureImages(target);
  const viewport = getCaptureViewport(target);
  const exportConfig = resolveExportFormat(exportFormat);

  const elementWidth = target.offsetWidth || 360;
  const deviceScale = window.devicePixelRatio || 1;
  const scale = resolveCaptureScale({
    exportScale,
    deviceScale,
    elementWidth,
  });

  // y · height 를 주면 그 구간만 그린다. 캔버스가 작아져 메모리 한도와
  // 파일 크기 문제를 피할 수 있다. (html2canvas 는 y 를 요소 위쪽 끝에 더한다.)
  const cropOptions = Number.isFinite(slice.height)
    ? { y: slice.y || 0, height: Math.ceil(slice.height) }
    : {};

  const canvas = await html2canvasImpl(target, {
    ...cropOptions,
    useCORS: true,
    allowTaint: false,
    scale,
    backgroundColor: exportConfig.backgroundColor,
    imageTimeout: 15000,
    windowWidth: viewport.windowWidth,
    // 모바일에서는 미리보기가 화면 안에서만 스크롤되므로, 복제본에서는
    // 스크롤 잠금을 풀고 대상 높이만큼 창을 넉넉히 잡는다.
    windowHeight: viewport.windowHeight + target.scrollHeight,
    onclone: (clonedDocument) => {
      clonedDocument.body.classList.add("is-capturing");
      // 카드 한 장만 찍을 때는 그 글의 출처 주소를 함께 보여 준다.
      clonedDocument.body.classList.toggle(
        "is-capturing-card",
        target.classList.contains("tweet-card"),
      );
      clonedDocument.body.removeAttribute("data-sheet");
    },
  });

  return canvasToBlob(canvas, exportConfig);
}

async function pickBatchFolder() {
  if (typeof window.showDirectoryPicker !== "function") return null;
  let parent;
  try {
    parent = await window.showDirectoryPicker({
      id: "x-capture",
      mode: "readwrite",
    });
  } catch (error) {
    if (error.name === "SecurityError" || error.name === "NotAllowedError")
      return null;
    throw error;
  }
  // Isolate each save, including simultaneous exports from other tabs.
  return parent.getDirectoryHandle(`X Capture ${crypto.randomUUID()}`, {
    create: true,
  });
}

async function writeImage(folder, filename, blob) {
  const file = await folder.getFileHandle(filename, { create: true });
  try {
    const stream = await file.createWritable();
    await blob.stream().pipeTo(stream);
  } catch (error) {
    // The batch folder is new, so an uncommitted entry is ours to clean up.
    await folder.removeEntry(filename).catch(() => {});
    throw error;
  }
}

/**
 * targets 를 각각 한 장씩 저장한다. 하나만 넘기면 기존의 한 장 저장과 같다.
 */
export async function captureElementsAsImages({
  targets,
  captureButton,
  downloadFallbackLink,
  exportFormat = "png",
  exportScale = "auto",
  filenameOptions = {},
  setStatus,
  html2canvasImpl = globalThis.html2canvas,
}) {
  if (typeof html2canvasImpl !== "function") {
    setStatus("캡처 라이브러리를 불러오지 못했습니다.", "error");
    return;
  }

  const list = (Array.isArray(targets) ? targets : [])
    .filter(Boolean)
    .map(toSlice);
  if (!list.length) {
    setStatus("저장할 글이 없습니다.", "error");
    return;
  }
  const isBatch = list.length > 1;
  const timestamp = Date.now();
  let savedCount = 0;

  try {
    captureButton.disabled = true;
    // Open the picker while the batch button's user activation is still available.
    const folder = isBatch ? await pickBatchFolder() : null;
    setStatus("고해상도 이미지 생성 중...", "progress");
    await waitForDocumentVisible(setStatus);
    await waitForCaptureFonts();

    const entries = [];
    for (const [index, slice] of list.entries()) {
      if (isBatch) {
        setStatus(
          `이미지 저장 중... ${index + 1} / ${list.length}`,
          "progress",
        );
      }
      const { blob, extension } = await renderElementToBlob(slice, {
        exportFormat,
        exportScale,
        html2canvasImpl,
      });
      const filename = createCaptureFilename(
        isBatch
          ? { ...filenameOptions, sequence: index + 1, total: list.length }
          : filenameOptions,
        extension,
        timestamp,
      );
      if (!isBatch) {
        await downloadBlob(blob, filename, { downloadFallbackLink, setStatus });
        setStatus(`${extension.toUpperCase()} 파일을 저장했습니다.`, "success");
        return;
      }
      if (folder) {
        await writeImage(folder, filename, blob);
        savedCount++;
      } else {
        entries.push({ name: filename, input: blob });
      }
    }

    if (folder) {
      setStatus(
        `선택한 폴더 안의 ${folder.name}에 ${savedCount}장을 순서대로 저장했습니다.`,
        "success",
      );
      return;
    }
    const zip = await downloadZip(entries).blob();
    const filename = createCaptureFilename(filenameOptions, "zip", timestamp);
    await downloadBlob(zip, filename, { downloadFallbackLink, setStatus });
    setStatus(
      `이미지 ${entries.length}장을 순서대로 담은 ZIP을 저장했습니다.`,
      "success",
    );
  } catch (error) {
    if (error.name === "AbortError" && !savedCount) {
      setStatus("저장을 취소했습니다.");
      return;
    }
    const progress = savedCount
      ? `${list.length}장 중 ${savedCount}장 저장 완료. `
      : "";
    setStatus(progress + describeCaptureError(error), "error");
  } finally {
    captureButton.disabled = false;
  }
}

export async function captureElementAsImage({ captureArea, ...rest }) {
  // 예전 호출부 호환용: 요소 하나를 통째로 저장한다.
  return captureElementsAsImages({ targets: [captureArea], ...rest });
}

export const captureElementAsPng = captureElementAsImage;
