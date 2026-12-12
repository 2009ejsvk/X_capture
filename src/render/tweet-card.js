import { getVisibleMediaItems } from "../media.js?v=verified-badge-20261213";
import {
  normalizeHandle,
  toDisplayText,
} from "../utils.js?v=verified-badge-20261213";
import { createTweetActionItem } from "./action-item.js?v=verified-badge-20261213";
import { populateTweetMedia } from "./media.js?v=verified-badge-20261213";
import { resolveSourceMeta } from "./source-meta.js?v=verified-badge-20261213";
import { renderTextWithLinks } from "./text.js?v=verified-badge-20261213";
import { tweetActionIconPaths } from "./tweet-action-icons.js?v=verified-badge-20261213";
import { createVerifiedBadgeElement } from "./verified-badge.js?v=verified-badge-20261213";

export function createTweetCard(item) {
  const authorName = String(item.authorName || "").trim();
  const authorHandle = normalizeHandle(item.authorHandle, "");
  const text = String(item.tweetText || "")
    .replace(/\r\n/g, "\n")
    .trim();
  const translation = String(item.translationText || "")
    .replace(/\r\n/g, "\n")
    .trim();
  const avatarSrc = String(item.profileImageSrc || "").trim();
  const media = getVisibleMediaItems(item.imageDataUrls);
  const tweetDate = String((item && item.tweetDate) || "").trim() || "날짜";
  const replyCount = String((item && item.replyCount) || "").trim() || "0";
  const retweetCount = String((item && item.retweetCount) || "").trim() || "0";
  const likeCount = String((item && item.likeCount) || "").trim() || "0";
  const bookmarkCount =
    String((item && item.bookmarkCount) || "").trim() || "0";
  const { sourceHost } = resolveSourceMeta(item && item.sourceUrl);
  const cardLabel = authorName || authorHandle || "X User";
  const displayName = authorName || "X User";
  const initialSeed = authorName || authorHandle.replace(/^@/, "") || "X";

  const article = document.createElement("article");
  article.className = "tweet-card";

  const head = document.createElement("header");
  head.className = "tweet-head";

  const avatar = document.createElement("div");
  avatar.className = "avatar";

  const avatarImage = document.createElement("img");
  avatarImage.className = "avatar-image hidden";
  avatarImage.alt = `${toDisplayText(cardLabel)} 프로필 사진`;
  avatarImage.loading = "lazy";
  avatarImage.referrerPolicy = "no-referrer";
  avatarImage.crossOrigin = "anonymous";

  const avatarInitial = document.createElement("span");
  avatarInitial.textContent = initialSeed.charAt(0).toUpperCase() || "X";
  if (avatarSrc) {
    avatarInitial.classList.add("hidden");
  }

  avatarImage.addEventListener("error", () => {
    avatarImage.removeAttribute("src");
    avatarImage.classList.add("hidden");
    avatarInitial.classList.remove("hidden");
  });
  if (avatarSrc) {
    avatarImage.src = avatarSrc;
    avatarImage.classList.remove("hidden");
  }

  avatar.appendChild(avatarImage);
  avatar.appendChild(avatarInitial);

  const meta = document.createElement("div");
  meta.className = "author-meta";

  const nameNode = document.createElement("p");
  nameNode.className = "name";
  nameNode.textContent = toDisplayText(displayName);

  const handleNode = document.createElement("p");
  handleNode.className = "handle";
  handleNode.textContent = toDisplayText(authorHandle || "");
  if (!authorHandle) {
    handleNode.classList.add("hidden");
  }

  meta.appendChild(nameNode);
  const verifiedBadge = createVerifiedBadgeElement(item.authorVerifiedType);
  if (verifiedBadge) {
    meta.appendChild(verifiedBadge);
  }
  meta.appendChild(handleNode);

  const platformMark = document.createElement("span");
  platformMark.className = "platform-mark";
  platformMark.textContent = "···";

  head.appendChild(avatar);
  head.appendChild(meta);
  head.appendChild(platformMark);
  article.appendChild(head);

  const textNode = document.createElement("p");
  textNode.className = "tweet-text";
  renderTextWithLinks(textNode, /\S/.test(text) ? toDisplayText(text) : "");
  if (!/\S/.test(text)) {
    textNode.classList.add("hidden");
  }
  article.appendChild(textNode);

  const translationBox = document.createElement("section");
  translationBox.className = "tweet-translation";
  translationBox.setAttribute("aria-label", "본문 번역");
  const translationTextNode = document.createElement("p");
  translationTextNode.className = "tweet-translation-text";
  if (translation) {
    translationTextNode.textContent = toDisplayText(translation);
  } else {
    translationBox.classList.add("hidden");
  }
  translationBox.appendChild(translationTextNode);
  article.appendChild(translationBox);

  const mediaBox = document.createElement("div");
  mediaBox.className = "tweet-media hidden";
  mediaBox.setAttribute("aria-label", "첨부 이미지 목록");
  if (item.showImages !== false) {
    populateTweetMedia(mediaBox, media, "트윗 첨부 이미지", item.mediaLayout);
  }
  article.appendChild(mediaBox);

  const actions = document.createElement("div");
  actions.className = "tweet-actions";
  actions.setAttribute("aria-label", "게시글 반응 수치");
  actions.appendChild(
    createTweetActionItem(tweetActionIconPaths.reply, replyCount),
  );
  actions.appendChild(
    createTweetActionItem(tweetActionIconPaths.retweet, retweetCount),
  );
  actions.appendChild(
    createTweetActionItem(tweetActionIconPaths.like, likeCount),
  );
  actions.appendChild(
    createTweetActionItem(tweetActionIconPaths.bookmark, bookmarkCount),
  );
  article.appendChild(actions);

  const footer = document.createElement("footer");
  footer.className = "tweet-foot";

  const footMeta = document.createElement("div");
  footMeta.className = "tweet-foot-meta";
  const dateNode = document.createElement("span");
  dateNode.textContent = tweetDate;
  const dotNode = document.createElement("span");
  dotNode.textContent = "·";
  const sourceNode = document.createElement("span");
  sourceNode.textContent = sourceHost;
  footMeta.appendChild(dateNode);
  footMeta.appendChild(dotNode);
  footMeta.appendChild(sourceNode);
  footer.appendChild(footMeta);

  // 글마다 따로 저장할 때 각 장에 출처가 남도록 원문 주소를 함께 둔다.
  const sourceUrl = String((item && item.sourceUrl) || "").trim();
  if (sourceUrl) {
    const urlNode = document.createElement("span");
    urlNode.className = "tweet-original-url";
    urlNode.textContent = sourceUrl;
    footer.appendChild(urlNode);
  }

  article.appendChild(footer);
  return article;
}
