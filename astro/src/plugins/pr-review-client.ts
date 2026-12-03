// Duende client adapter for starlight-pr-review (dev only). Teaches the review drawer about two kinds of hidden content:
// * `<Version>` blocks (`.dv-version`), hidden by the version selector (VersionSelector.astro) when out of range.
// * Starlight `<Tabs>` panels. A site adapter replaces the package defaults hook by hook, so tabs are handled here too.
import type { ClientAdapter } from "starlight-pr-review";

const TABPANEL = '[role="tabpanel"]';
const VERSION = ".dv-version";

const isHiddenTabPanel = (el: Element) =>
  el.matches(TABPANEL) && el.hasAttribute("hidden") && !!el.parentElement?.closest("starlight-tabs");

const isHiddenVersion = (el: Element) => el.matches(VERSION) && el.hasAttribute("hidden");

/** The block's own accessible label ("IdentityServer 8.0 and later"), rendered as screen-reader text by Version.astro. */
function versionLabel(el: Element): string {
  const text = el
    .querySelector(":scope > .dv-version-label > .sl-sr-only, :scope > .sl-sr-only")
    ?.textContent?.replace(/[\s:]+$/, "")
    .replace(/\s+/g, " ")
    .trim();
  if (text) return `In ${text}`;
  const { since, until } = (el as HTMLElement).dataset;
  return since ? `In version ${since}+` : until ? `Before version ${until}` : "In another version";
}

function tabLabel(el: Element): string {
  const id = el.getAttribute("aria-labelledby");
  const tab = id ? el.ownerDocument.getElementById(id) : null;
  const name = tab?.textContent?.replace(/\s+/g, " ").trim();
  return name ? `In tab ${name}` : "In another tab";
}

const compare = (a: string, b: string) => {
  const [aMajor, aMinor] = a.split(".").map(Number);
  const [bMajor, bMinor] = b.split(".").map(Number);
  return aMajor - bMajor || aMinor - bMinor;
};
const inRange = (v: string, { since, until }: DOMStringMap) =>
  (!since || compare(v, since) >= 0) && (!until || compare(v, until) < 0);

/** Pick the version that shows every hidden `<Version>` block around `el`, preferring stable releases (newest first). */
function revealVersion(el: Element) {
  const chip = document.querySelector<HTMLSelectElement>("select.dv-chip");
  if (!chip) return;
  const blocks: HTMLElement[] = [];
  for (let p: Element | null = el; p; p = p.parentElement) if (p.matches(VERSION)) blocks.push(p as HTMLElement);
  if (!blocks.some((b) => b.hidden)) return;
  const options = [...chip.options];
  const fits = options.filter((o) => blocks.every((b) => inRange(o.value, b.dataset)));
  const pick = fits.find((o) => !/\(preview\)/.test(o.text)) ?? fits[0];
  if (!pick || pick.value === chip.value) return;
  chip.value = pick.value;
  // VersionSelector applies the selection synchronously in its change handler, as the drawer requires.
  chip.dispatchEvent(new Event("change", { bubbles: true }));
}

function revealTab(el: Element) {
  for (let p: Element | null = el; p; p = p.parentElement) {
    if (!isHiddenTabPanel(p)) continue;
    const id = p.getAttribute("aria-labelledby");
    const tab = id ? p.ownerDocument.getElementById(id) : null;
    if (tab instanceof HTMLElement) tab.click();
  }
}

const adapter: ClientAdapter = {
  hiddenVariantLabel(el) {
    if (isHiddenVersion(el)) return versionLabel(el);
    if (isHiddenTabPanel(el)) return tabLabel(el);
    return undefined;
  },
  observeVariantChanges(onChange) {
    // Covers the version selector (initial apply, chip changes, Back/Forward) and tab clicks, including synced tabs.
    const mo = new MutationObserver((records) => {
      if (
        records.some(
          (r) =>
            r.target instanceof Element &&
            (r.target.matches(VERSION) || (r.target.matches(TABPANEL) && !!r.target.closest("starlight-tabs"))),
        )
      )
        onChange();
    });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["hidden"], subtree: true });
    return () => mo.disconnect();
  },
  revealHiddenVariant(el) {
    // Version first: a tab can only be shown once the version block around it is visible.
    revealVersion(el);
    revealTab(el);
  },
};

export default adapter;
