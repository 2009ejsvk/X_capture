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
    "openEditorBtn",
    "sheetBackdrop",
    "editorSheetTitle",
    "postCountBadge",
    "postSwitcher",
    "activePostLabel",
    "prevPostBtn",
    "nextPostBtn",
    "postMetaSummary",
    "savePostOnlyBtn",
    "batchDelivery",
    "threadLayout",
    "saveChoice",
    "saveOneBtn",
    "saveEachBtn",
    "replyChoice",
    "replyChoiceMessage",
    "loadReplyThreadBtn",
    "keepSinglePostBtn",
    "toast",
    "editorPostTab",
    "editorMediaTab",
    "editorListTab",
    "editorStyleTab",
    "styleEditorSection",
    "captureSettingsSection",
    "captureFontSize",
    "captureFontFamily",
    "captureGameFontScope",
    "captureOutlineWidth",
    "captureOutlineColor",
    "captureTextShadow",
    "postEditorSection",
    "postMetaSection",
    "authorVerifiedType",
    "quoteAuthorVerifiedType",
    "mediaEditorSection",
    "postListSection",
    "quoteEditorSection",
  ].forEach((id) => {
    assert.match(html, new RegExp(`id="${id}"`));
  });

  assert.match(css, /@media \(min-width: 980px\)/);
  assert.match(
    css,
    /grid-template-columns:\s*clamp\(370px, 34vw, 430px\) minmax\(0, 1fr\)/,
  );
  assert.match(css, /\.app-shell\s*{[^}]*height: 100dvh;[^}]*overflow: hidden/);
  assert.match(css, /\.editor-stack,\s*\.preview-stage\s*{[^}]*overflow: auto/);
  assert.doesNotMatch(css, /\.quick-bar|\.settings-panel/);
  assert.match(css, /position: sticky/);
  for (const font of [
    "chirp",
    "system",
    "pretendard",
    "noto-sans",
    "noto-serif",
    "wanted-heavy",
    "suit-heavy",
    "neo-dgm",
    "galmuri",
    "dnf-bitbit",
    "gasoek",
    "black-han",
    "bagel-fat",
  ]) {
    assert.ok(css.includes(`data-font-family="${font}"`));
    assert.ok(html.includes(`value="${font}"`));
  }
  assert.match(
    css,
    /body\.is-capturing \.tweet-card\s*{[^}]*outline: none;[^}]*box-shadow: none/,
  );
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
  assert.match(app, /function editCard\(post\)/);
  assert.match(app, /captureArea\.addEventListener\("click"/);
  assert.match(renderer, /is-merge-continuation/);
});

test("the shared content editor includes the quote controls", () => {
  const postStart = html.indexOf('id="postEditorSection"');
  const mediaStart = html.indexOf('id="mediaEditorSection"');
  const postEditor = html.slice(postStart, mediaStart);
  assert.ok(postStart > -1 && mediaStart > postStart);
  assert.match(postEditor, /id="quoteEditorSection"/);
  assert.doesNotMatch(html, /<details id="quoteEditorSection"/);
  assert.match(css, /\.inline-quote-editor/);
  for (const id of [
    "quoteHiddenBanner",
    "enableAllQuotesBtn",
    "quoteEditor",
    "showQuoteToggle",
    "quoteDetailSummary",
  ]) {
    assert.ok(postEditor.includes(`id="${id}"`));
  }
});

test("content editing uses one flat tabbed pane at a time", () => {
  assert.match(html, /role="tablist"\s+aria-label="편집 항목"/);
  assert.equal((html.match(/role="tab"/g) || []).length, 4);
  for (const [tab, panel] of [
    ["Post", "postEditorSection"],
    ["Media", "mediaEditorSection"],
    ["List", "postListSection"],
    ["Style", "styleEditorSection"],
  ]) {
    const id = `editor${tab}Tab`;
    assert.ok(
      html
        .match(/<button\b[^>]*role="tab"[^>]*>/g)
        .some(
          (button) =>
            button.includes(`id="${id}"`) &&
            button.includes(`aria-controls="${panel}"`),
        ),
    );
    assert.ok(
      html
        .match(/<section\b[^>]*role="tabpanel"[^>]*>/g)
        .some(
          (section) =>
            section.includes(`id="${panel}"`) &&
            section.includes(`aria-labelledby="${id}"`),
        ),
    );
  }
  assert.match(html, /id="postBodyHeading" class="sr-only">현재 글/);
  assert.match(html, /id="postMetaSection" class="editor-subsection"/);
  assert.match(html, /작성자 · 날짜 · 반응 수/);
  assert.match(html, /글 목록과 순서/);
  assert.match(css, /\.editor-tabs/);
  assert.match(css, /\.editor-pane\.hidden/);
  assert.match(css, /\.editor-subsection > summary/);
  assert.match(app, /function setEditorTab\(nextTab\)/);
  const style = html.slice(
    html.indexOf('id="styleEditorSection"'),
    html.indexOf('class="action-dock"'),
  );
  assert.match(style, /id="captureSettingsSection"/);
  assert.doesNotMatch(style, /<details\b|고급/);
  assert.equal((style.match(/class="style-group"/g) || []).length, 3);
  for (const id of [
    "stylePreset",
    "captureFontSize",
    "captureFontFamily",
    "exportFormat",
    "exportScale",
    "autoCaptureToggle",
  ]) {
    assert.ok(style.includes(`id="${id}"`));
  }
});

test("layout and global quote controls are directly available above the preview", () => {
  const bar = html.slice(
    html.indexOf('class="workbench-bar"'),
    html.indexOf('class="preview-stage"'),
  );
  assert.doesNotMatch(bar, /<details\b/);
  assert.match(bar, /id="threadLayout"[\s\S]*value="separate" selected/);
  const toggle = bar.match(/<input\b[^>]*id="showAllQuotesToggle"[^>]*>/)?.[0];
  assert.ok(toggle);
  assert.doesNotMatch(toggle, /\bchecked\b/);
  assert.match(bar, /id="quoteCountBadge"/);
  assert.match(app, /enhanceSelectAsChips\(elements\.threadLayout\)/);
  assert.match(app, /enhanceSelectAsChips\(elements\.batchDelivery\)/);
});

test("loading and appending posts leave the selected layout intact", () => {
  const loader = app.slice(
    app.indexOf("function applyLoadedPosts("),
    app.indexOf("async function fetchPostLinks("),
  );
  assert.match(loader, /state\.posts/);
  assert.doesNotMatch(loader, /state\.threadLayout\s*=/);
  assert.doesNotMatch(app, /state\.threadLayout\s*=\s*["']merged["']/);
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
  [
    "imageInput",
    "removeImageBtn",
    "quoteImageInput",
    "removeQuoteImageBtn",
  ].forEach((id) => {
    assert.ok(html.includes(`id="${id}"`), `${id} is missing from index.html`);
  });
  assert.match(renderer, /applyMediaSelector\(\s*post,\s*"imageDataUrls"/);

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
  assert.match(selector, /media-selector-video/);

  assert.match(html, /data-open-media/);
  assert.match(css, /\.tweet-video-item/);
  assert.match(css, /\.verified-badge/);
  assert.match(css, /body\.is-capturing \.tweet-video/);
  assert.match(renderer, /syncCommunityMediaToPost/);

  assert.equal((renderer.match(/onRemove: \(index\) =>/g) || []).length, 1);
  assert.equal(
    (renderer.match(/onMove: \(fromIndex, toIndex\) =>/g) || []).length,
    1,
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
  assert.equal(token, "reply-choice-20261213");
  assert.ok(html.includes(`src="./app.js?v=${token}"`));
  assert.ok(html.includes(`href="./styles.css?v=${token}"`));
});

test("reply posts ask whether to fetch the parent chain or keep single", () => {
  assert.match(app, /function askReplyLoadMode\(targets\)/);
  assert.match(app, /loadReplyParentsFromId/);
  assert.match(app, /includeReplyParents:\s*false/);
});
