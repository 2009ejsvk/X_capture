import {
  decodeHtmlEntities,
  extractTweetId,
  formatCountLabel,
  formatDateLabel,
  normalizeHandle,
  pickFirstNonEmpty,
  sanitizeFetchedTweetText,
  stripLeadingReplyMentions,
} from "../utils.js?v=reply-choice-20261213";
import {
  MAX_REPLY_PARENTS,
  normalizeVerifiedType,
} from "../domain/tweet-model.js?v=reply-choice-20261213";
import {
  MAX_MEDIA_ITEMS,
  normalizeMediaItems,
} from "../media.js?v=reply-choice-20261213";
import { fetchWithTimeout } from "./http.js?v=reply-choice-20261213";

function pickVxRawDate(payload) {
  if (!payload || typeof payload !== "object") {
    return "";
  }

  const epoch = payload.date_epoch || payload.created_timestamp;
  if (Number.isFinite(Number(epoch)) && Number(epoch) > 0) {
    return new Date(Number(epoch) * 1000).toISOString();
  }

  return pickFirstNonEmpty([
    payload.created_at,
    payload.createdAt,
    payload.date,
  ]);
}

function extractTweetMetrics(payload) {
  const retweetCount = pickVxCount(payload, [
    "retweets",
    "retweet_count",
    "retweetCount",
  ]);
  const quoteCount = pickVxCount(payload, [
    "quotes",
    "quote_count",
    "quoteCount",
  ]);

  return {
    tweetDate: formatDateLabel(pickVxRawDate(payload)),
    replyCount: formatCountLabel(
      pickVxCount(payload, ["replies", "reply_count", "replyCount"]),
    ),
    retweetCount: formatCountLabel(
      combineRepostCounts(retweetCount, quoteCount),
    ),
    likeCount: formatCountLabel(
      pickVxCount(payload, [
        "likes",
        "favorite_count",
        "favoriteCount",
        "favourites",
      ]),
    ),
    bookmarkCount: formatCountLabel(
      pickVxCount(payload, ["bookmarks", "bookmark_count", "bookmarkCount"]),
    ),
  };
}

function combineRepostCounts(retweetCount, quoteCount) {
  const retweets = parseComparableCount(retweetCount);
  const quotes = parseComparableCount(quoteCount);
  if (retweets == null || quotes == null) {
    return retweetCount;
  }
  return retweets + quotes;
}

function pickVxCount(payload, variants) {
  if (!payload || typeof payload !== "object") {
    return "";
  }

  const metrics =
    payload.metrics && typeof payload.metrics === "object"
      ? payload.metrics
      : null;
  const publicMetrics =
    payload.public_metrics && typeof payload.public_metrics === "object"
      ? payload.public_metrics
      : null;

  const candidates = [];
  variants.forEach((key) => {
    candidates.push(payload[key]);
    if (metrics && key in metrics) {
      candidates.push(metrics[key]);
    }
    if (publicMetrics && key in publicMetrics) {
      candidates.push(publicMetrics[key]);
    }
  });

  const fallback = pickFirstNonEmpty(candidates);
  let largest = "";
  let largestNumber = -1;
  for (const candidate of candidates) {
    const comparable = parseComparableCount(candidate);
    if (comparable != null && comparable > largestNumber) {
      largest = candidate;
      largestNumber = comparable;
    }
  }

  return largest !== "" ? largest : fallback;
}

function pickVxRetweetedPayload(payload) {
  const candidates = [
    payload && payload.retweeted_tweet,
    payload && payload.retweetedTweet,
    payload && payload.retweeted_status,
    payload && payload.retweetedStatus,
    payload && payload.retweet,
    payload && payload.retweet_status,
    payload && payload.original_tweet,
    payload && payload.originalTweet,
  ];

  for (const candidate of candidates) {
    if (candidate && typeof candidate === "object") {
      return candidate;
    }
  }

  return null;
}

function pickVxName(payload, fallbackName) {
  const value = pickFirstNonEmpty([
    payload && payload.user_name,
    payload && payload.display_name,
    payload && payload.user && payload.user.name,
    payload && payload.author && payload.author.name,
  ]);
  return decodeHtmlEntities(value) || fallbackName || "X User";
}

function pickVxHandle(payload, fallbackHandle) {
  const rawHandle = pickFirstNonEmpty([
    payload && payload.user_screen_name,
    payload && payload.user && payload.user.screen_name,
    payload && payload.user && payload.user.username,
    payload && payload.author && payload.author.screen_name,
    payload && payload.author && payload.author.username,
  ]);
  const fallback =
    typeof fallbackHandle === "undefined" ? "@x" : fallbackHandle;
  return normalizeHandle(rawHandle, fallback);
}

function pickVxProfileImage(payload) {
  const imageUrl = pickFirstNonEmpty([
    payload && payload.user_profile_image_url,
    payload && payload.user && payload.user.profile_image_url,
    payload && payload.author && payload.author.profile_image_url,
    payload && payload.author && payload.author.avatar_url,
  ]);
  return imageUrl ? imageUrl.replace("_normal", "_400x400") : "";
}

function pickVxVerifiedType(payload) {
  if (!payload || typeof payload !== "object") {
    return "";
  }

  const author =
    (payload.author && typeof payload.author === "object" && payload.author) ||
    (payload.user && typeof payload.user === "object" && payload.user) ||
    null;

  const verification =
    (author && author.verification && typeof author.verification === "object"
      ? author.verification
      : null) ||
    (payload.verification && typeof payload.verification === "object"
      ? payload.verification
      : null);
  if (verification) {
    if (verification.verified === false) {
      return "";
    }
    const normalized = normalizeVerifiedType(verification.type);
    if (normalized) {
      return normalized;
    }
    if (verification.verified === true) {
      return "blue";
    }
  }

  const explicitType = pickFirstNonEmpty([
    author && author.verified_type,
    author && author.verifiedType,
    payload.verified_type,
    payload.verifiedType,
    payload.user_verified_type,
  ]);
  const normalizedExplicit = normalizeVerifiedType(explicitType);
  if (normalizedExplicit) {
    return normalizedExplicit;
  }

  const verifiedFlag = [
    author && author.is_blue_verified,
    author && author.isBlueVerified,
    author && author.verified,
    author && author.is_verified,
    payload.is_blue_verified,
    payload.isBlueVerified,
    payload.user_verified,
    payload.verified,
  ].some((flag) => flag === true);

  return verifiedFlag ? "blue" : "";
}

function pickVxArticleTitle(payload) {
  return decodeHtmlEntities(pickVxArticleTitleRaw(payload));
}

function pickVxArticleTitleRaw(payload) {
  return pickFirstNonEmpty([
    payload && payload.article && payload.article.title,
    payload && payload.article_title,
    payload && payload.card && payload.card.title,
    payload &&
      payload.twitter_card &&
      typeof payload.twitter_card === "object" &&
      payload.twitter_card.title,
  ]);
}

function expandKnownUrls(text, payload) {
  const entityGroups = [
    payload && payload.entities && payload.entities.urls,
    payload &&
      payload.raw_text &&
      payload.raw_text.entities &&
      payload.raw_text.entities.urls,
    payload &&
      payload.rawText &&
      payload.rawText.entities &&
      payload.rawText.entities.urls,
    payload &&
      payload.note_tweet &&
      payload.note_tweet.entity_set &&
      payload.note_tweet.entity_set.urls,
    payload &&
      payload.noteTweet &&
      payload.noteTweet.entitySet &&
      payload.noteTweet.entitySet.urls,
  ];

  let expandedText = String(text || "");
  entityGroups
    .filter(Array.isArray)
    .flat()
    .forEach((entity) => {
      if (!entity || typeof entity !== "object") {
        return;
      }

      const shortUrl = pickFirstNonEmpty([entity.url, entity.short_url]);
      const expandedUrl = pickFirstNonEmpty([
        entity.expanded_url,
        entity.expandedUrl,
        entity.unwound_url,
        entity.unwoundUrl,
        entity.display_url,
        entity.displayUrl,
      ]);
      if (shortUrl && expandedUrl) {
        expandedText = expandedText.split(shortUrl).join(expandedUrl);
      }
    });

  return expandedText;
}

function collectKnownMediaUrls(payload) {
  if (!payload || typeof payload !== "object") {
    return [];
  }

  const urls = new Set();
  const addUrl = (value) => {
    const url = String(value || "").trim();
    if (/^https?:\/\/\S+$/i.test(url)) {
      urls.add(url);
    }
  };
  const addEntityUrls = (entity) => {
    if (!entity || typeof entity !== "object") {
      return;
    }
    [
      entity.url,
      entity.short_url,
      entity.expanded_url,
      entity.expandedUrl,
      entity.unwound_url,
      entity.unwoundUrl,
      entity.replacement,
      entity.original,
    ].forEach(addUrl);
  };

  const facetGroups = [
    payload.facets,
    payload.raw_text && payload.raw_text.facets,
    payload.rawText && payload.rawText.facets,
    payload.note_tweet && payload.note_tweet.facets,
    payload.noteTweet && payload.noteTweet.facets,
  ];
  facetGroups
    .filter(Array.isArray)
    .flat()
    .filter(
      (facet) => facet && String(facet.type || "").toLowerCase() === "media",
    )
    .forEach(addEntityUrls);

  const mediaEntityGroups = [
    payload.entities && payload.entities.media,
    payload.extended_entities && payload.extended_entities.media,
    payload.raw_text &&
      payload.raw_text.entities &&
      payload.raw_text.entities.media,
    payload.rawText &&
      payload.rawText.entities &&
      payload.rawText.entities.media,
    payload.note_tweet &&
      payload.note_tweet.entity_set &&
      payload.note_tweet.entity_set.media,
    payload.noteTweet &&
      payload.noteTweet.entitySet &&
      payload.noteTweet.entitySet.media,
  ];
  mediaEntityGroups.filter(Array.isArray).flat().forEach(addEntityUrls);

  return [...urls];
}

function stripKnownMediaUrls(text, payload, additionalUrls = []) {
  let stripped = String(text || "");
  const urls = [
    ...collectKnownMediaUrls(payload),
    ...(Array.isArray(additionalUrls) ? additionalUrls : []),
  ];

  [...new Set(urls)]
    .sort((left, right) => right.length - left.length)
    .forEach((url) => {
      stripped = stripped.split(url).join("");
    });

  return stripped
    .replace(/(?:https?:\/\/)?pic\.twitter\.com\/[^\s]+/gi, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function pickVxText(payload, additionalMediaUrls = []) {
  const textCandidates = [
    payload && payload.full_text,
    payload && payload.text,
    payload && payload.tweet_text,
    payload && payload.content && payload.content.text,
    payload && payload.raw_text && payload.raw_text.text,
    payload && payload.rawText && payload.rawText.text,
    payload && payload.note_tweet && payload.note_tweet.text,
    payload && payload.noteTweet && payload.noteTweet.text,
  ]
    .filter((value) => typeof value === "string" && value.trim())
    .map((value) =>
      stripKnownMediaUrls(
        expandKnownUrls(
          stripKnownMediaUrls(value, payload, additionalMediaUrls),
          payload,
        ),
        payload,
        additionalMediaUrls,
      ).replace(/\r\n/g, "\n"),
    )
    .filter(Boolean);
  const text = textCandidates.sort(
    (left, right) => Array.from(right).length - Array.from(left).length,
  )[0];

  const articleTitle = pickVxArticleTitle(payload);
  if (!text) {
    return articleTitle ? articleTitle.replace(/\r\n/g, "\n") : "";
  }

  const trimmed = text.trim();
  const isSingleUrl = /^https?:\/\/\S+$/i.test(trimmed);
  const isArticleOrShortUrl =
    /^https?:\/\/(?:www\.)?x\.com\/i\/article\/\d+/i.test(trimmed) ||
    /^https?:\/\/t\.co\/[A-Za-z0-9]+$/i.test(trimmed);
  if (articleTitle && isSingleUrl && isArticleOrShortUrl) {
    return `${articleTitle}\n${trimmed}`;
  }

  return text;
}

function pickVxTweetUrl(payload) {
  return pickFirstNonEmpty([
    payload && payload.tweetURL,
    payload && payload.tweetUrl,
    payload && payload.qrtURL,
    payload && payload.url,
    payload && payload.permalink,
  ]);
}

function pickVxQuotePayload(payload) {
  const candidates = [
    payload && payload.quote,
    payload && payload.quoted_tweet,
    payload && payload.quotedTweet,
    payload && payload.quoted_status,
    payload && payload.quotedStatus,
    payload && payload.quote_tweet,
    payload && payload.quoteTweet,
    payload && payload.qrt,
    payload && payload.qrt_tweet,
    payload && payload.qrtTweet,
  ];

  for (const candidate of candidates) {
    if (candidate && typeof candidate === "object") {
      return candidate;
    }
  }

  return null;
}

function pickReplyParentReference(payload) {
  if (!payload || typeof payload !== "object") {
    return null;
  }

  const candidates = [
    payload.replying_to_status,
    payload.replyingToStatus,
    payload.replyingToID,
    payload.replying_to_status_id,
    payload.replying_to_status_id_str,
    payload.in_reply_to_status_id,
    payload.in_reply_to_status_id_str,
    payload.reply && payload.reply.status,
    payload.reply && payload.reply.id,
    payload.reply && payload.reply.status_id,
  ];

  for (const candidate of candidates) {
    if (!candidate) {
      continue;
    }

    if (typeof candidate === "object") {
      return { payload: candidate };
    }

    const matched = String(candidate).match(/\d{5,}/);
    if (matched) {
      return { id: matched[0] };
    }
  }

  return null;
}

function pickPayloadTweetId(payload) {
  return pickFirstNonEmpty([
    payload && payload.tweetID,
    payload && payload.tweetId,
    payload && payload.id,
    payload && payload.status_id,
    payload && payload.statusId,
    payload && payload.conversationID,
    extractTweetId(pickVxTweetUrl(payload)),
  ]);
}

function scoreTweetPayloadRichness(payload) {
  if (!payload || typeof payload !== "object") {
    return -1;
  }

  let score = 0;
  const imageCount = pickVxImages(payload).length;
  score += imageCount * 100;

  if (
    payload.media &&
    Array.isArray(payload.media.all) &&
    payload.media.all.length
  ) {
    score += 60;
  }

  if (Array.isArray(payload.media_extended) && payload.media_extended.length) {
    score += 45;
  }

  if (Array.isArray(payload.mediaURLs) && payload.mediaURLs.length) {
    score += 35;
  }

  if (Array.isArray(payload.imageURLs) && payload.imageURLs.length) {
    score += 30;
  }

  if (pickVxQuotePayload(payload)) {
    score += 20;
  }

  if (pickVxRetweetedPayload(payload)) {
    score += 20;
  }

  if (pickReplyParentReference(payload)) {
    score += 15;
  }

  if (pickVxText(payload)) {
    score += 5;
  }

  if (pickVxProfileImage(payload)) {
    score += 5;
  }

  return score;
}

function pickReplyContextHandle(payload) {
  if (!payload || typeof payload !== "object") {
    return "";
  }

  const replyingTo = payload.replying_to || payload.replyingTo;
  const replyTarget =
    payload.reply && typeof payload.reply === "object" ? payload.reply : null;
  const repliedUser =
    replyTarget && replyTarget.user && typeof replyTarget.user === "object"
      ? replyTarget.user
      : null;
  const fromReplyingToArray = Array.isArray(replyingTo)
    ? replyingTo[0]
    : replyingTo;

  const rawHandle = pickFirstNonEmpty([
    payload.replying_to_screen_name,
    payload.replyingToScreenName,
    payload.in_reply_to_screen_name,
    payload.inReplyToScreenName,
    payload.replying_to_username,
    payload.replyingToUsername,
    payload.in_reply_to_username,
    payload.inReplyToUsername,
    fromReplyingToArray && fromReplyingToArray.screen_name,
    fromReplyingToArray && fromReplyingToArray.username,
    typeof fromReplyingToArray === "string" ? fromReplyingToArray : "",
    replyTarget && replyTarget.screen_name,
    replyTarget && replyTarget.username,
    repliedUser && repliedUser.screen_name,
    repliedUser && repliedUser.username,
  ]);

  return normalizeHandle(rawHandle, "");
}

async function fetchRawTweetPayload(tweetId, options = {}) {
  const idText = String(tweetId || "").trim();
  const matched = idText.match(/\d+/);
  if (!matched) {
    throw new Error("유효한 트윗 ID가 아닙니다.");
  }

  const endpoints = [
    `https://api.fxtwitter.com/status/${matched[0]}`,
    `https://api.vxtwitter.com/status/${matched[0]}`,
  ];

  const candidates = [];
  let lastError = null;

  for (const endpoint of endpoints) {
    try {
      const response = await fetchWithTimeout(endpoint, {
        headers: { Accept: "application/json" },
        signal: options.signal,
        timeoutMs: options.timeoutMs || 10000,
      });

      if (!response.ok) {
        lastError = new Error(`보조 API 오류 (${response.status})`);
        continue;
      }

      let body = null;
      try {
        body = await response.json();
      } catch (parseError) {
        // 레이트 리밋/차단 시 HTML 안내 페이지가 200으로 돌아오는 경우가 있다.
        lastError = new Error(
          "보조 API가 올바른 응답을 주지 않았습니다. 잠시 후 다시 시도해 주세요.",
        );
        continue;
      }

      const candidate =
        body && typeof body === "object" && body.tweet ? body.tweet : body;
      if (
        candidate &&
        typeof candidate === "object" &&
        (candidate.tweetID || candidate.id)
      ) {
        candidates.push(candidate);
      }
    } catch (error) {
      if (options.signal && options.signal.aborted) {
        throw error;
      }
      lastError = error;
    }
  }

  if (!candidates.length) {
    throw lastError || new Error("보조 API에서 트윗을 찾지 못했습니다.");
  }

  if (candidates.length === 1) {
    return candidates[0];
  }

  const [best, ...rest] = [...candidates].sort(
    (left, right) =>
      scoreTweetPayloadRichness(right) - scoreTweetPayloadRichness(left),
  );

  // The richest payload is selected by media richness, but the candidate APIs
  // expose different engagement metrics: vxtwitter omits bookmarks (and views,
  // quotes) that fxtwitter provides. Backfill those scalar counts from the
  // other candidates so they are not lost when the media-richer payload wins.
  return backfillEngagementCounts(best, rest);
}

const ENGAGEMENT_COUNT_VARIANTS = [
  ["replies", "reply_count", "replyCount"],
  ["retweets", "retweet_count", "retweetCount"],
  ["likes", "favorite_count", "favoriteCount", "favourites"],
  ["bookmarks", "bookmark_count", "bookmarkCount"],
  ["views", "view_count", "viewCount"],
  ["quotes", "quote_count", "quoteCount"],
];

function parseComparableCount(value) {
  if (typeof value === "number") {
    return Number.isFinite(value) && value >= 0 ? value : null;
  }

  const text = String(value || "")
    .trim()
    .replace(/\s+/g, "");
  const matched = text.match(/^([\d,.]+)([kmb]|천|만|억)?$/i);
  if (!matched) {
    return null;
  }

  const amount = Number(matched[1].replace(/,/g, ""));
  const unit = (matched[2] || "").toLowerCase();
  const multiplier =
    {
      k: 1_000,
      천: 1_000,
      만: 10_000,
      m: 1_000_000,
      억: 100_000_000,
      b: 1_000_000_000,
    }[unit] || 1;

  return Number.isFinite(amount) && amount >= 0 ? amount * multiplier : null;
}

function pickLargestCount(payloads, variants) {
  let selected = "";
  let selectedNumber = -1;

  for (const payload of payloads) {
    const value = pickVxCount(payload, variants);
    const comparable = parseComparableCount(value);
    if (comparable != null && comparable > selectedNumber) {
      selected = value;
      selectedNumber = comparable;
    }
  }

  return selected;
}

function backfillEngagementCounts(best, others) {
  if (!best || !others.length) {
    return best;
  }

  const merged = { ...best };
  const knownMediaUrls = [best, ...others].flatMap(collectKnownMediaUrls);

  const richestText = [best, ...others]
    .map((candidate) => pickVxText(candidate, knownMediaUrls))
    .filter(Boolean)
    .sort(
      (left, right) => Array.from(right).length - Array.from(left).length,
    )[0];
  if (richestText && richestText !== pickVxText(merged, knownMediaUrls)) {
    merged.full_text = richestText;
  }

  if (!pickVxQuotePayload(merged)) {
    const quoteDonor = others.find((candidate) =>
      pickVxQuotePayload(candidate),
    );
    if (quoteDonor) {
      merged.quote = pickVxQuotePayload(quoteDonor);
    }
  }

  // The APIs are refreshed independently, so a media-rich response can carry
  // stale engagement numbers. Counts should never jump backwards while we are
  // fetching the same post; keep the largest comparable value from all
  // successful responses and expose it under a canonical top-level key.
  const payloads = [best, ...others];
  for (const variants of ENGAGEMENT_COUNT_VARIANTS) {
    const largest = pickLargestCount(payloads, variants);
    if (largest !== "") {
      merged[variants[0]] = largest;
      continue;
    }

    if (pickVxCount(merged, variants)) {
      continue;
    }
    const donorValue = others
      .map((other) => pickVxCount(other, variants))
      .find(Boolean);
    if (donorValue) {
      merged[variants[0]] = donorValue;
    }
  }
  if (!pickVxVerifiedType(merged)) {
    const donorVerifiedType = others
      .map((candidate) => pickVxVerifiedType(candidate))
      .find(Boolean);
    if (donorVerifiedType) {
      merged.verified_type = donorVerifiedType;
    }
  }
  if (!pickReplyParentReference(merged)) {
    const donorRef = others
      .map((candidate) => pickReplyParentReference(candidate))
      .find(Boolean);
    if (donorRef) {
      if (donorRef.id) {
        merged.replying_to_status = donorRef.id;
      } else if (donorRef.payload) {
        merged.reply = {
          ...(merged.reply && typeof merged.reply === "object"
            ? merged.reply
            : {}),
          status: donorRef.payload,
        };
      }
    }
  }
  if (!pickReplyContextHandle(merged)) {
    const donorHandle = others
      .map((candidate) => pickReplyContextHandle(candidate))
      .find(Boolean);
    if (donorHandle) {
      merged.replying_to = donorHandle.replace(/^@/, "");
    }
  }
  return merged;
}

function normalizeStopAtIds(stopAtIds) {
  const normalized = new Set();
  if (!stopAtIds) {
    return normalized;
  }
  for (const candidate of stopAtIds) {
    const id = extractTweetId(candidate);
    if (id) {
      normalized.add(id);
    }
  }
  return normalized;
}

async function resolveReplyParentPayloadsFromReferences(
  references,
  maxDepth,
  options = {},
) {
  const validReferences = (Array.isArray(references) ? references : []).filter(
    Boolean,
  );
  if (!validReferences.length) {
    return [];
  }

  const depthLimit = Number.isFinite(maxDepth)
    ? Math.max(1, Number(maxDepth))
    : 5;
  const stopAtIds = normalizeStopAtIds(options.stopAtIds);
  const triedFetchIds = new Set();

  for (const startReference of validReferences) {
    const payloads = [];
    const seenPayloadIds = new Set();
    let currentReference = startReference;
    let depth = 0;

    while (currentReference && depth < depthLimit) {
      let currentPayload = null;
      if (
        currentReference.payload &&
        typeof currentReference.payload === "object"
      ) {
        currentPayload = currentReference.payload;
      } else if (currentReference.id) {
        const id = extractTweetId(currentReference.id);
        if (!id || triedFetchIds.has(id) || stopAtIds.has(id)) {
          break;
        }

        triedFetchIds.add(id);
        try {
          currentPayload = await fetchRawTweetPayload(id, options);
        } catch (error) {
          if (options.signal && options.signal.aborted) {
            throw error;
          }
          break;
        }
      }

      if (!currentPayload) {
        break;
      }

      const payloadId = extractTweetId(pickPayloadTweetId(currentPayload));
      if (
        payloadId &&
        (seenPayloadIds.has(payloadId) || stopAtIds.has(payloadId))
      ) {
        break;
      }
      if (payloadId) {
        seenPayloadIds.add(payloadId);
      }

      payloads.push(currentPayload);
      if (typeof options.onProgress === "function") {
        options.onProgress(payloads.length);
      }
      currentReference = pickReplyParentReference(currentPayload);
      depth += 1;
    }

    if (payloads.length) {
      return payloads;
    }
  }

  return [];
}

async function resolveReplyParentPayloads(
  contentPayload,
  fallbackPayload,
  maxDepth,
  options = {},
) {
  return resolveReplyParentPayloadsFromReferences(
    [
      pickReplyParentReference(contentPayload),
      pickReplyParentReference(fallbackPayload),
    ],
    maxDepth,
    options,
  );
}

function normalizeQuoteMeta(payload) {
  if (!payload || typeof payload !== "object") {
    return null;
  }

  const imageUrls = pickVxImages(payload);
  const text = sanitizeFetchedTweetText(pickVxText(payload), {
    stripShortLinks: imageUrls.length > 0,
  });
  const authorName = pickVxName(payload, "");
  const authorHandle = pickVxHandle(payload, "");
  const authorVerifiedType = pickVxVerifiedType(payload);
  const authorProfileImageUrl = pickVxProfileImage(payload);
  const sourceUrl = pickVxTweetUrl(payload);
  const metrics = extractTweetMetrics(payload);

  if (
    !text &&
    !authorName &&
    !authorHandle &&
    !authorProfileImageUrl &&
    !sourceUrl &&
    !imageUrls.length
  ) {
    return null;
  }

  return {
    text,
    authorName,
    authorHandle,
    authorVerifiedType,
    authorProfileImageUrl,
    sourceUrl,
    imageUrls: normalizeMediaItems(imageUrls),
    tweetDate: metrics.tweetDate,
    replyCount: metrics.replyCount,
    retweetCount: metrics.retweetCount,
    likeCount: metrics.likeCount,
    bookmarkCount: metrics.bookmarkCount,
  };
}

function normalizeReplyParentMeta(payload) {
  if (!payload || typeof payload !== "object") {
    return null;
  }

  const mediaMeta = inspectVxMedia(payload);
  const videoUrls = pickVxVideos(payload);
  const normalized = normalizeQuoteMeta(payload);
  if (normalized) {
    const replyText = sanitizeFetchedTweetText(
      stripLeadingReplyMentions(pickVxText(payload)),
      { stripShortLinks: normalized.imageUrls.length > 0 },
    );
    return {
      ...normalized,
      text: replyText,
      translationText: "",
      videoUrls,
      videoThumbnailOnly: mediaMeta.videoThumbnailOnly,
      videoInsertIndex:
        !mediaMeta.videoThumbnailOnly &&
        videoUrls.length > 0 &&
        Number.isInteger(mediaMeta.videoInsertIndex)
          ? mediaMeta.videoInsertIndex
          : null,
      videoThumbnailUrl: mediaMeta.videoThumbnail || "",
    };
  }

  const authorName = pickVxName(payload, "");
  const authorHandle =
    pickReplyContextHandle(payload) || pickVxHandle(payload, "");
  if (!authorName && !authorHandle) {
    return null;
  }

  return {
    text: "",
    translationText: "",
    authorName,
    authorHandle: normalizeHandle(authorHandle, ""),
    authorProfileImageUrl: "",
    sourceUrl: "",
    imageUrls: [],
    tweetDate: "",
    replyCount: "0",
    retweetCount: "0",
    likeCount: "0",
    bookmarkCount: "0",
  };
}

function isImageLikeUrl(url) {
  const value = String(url || "");
  return (
    /\.(jpg|jpeg|png|webp|gif)(\?|$)/i.test(value) ||
    /[?&]format=(jpg|jpeg|png|webp|gif)(&|$)/i.test(value)
  );
}

function inspectVxMedia(payload) {
  if (!payload || typeof payload !== "object") {
    return {
      images: [],
      videoThumbnail: "",
      videoInsertIndex: null,
      videoThumbnailOnly: false,
    };
  }

  const images = [];
  const seenImages = new Set();
  const pushImage = (value) => {
    const url = String(value || "").trim();
    if (!url || seenImages.has(url)) {
      return;
    }
    seenImages.add(url);
    images.push(url);
  };

  let videoThumbnail = "";
  let videoInsertIndex = null;

  const mediaEntries =
    payload.media && Array.isArray(payload.media.all) ? payload.media.all : [];

  if (mediaEntries.length) {
    for (const media of mediaEntries) {
      if (!media) {
        continue;
      }

      const mediaType = String(media.type || "").toLowerCase();
      const mediaUrl = pickFirstNonEmpty([
        media.url,
        media.media_url,
        media.image_url,
      ]);
      const thumbnail = pickFirstNonEmpty([
        media.thumbnail_url,
        media.thumb_url,
      ]);

      if ((mediaType === "photo" || mediaType === "image") && mediaUrl) {
        pushImage(mediaUrl);
        continue;
      }

      if (
        mediaType === "video" ||
        mediaType === "gif" ||
        mediaType === "animated_gif"
      ) {
        if (videoInsertIndex === null) {
          videoInsertIndex = images.length;
        }
        if (!videoThumbnail) {
          videoThumbnail = thumbnail || mediaUrl;
        }
      }
    }
  }

  if (Array.isArray(payload.media_extended)) {
    for (const media of payload.media_extended) {
      if (!media) {
        continue;
      }

      const mediaType = String(media.type || "").toLowerCase();
      if (
        (mediaType === "image" || mediaType === "photo") &&
        (media.url || media.thumbnail_url)
      ) {
        pushImage(media.url || media.thumbnail_url);
        continue;
      }

      if (
        mediaType === "video" ||
        mediaType === "gif" ||
        mediaType === "animated_gif"
      ) {
        if (videoInsertIndex === null) {
          videoInsertIndex = images.length;
        }
        if (!videoThumbnail && media.thumbnail_url) {
          videoThumbnail = media.thumbnail_url;
        }
      }
    }
  }

  if (
    !images.length &&
    Array.isArray(payload.mediaURLs) &&
    payload.mediaURLs.length
  ) {
    payload.mediaURLs.filter((url) => isImageLikeUrl(url)).forEach(pushImage);
  }

  if (
    !images.length &&
    Array.isArray(payload.imageURLs) &&
    payload.imageURLs.length
  ) {
    payload.imageURLs.filter((url) => isImageLikeUrl(url)).forEach(pushImage);
  }

  if (
    !images.length &&
    Array.isArray(payload.photos) &&
    payload.photos.length
  ) {
    for (const media of payload.photos) {
      const mediaUrl = pickFirstNonEmpty([
        media && media.url,
        media && media.media_url,
      ]);
      if (mediaUrl) {
        pushImage(mediaUrl);
      }
    }
  }

  let videoThumbnailOnly = false;
  if (!images.length && videoThumbnail) {
    pushImage(videoThumbnail);
    videoThumbnailOnly = true;
  }

  return {
    images: images.slice(0, MAX_MEDIA_ITEMS),
    videoThumbnail,
    videoInsertIndex:
      !videoThumbnailOnly && images.length > 0 ? videoInsertIndex : null,
    videoThumbnailOnly,
  };
}

function pickVxImages(payload) {
  return inspectVxMedia(payload).images;
}

function isMp4VideoUrl(url) {
  const value = String(url || "").trim();
  return /^https?:\/\//i.test(value) && /\.mp4(?:$|[?#])/i.test(value);
}

function pickBestMp4FromMediaItem(media) {
  if (!media || typeof media !== "object") {
    return "";
  }

  const variantLists = [media.variants, media.formats].filter(Array.isArray);
  const mp4Candidates = [];

  variantLists.flat().forEach((variant) => {
    if (!variant || typeof variant !== "object") {
      return;
    }
    const url = String(variant.url || "").trim();
    const contentType = String(
      variant.content_type || variant.container || "",
    ).toLowerCase();
    if (isMp4VideoUrl(url) || (url && contentType.includes("mp4"))) {
      mp4Candidates.push({
        url,
        bitrate: Number(variant.bitrate) || 0,
      });
    }
  });

  if (mp4Candidates.length) {
    mp4Candidates.sort((a, b) => b.bitrate - a.bitrate);
    return mp4Candidates[0].url;
  }

  const directUrl = pickFirstNonEmpty([media.url, media.video_url]);
  return isMp4VideoUrl(directUrl) ? directUrl : "";
}

function pickVxVideos(payload) {
  if (!payload || typeof payload !== "object") {
    return [];
  }

  const videos = [];
  const mediaGroups = [
    payload.media && payload.media.videos,
    payload.media && payload.media.all,
    payload.media_extended,
  ];

  mediaGroups.filter(Array.isArray).forEach((group) => {
    group.forEach((media) => {
      if (!media || typeof media !== "object") {
        return;
      }
      const mediaType = String(media.type || "").toLowerCase();
      if (
        mediaType === "video" ||
        mediaType === "gif" ||
        mediaType === "animated_gif"
      ) {
        const mp4 = pickBestMp4FromMediaItem(media);
        if (mp4) {
          videos.push(mp4);
        }
      }
    });
  });

  if (!videos.length && Array.isArray(payload.mediaURLs)) {
    payload.mediaURLs.forEach((url) => {
      if (isMp4VideoUrl(url)) {
        videos.push(String(url).trim());
      }
    });
  }

  return [...new Set(videos)].slice(0, MAX_MEDIA_ITEMS);
}

function normalizeUniqueReplyParents(replyParentPayloads) {
  const replyParents = [];
  const seenReplyKeys = new Set();
  (Array.isArray(replyParentPayloads) ? replyParentPayloads : [])
    .map(normalizeReplyParentMeta)
    .filter(Boolean)
    .forEach((meta) => {
      const key = [
        normalizeHandle(meta.authorHandle, ""),
        String(meta.authorName || "").trim(),
        String(meta.text || "").trim(),
        String(meta.sourceUrl || "").trim(),
      ].join("|");
      if (seenReplyKeys.has(key)) {
        return;
      }
      seenReplyKeys.add(key);
      replyParents.push(meta);
    });
  return replyParents;
}

export async function fetchReplyParentsFromVx(parentTweetId, options = {}) {
  const startId = extractTweetId(parentTweetId);
  if (!startId) {
    return [];
  }

  const maxDepth =
    options.maxDepth === undefined ? MAX_REPLY_PARENTS : options.maxDepth;
  const replyParentPayloads = await resolveReplyParentPayloadsFromReferences(
    [{ id: startId }],
    maxDepth,
    options,
  );
  return normalizeUniqueReplyParents(replyParentPayloads);
}

export async function fetchTweetFromVx(tweetId, options = {}) {
  const payload = await fetchRawTweetPayload(tweetId, options);

  const retweetedPayload = pickVxRetweetedPayload(payload);
  const contentPayload = retweetedPayload || payload;
  const quotePayload =
    pickVxQuotePayload(contentPayload) || pickVxQuotePayload(payload);
  const currentTweetId =
    extractTweetId(pickPayloadTweetId(contentPayload)) ||
    extractTweetId(pickPayloadTweetId(payload)) ||
    extractTweetId(tweetId);
  const replyParentRef =
    pickReplyParentReference(contentPayload) ||
    pickReplyParentReference(payload);
  const rawReplyParentId = replyParentRef
    ? replyParentRef.id
      ? extractTweetId(replyParentRef.id)
      : extractTweetId(pickPayloadTweetId(replyParentRef.payload))
    : "";
  const replyParentId =
    rawReplyParentId && rawReplyParentId !== currentTweetId
      ? rawReplyParentId
      : "";
  const replyParentHandle = replyParentId
    ? pickReplyContextHandle(contentPayload) || pickReplyContextHandle(payload)
    : "";
  const replyParentPayloads =
    options.includeReplyParents === false
      ? []
      : await resolveReplyParentPayloads(
          contentPayload,
          payload,
          MAX_REPLY_PARENTS,
          options,
        );
  const retweeterName = pickVxName(payload, "X User");
  const retweeterHandle = pickVxHandle(payload, "@x");
  const retweeterProfileImageUrl = pickVxProfileImage(payload);

  let tweetText = pickVxText(contentPayload) || pickVxText(payload);
  const retweetTextMatch = tweetText.match(
    /^RT\s+@([A-Za-z0-9_]{1,15}):\s*([\s\S]*)$/,
  );
  if (retweetTextMatch) {
    tweetText = retweetTextMatch[2] || tweetText;
  }
  const mediaFromContent = inspectVxMedia(contentPayload);
  const mediaFromPayload = inspectVxMedia(payload);
  const imageUrlsFromContent = mediaFromContent.images;
  const imageUrlsFromPayload = mediaFromPayload.images;
  tweetText = sanitizeFetchedTweetText(tweetText, {
    stripShortLinks:
      imageUrlsFromContent.length > 0 || imageUrlsFromPayload.length > 0,
  });
  const replyCountRaw =
    pickVxCount(contentPayload, ["replies", "reply_count", "replyCount"]) ||
    pickVxCount(payload, ["replies", "reply_count", "replyCount"]);
  const retweetCountRaw =
    pickVxCount(contentPayload, [
      "retweets",
      "retweet_count",
      "retweetCount",
    ]) || pickVxCount(payload, ["retweets", "retweet_count", "retweetCount"]);
  const quoteCountRaw =
    pickVxCount(contentPayload, ["quotes", "quote_count", "quoteCount"]) ||
    pickVxCount(payload, ["quotes", "quote_count", "quoteCount"]);
  const likeCountRaw =
    pickVxCount(contentPayload, [
      "likes",
      "favorite_count",
      "favoriteCount",
      "favourites",
    ]) ||
    pickVxCount(payload, [
      "likes",
      "favorite_count",
      "favoriteCount",
      "favourites",
    ]);
  const bookmarkCountRaw =
    pickVxCount(contentPayload, [
      "bookmarks",
      "bookmark_count",
      "bookmarkCount",
    ]) ||
    pickVxCount(payload, ["bookmarks", "bookmark_count", "bookmarkCount"]);
  const sourceUrl =
    pickVxTweetUrl(contentPayload) ||
    pickFirstNonEmpty([
      payload.retweetURL,
      payload.retweetUrl,
      pickVxTweetUrl(payload),
    ]) ||
    `https://x.com/i/status/${tweetId}`;

  const replyParents = normalizeUniqueReplyParents(replyParentPayloads);

  const resolvedMedia = imageUrlsFromContent.length
    ? mediaFromContent
    : mediaFromPayload;
  const resolvedImageUrls = resolvedMedia.images;
  const videoUrlsFromContent = pickVxVideos(contentPayload);
  const videoUrlsFromPayload = pickVxVideos(payload);
  const quoteVideoUrls = pickVxVideos(quotePayload);
  const resolvedVideoUrls = [
    ...new Set([
      ...(videoUrlsFromContent.length
        ? videoUrlsFromContent
        : videoUrlsFromPayload),
      ...quoteVideoUrls,
    ]),
  ];
  const hasOwnVideo =
    videoUrlsFromContent.length > 0 || videoUrlsFromPayload.length > 0;
  const resolvedVideoInsertIndex =
    !resolvedMedia.videoThumbnailOnly &&
    hasOwnVideo &&
    Number.isInteger(resolvedMedia.videoInsertIndex)
      ? resolvedMedia.videoInsertIndex
      : null;
  const resolvedTweetText = replyParents.length
    ? sanitizeFetchedTweetText(stripLeadingReplyMentions(tweetText), {
        stripShortLinks: resolvedImageUrls.length > 0,
      })
    : tweetText;

  return {
    sourceUrl,
    authorName: pickVxName(contentPayload, retweeterName),
    authorHandle: pickVxHandle(contentPayload, retweeterHandle),
    authorVerifiedType:
      pickVxVerifiedType(contentPayload) || pickVxVerifiedType(payload),
    // 리트윗이면 원문 작성 시각을 우선한다. RT 시각은 원문이 없을 때만 쓴다.
    tweetDate: formatDateLabel(
      pickVxRawDate(contentPayload) || pickVxRawDate(payload),
    ),
    tweetText: resolvedTweetText,
    profileImageUrl:
      pickVxProfileImage(contentPayload) || retweeterProfileImageUrl,
    imageUrls: resolvedImageUrls,
    videoUrls: resolvedVideoUrls,
    videoThumbnailOnly: resolvedMedia.videoThumbnailOnly,
    videoInsertIndex: resolvedVideoInsertIndex,
    videoThumbnailUrl:
      resolvedMedia.videoThumbnail || mediaFromPayload.videoThumbnail || "",
    replyCount: formatCountLabel(replyCountRaw),
    retweetCount: formatCountLabel(
      combineRepostCounts(retweetCountRaw, quoteCountRaw),
    ),
    likeCount: formatCountLabel(likeCountRaw),
    bookmarkCount: formatCountLabel(bookmarkCountRaw),
    quote: normalizeQuoteMeta(quotePayload),
    replyParents,
    replyParentId,
    replyParentHandle,
  };
}
