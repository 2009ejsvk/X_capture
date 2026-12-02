import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import test from "node:test";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const renderer = readFileSync(
  new URL("../src/render.js", import.meta.url),
  "utf8",
);
const app = readFileSync(new URL("../app.js", import.meta.url), "utf8");

test("editor controls keep unique ids after the UX layout change", () => {
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(new Set(ids).size, ids.length);
});

test("responsive UX controls and editor sections are present", () => {
  [
    "openThreadBtn",
    "openStyleBtn",
    "closeEditorSheetBtn",
    "closeSettingsSheetBtn",
    "threadLayout",
    "saveChoice",
    "saveOneBtn",
    "saveEachBtn",
    "toast",
    "editorPostTab",
    "editorMediaTab",
    "editorReplyTab",
    "captureSettingsSection",
    "captureFontSize",
    "captureFontFamily",
    "captureGameFontScope",
    "captureOutlineWidth",
    "captureOutlineColor",
    "captureTextShadow",
    "mainEditorSection",
    "mainMetaSection",
    "mediaEditorSection",
    "replyEditorSection",
    "quoteEditorSection",
  ].forEach((id) => {
    assert.match(html, new RegExp(`id="${id}"`));
  });

  assert.match(css, /@media \(min-width: 980px\)/);
  assert.match(css, /"fetch preview"/);
  assert.match(css, /"editor preview"\s+"settings preview"/);
  assert.match(css, /\.settings-panel\s*{\s*order: 4;/);
  assert.match(css, /position: sticky/);
  assert.match(css, /data-font-family="dnf-bitbit"/);
  assert.match(css, /data-font-family="galmuri"/);
  assert.match(css, /data-font-family="neo-dgm"/);
  assert.match(css, /data-font-family="suit-heavy"/);
  assert.match(css, /data-font-family="wanted-heavy"/);
  assert.match(css, /data-font-scope="emphasis"/);
  assert.match(css, /--capture-outline-width/);
});

test("mobile layout keeps the preview on screen and edits in a sheet", () => {
  // 빠른 이동 줄과 중복 저장 버튼은 없앴다. 다시 생기면 안 된다.
  [
    "jumpEditorBtn",
    "jumpPreviewBtn",
    "jumpSettingsBtn",
    "quickCaptureBtn",
  ].forEach((id) => {
    assert.doesNotMatch(html, new RegExp(`id="${id}"`));
  });
  assert.match(css, /@media \(max-width: 979px\)/);
  assert.match(css, /body\[data-sheet="editor"\] \.editor-panel/);
  assert.match(css, /data-thread-layout="merged"/);
  assert.match(app, /function editCard\(target\)/);
  assert.match(app, /captureArea\.addEventListener\("click"/);
  assert.match(renderer, /is-merge-continuation/);
});

test("reply editors always expose image add and remove controls", () => {
  assert.match(renderer, /이미지 수정 · 추가/);
  assert.match(renderer, /reply-image-input-/);
  assert.match(renderer, /전체 삭제/);
});

test("retweet source editor is embedded in the main content editor", () => {
  const mainStart = html.indexOf('id="mainEditorSection"');
  const mediaStart = html.indexOf('id="mediaEditorSection"');
  const mainEditor = html.slice(mainStart, mediaStart);
  assert.ok(mainStart > -1 && mediaStart > mainStart);
  assert.match(mainEditor, /id="quoteEditorSection"/);
  assert.doesNotMatch(html, /<details id="quoteEditorSection"/);
  assert.match(css, /\.inline-quote-editor/);
});

test("content editing uses one flat tabbed pane at a time", () => {
  assert.match(html, /role="tablist" aria-label="편집 항목"/);
  assert.match(html, /id="postBodyHeading" class="sr-only">현재 글/);
  assert.match(html, /id="mainMetaSection" class="editor-subsection"/);
  assert.match(html, /작성자 · 날짜 · 반응 수/);
  assert.match(html, /대화의 이전 글/);
  assert.match(css, /\.editor-tabs/);
  assert.match(css, /\.editor-pane\.hidden/);
  assert.match(css, /\.editor-subsection > summary/);
  assert.match(app, /function setEditorTab\(nextTab\)/);
  assert.doesNotMatch(html, /id="captureSettingsSection"[^>]*\sopen(?:\s|>)/s);
});

test("translations use the same text scale as their corresponding body", () => {
  assert.match(
    css,
    /\.tweet-translation-text\s*{[^}]*font-size:\s*var\(--capture-text-size\)/s,
  );
  assert.match(
    css,
    /\.tweet-translation-text\s*{[^}]*line-height:\s*var\(--capture-text-line\)/s,
  );
  assert.match(
    css,
    /\.reply-item-translation-text\s*{[^}]*font-size:\s*var\(--capture-quote-size\)/s,
  );
});

test("the full source URL can wrap inside a narrow card", () => {
  assert.match(css, /\.tweet-original-url\s*{[^}]*white-space:\s*normal/s);
  assert.match(css, /\.tweet-original-url\s*{[^}]*overflow-wrap:\s*anywhere/s);
  assert.match(css, /\.tweet-original-url\s*{[^}]*font-size:\s*11px/s);
  assert.doesNotMatch(
    css,
    /\.tweet-original-url\s*{[^}]*text-overflow:\s*ellipsis/s,
  );
});

test("every media area can add, replace and clear its own images", () => {
  // 본문 · 리트윗 원문은 마크업의 파일 입력을, 이전 글은 렌더러가 만든
  // 입력을 쓴다. 세 곳 모두 추가/전체 삭제 경로가 있어야 한다.
  [
    "imageInput",
    "removeImageBtn",
    "quoteImageInput",
    "removeQuoteImageBtn",
  ].forEach((id) => {
    assert.ok(html.includes(`id="${id}"`), `${id} is missing from index.html`);
  });
  assert.match(renderer, /reply-image-input-\$\{stateIndex\}/);

  const elementsSource = readFileSync(
    new URL("../src/app/elements.js", import.meta.url),
    "utf8",
  );
  assert.match(elementsSource, /quoteImageInput/);
  assert.match(elementsSource, /removeQuoteImageBtn/);

  assert.match(app, /elements\.quoteImageInput\.addEventListener/);
  assert.match(app, /elements\.removeQuoteImageBtn\.addEventListener/);
});

test("media selectors expose per-image remove and reorder actions", () => {
  const selector = readFileSync(
    new URL("../src/render/media-selector.js", import.meta.url),
    "utf8",
  );
  assert.match(selector, /actions\.onMove/);
  assert.match(selector, /actions\.onRemove/);

  // 본문 · 리트윗 원문 · 이전 글 세 호출부 모두 액션을 넘겨야 한다.
  assert.equal((renderer.match(/onRemove: \(index\) =>/g) || []).length, 3);
  assert.equal(
    (renderer.match(/onMove: \(fromIndex, toIndex\) =>/g) || []).length,
    3,
  );
});

test("every local module import shares one cache-busting token", () => {
  // index.html은 갱신되고 모듈은 캐시에서 오는 조합을 막는다.
  // 토큰이 어긋나면 옛 elements.js가 새 app.js와 섞여 앱이 죽는다.
  const root = new URL("../", import.meta.url);
  const sources = [
    "app.js",
    ...globSync("src/**/*.js", { cwd: root }).map((path) =>
      path.split("\\").join("/"),
    ),
  ];

  const tokens = new Set();
  const unversioned = [];

  sources.forEach((relativePath) => {
    const source = readFileSync(new URL(relativePath, root), "utf8");
    [...source.matchAll(/from\s+"(\.\.?\/[^"]+\.js)([^"]*)"/g)].forEach(
      ([, path, query]) => {
        const matchedToken = query.match(/^\?v=(.+)$/);
        if (matchedToken) {
          tokens.add(matchedToken[1]);
        } else {
          unversioned.push(`${relativePath} -> ${path}`);
        }
      },
    );
  });

  assert.deepEqual(unversioned, []);
  assert.equal(tokens.size, 1, `mixed tokens: ${[...tokens].join(", ")}`);

  const [token] = [...tokens];
  assert.ok(html.includes(`./app.js?v=${token}`));
  assert.ok(html.includes(`./styles.css?v=${token}`));
});
