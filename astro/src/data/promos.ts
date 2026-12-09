export const SITE = 'https://duendesoftware.com';

export type PromoMedium = 'sidebar' | 'menu' | 'inline' | 'nav' | 'footer';

export function buildMarketingUrl(
	path: string,
	opts: { medium: PromoMedium; campaign: string; content?: string },
): string {
	const url = new URL(path, SITE);
	url.searchParams.set('utm_source', 'docs');
	url.searchParams.set('utm_medium', opts.medium);
	url.searchParams.set('utm_campaign', opts.campaign);
	if (opts.content) url.searchParams.set('utm_content', opts.content);
	return url.toString();
}

export const PROMO_KEYS = [
	'pricing',
	'contact-sales',
	'identityserver',
	'community-edition',
	'open-source',
	'bff',
	'user-management',
	'saml',
	'multi-tenancy',
	'key-management',
	'fapi',
	'ai',
	'redistribution',
] as const;

export type PromoKey = (typeof PROMO_KEYS)[number];

export interface Promo {
	heading: string;
	body: string;
	cta: string;
	path: string;
}

// TODO(marketing): review copy
export const promos: Record<PromoKey, Promo> = {
	pricing: {
		heading: 'Ready for production?',
		body: 'Compare IdentityServer licensing options and find the right fit for your team.',
		cta: 'View Pricing',
		path: '/pricing',
	},
	'contact-sales': {
		heading: 'Talk to our team',
		body: "Questions about licensing, upgrades, or your architecture? We're happy to help.",
		cta: 'Contact Sales',
		path: '/contact/sales',
	},
	identityserver: {
		heading: 'Duende IdentityServer',
		body: 'A flexible, standards-based OpenID Connect and OAuth framework for ASP.NET Core.',
		cta: 'Explore IdentityServer',
		path: '/products/identityserver',
	},
	'community-edition': {
		heading: 'Getting started on a budget?',
		body: 'See whether the IdentityServer Community Edition fits your organization.',
		cta: 'Check Eligibility',
		path: '/products/communityedition',
	},
	'open-source': {
		heading: 'From the IdentityServer team',
		body: 'These open-source libraries are maintained by the people behind Duende IdentityServer.',
		cta: 'See Open Source',
		path: '/products/opensource',
	},
	bff: {
		heading: 'Secure your SPA',
		body: 'Keep tokens out of the browser with the Duende BFF security framework.',
		cta: 'Learn About BFF',
		path: '/products/capabilities/backend-for-frontend',
	},
	'user-management': {
		heading: 'User management, simplified',
		body: 'Passwordless sign-in, passkeys, and user lifecycle for your identity platform.',
		cta: 'Explore Features',
		path: '/products/capabilities/user-management',
	},
	saml: {
		heading: 'Need SAML 2.0?',
		body: 'Support SAML service providers alongside OpenID Connect clients.',
		cta: 'Explore SAML',
		path: '/products/capabilities/saml',
	},
	'multi-tenancy': {
		heading: 'Serve many tenants',
		body: 'Run multi-tenant identity from a single deployment.',
		cta: 'Explore Multi-Tenancy',
		path: '/products/capabilities/multi-tenancy',
	},
	'key-management': {
		heading: 'Hands-off key rotation',
		body: 'Keep signing keys fresh without manual rotation work.',
		cta: 'Learn More',
		path: '/products/capabilities/automatic-key-management',
	},
	fapi: {
		heading: 'High-security APIs',
		body: 'Protect sensitive APIs with modern, standards-based security profiles.',
		cta: 'Learn More',
		path: '/products/capabilities/financial-grade-security-conformance',
	},
	ai: {
		heading: 'Identity for AI agents',
		body: 'Secure agentic and MCP workloads with standards-based OAuth.',
		cta: 'Learn More',
		path: '/products/capabilities/ai',
	},
	redistribution: {
		heading: 'Shipping identity in your product?',
		body: 'Explore licensing options for ISVs and OEMs.',
		cta: 'View Options',
		path: '/pricing/redistribution',
	},
};

export const sectionPromos: Record<string, PromoKey> = {
	identityserver: 'identityserver',
	bff: 'bff',
	accesstokenmanagement: 'open-source',
	identitymodel: 'open-source',
	'identitymodel-oidcclient': 'open-source',
	introspection: 'open-source',
	runtime: 'pricing',
	general: 'pricing',
};

export const fallbackPromo: PromoKey = 'pricing';

export function resolvePromo(
	filePath: string | undefined,
	override: PromoKey | false | undefined,
): { key: PromoKey; promo: Promo; section: string } | null {
	if (override === false) return null;
	const normalized = (filePath ?? '').replace(/\\/g, '/');
	const m = normalized.match(/content\/docs\/([^/]+)/);
	const section = m ? m[1] : 'general';
	const key: PromoKey = override ?? sectionPromos[section] ?? fallbackPromo;
	return { key, promo: promos[key], section };
}
