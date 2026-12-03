// Duende adapter for starlight-pr-review (dev only; see README "Reviewing Pull Requests in the Browser").
// Server-side hooks run in the Astro config; browser hooks live in ./pr-review-client.ts.
import { execFileSync } from "node:child_process";

const DOCS_REPO = "DuendeSoftware/docs.duendesoftware.com";
const PROBE_TIMEOUT_MS = 3_000;
const PROBE_TTL_MS = 60_000;

// `label: "Server-Side Sessions"` / `label: 'Advanced'` / `label: Advanced` in a folder's _meta.yml.
const META_LABEL = /^label:[ \t]*(?:"([^"\n]*)"|'([^'\n]*)'|([^#\n]*?))[ \t]*(?:#.*)?$/m;

export function metaLabel(yaml) {
  const m = yaml?.match(META_LABEL);
  const value = m && (m[1] ?? m[2] ?? m[3]);
  return value?.trim() || undefined;
}

// PR deploys live at docs-<pr>.duende-internal.com, reachable only over Tailscale and only for PRs that have one.
// Show the link only when the deploy answers from this machine. `previewUrl` is synchronous, so the first check per
// PR probes in a short-lived child process (bounded by PROBE_TIMEOUT_MS); later calls return the cached answer at once
// and refresh it in the background when it is older than PROBE_TTL_MS (a deploy that comes up shows within a minute).
const previewHost = (pr) => `https://docs-${pr}.duende-internal.com/`;
const probeCache = new Map();

const isUp = (status) => (status >= 200 && status < 400) || status === 401 || status === 403 || status === 405;

// Runs in a child `node`; the URL is passed as an argument, never interpolated into code.
const PROBE_SCRIPT = `fetch(process.argv[1], { method: "HEAD", redirect: "follow", signal: AbortSignal.timeout(${PROBE_TIMEOUT_MS}) })
  .then((r) => process.exit((${isUp})(r.status) ? 0 : 1), () => process.exit(1));`;

function probeSync(url) {
  try {
    execFileSync(process.execPath, ["-e", PROBE_SCRIPT, url], { stdio: "ignore", timeout: PROBE_TIMEOUT_MS + 1_000 });
    return true;
  } catch {
    return false; // not on Tailscale, no deploy for this PR, or a timeout: no preview link
  }
}

async function probe(url) {
  try {
    const r = await fetch(url, { method: "HEAD", redirect: "follow", signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
    return isUp(r.status);
  } catch {
    return false;
  }
}

function previewIsUp(pr) {
  if (!Number.isInteger(pr) || pr <= 0) return false;
  // PR numbers only map to deploys for the org repo (a fork's PR #12 is not docs-12).
  const repo = process.env.PR_REVIEW_REPO;
  if (repo && repo.toLowerCase() !== DOCS_REPO.toLowerCase()) return false;
  const url = previewHost(pr);
  const hit = probeCache.get(pr);
  if (!hit) {
    const value = probeSync(url);
    probeCache.set(pr, { value, at: Date.now(), refreshing: false });
    return value;
  }
  if (Date.now() - hit.at > PROBE_TTL_MS && !hit.refreshing) {
    hit.refreshing = true;
    probe(url).then((value) => probeCache.set(pr, { value, at: Date.now(), refreshing: false }));
  }
  return hit.value;
}

/** @type {import("starlight-pr-review").PrReviewAdapter} */
export const duendePrReviewAdapter = {
  // Used when a folder has no _meta.yml label and no sidebar group (e.g. the product roots).
  labelCasing: {
    accesstokenmanagement: "Access Token Management",
    bff: "BFF",
    identitymodel: "IdentityModel",
    "identitymodel-oidcclient": "IdentityModel.OidcClient",
    identityserver: "IdentityServer",
    ai: "AI",
    apis: "APIs",
    saml: "SAML",
    ui: "UI",
  },
  // Same label as the sidebar: the folder's _meta.yml at the PR head, else the sidebar topic, else the casing above.
  async sectionLabel({ folder, readFile, sidebarLabel }) {
    return metaLabel(await readFile(`${folder}/_meta.yml`)) ?? sidebarLabel;
  },
  previewUrl({ pr, path, anchor }) {
    if (!previewIsUp(pr)) return undefined;
    return `${previewHost(pr)}${path}${anchor ? `#${anchor}` : ""}`;
  },
  client: "./src/plugins/pr-review-client.ts",
};
