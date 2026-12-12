import { normalizeVerifiedType } from "../domain/tweet-model.js?v=verified-badge-20261213";

const SVG_NS = "http://www.w3.org/2000/svg";
const VERIFIED_SEAL_PATH =
  "M22.25 12c0-1.43-.88-2.67-2.19-3.34.46-1.39.2-2.9-.81-3.91s-2.52-1.27-3.91-.81c-.66-1.31-1.91-2.19-3.34-2.19s-2.67.88-3.33 2.19c-1.4-.46-2.91-.2-3.92.81s-1.26 2.52-.8 3.91c-1.31.67-2.2 1.91-2.2 3.34s.89 2.67 2.2 3.34c-.46 1.39-.21 2.9.8 3.91s2.52 1.26 3.91.81c.67 1.31 1.91 2.19 3.34 2.19s2.68-.88 3.34-2.19c1.39.45 2.9.2 3.91-.81s1.27-2.52.81-3.91c1.31-.67 2.19-1.91 2.19-3.34z";
const VERIFIED_CHECK_PATH =
  "M10.54 16.2L6.8 12.46l1.41-1.42 2.26 2.26 4.8-5.23 1.47 1.36-6.2 6.77z";

export const VERIFIED_BADGE_META = {
  blue: { fill: "#1d9bf0", check: "#ffffff", label: "인증 계정" },
  gold: { fill: "#e2a817", check: "#ffffff", label: "공식 조직 계정" },
  gray: { fill: "#829aab", check: "#ffffff", label: "정부·기관 계정" },
};

export function createVerifiedBadgeElement(
  verifiedType,
  className = "verified-badge",
) {
  const type = normalizeVerifiedType(verifiedType);
  if (!type) {
    return null;
  }

  const meta = VERIFIED_BADGE_META[type];
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", className);
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", meta.label);
  svg.dataset.verifiedType = type;

  const seal = document.createElementNS(SVG_NS, "path");
  seal.setAttribute("d", VERIFIED_SEAL_PATH);
  seal.setAttribute("fill", meta.fill);

  const check = document.createElementNS(SVG_NS, "path");
  check.setAttribute("d", VERIFIED_CHECK_PATH);
  check.setAttribute("fill", meta.check);

  svg.append(seal, check);
  return svg;
}

export function renderVerifiedBadgeHtml(verifiedType, size = 17) {
  const type = normalizeVerifiedType(verifiedType);
  if (!type) {
    return "";
  }

  const meta = VERIFIED_BADGE_META[type];
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" role="img" aria-label="${meta.label}" style="display:inline-block;vertical-align:-2px;flex-shrink:0;"><path d="${VERIFIED_SEAL_PATH}" fill="${meta.fill}"></path><path d="${VERIFIED_CHECK_PATH}" fill="${meta.check}"></path></svg>`;
}
