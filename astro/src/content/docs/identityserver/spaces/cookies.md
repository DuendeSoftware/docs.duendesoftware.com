---
title: "Cookies In Spaces"
description: "How IdentityServer scopes its cookies to a space's path, how to customize the session cookie, and what to know about the __Host- prefix and existing cookies."
date: 2026-12-04
sidebar:
  label: "Cookies In Spaces"
  order: 17
---

In a path-based space, IdentityServer sets the `Path` of its cookies to that space's path. For this to work, call
`UseSpaceResolution()` before `UseIdentityServer()`. Don't use a `__Host-` name for the cookies IdentityServer wraps,
because that prefix requires `Path=/` (see [Using the __Host- Prefix](#using-the-__host--prefix)).

The cookie `Path` is IdentityServer's base path on each request, which is the hosting `PathBase` plus the matched space
path. For a space at `/space-a` hosted under `/host`, the path is `/host/space-a`. Spaces matched by origin only have no
space path, so their cookies use the hosting `PathBase`, or `/` when it is empty.

`UseIdentityServer()` records the request's `PathBase` as the base path, and `UseSpaceResolution()` is what adds the
matched space path to `PathBase`. If space resolution runs after `UseIdentityServer()`, or not at all, the cookie path
is only the hosting `PathBase`, or `/` when it is empty.

## Why Cookies Are Scoped to the Path

Path-based spaces share one host name. If their cookies used `Path=/`, the browser would send each space's cookies to
every other space on that host, and all spaces would share a single session cookie. Signing in to space B would replace
the session cookie of space A. With `PartitionDataProtection` set to `false` and a self-contained session cookie, space
B could also accept the cookie from space A. With server-side sessions, the session is stored per space, so space B
can't find a session created in space A. Scoping the cookies to the space path gives each space its own cookies, so the
browser doesn't send one space's session to another space and one space's sign-in doesn't replace another's.

The same reasoning applies when you host IdentityServer under a `PathBase` without Spaces. Hosting under a path usually
means other applications share the host name. Scoping IdentityServer's cookies to its base path keeps browsers from
sending them to those applications, and avoids accidental collisions with cookies of the same name.

Path scoping isn't a security boundary. Any application on the same host can set a cookie with the same name and path,
and cookies scoped to a parent path are also sent to nested paths. Don't host untrusted applications on the same host
name as IdentityServer.

## Cookies Scoped to the Space Path

IdentityServer sets the space path on these cookies:

* The session cookie. It uses the `idsrv` scheme by default. If you set
  `IdentityServerOptions.Authentication.CookieAuthenticationScheme`, or rely on the default authenticate or default
  scheme, that scheme's cookie is used instead, for example ASP.NET Core Identity's `Identity.Application`.
* The `idsrv.external` cookie for external authentication.
* The temporary message cookies that carry state between pages, such as consent.
* The check-session cookie, `idsrv.session` by default.

The check-session cookie is only issued when `Endpoints.EnableCheckSessionEndpoint` is enabled. Its name comes from
`Authentication.CheckSessionCookieName`, and it keeps using `Domain` and `SameSite` from
`Authentication.CheckSessionCookieDomain` and `Authentication.CheckSessionCookieSameSiteMode`.

Your other application cookies, and the correlation and nonce cookies of external handlers such as OpenID Connect, are
not changed.

## Customizing the Session Cookie

For the session cookie, the `idsrv.external` cookie and the cookie of the configured scheme, IdentityServer replaces
`options.Cookie` on the cookie authentication options with a wrapper around your `CookieBuilder`. The wrapper passes
`Name`, `Domain`, `SameSite`, `HttpOnly`, `Secure` and your other settings through and replaces only `Path`. A `Path`
you set on `options.Cookie` is ignored for these cookies. Cookie extensions you add to the wrapper are copied into the
cookie it builds.

If your code assigns a new `CookieBuilder` to `options.Cookie` after IdentityServer has wrapped it, the new builder
isn't wrapped. IdentityServer then doesn't set the space path on that cookie.

## Using the __Host- Prefix

:::caution[Don't use the __Host- cookie name prefix with a non-root cookie path]
The `__Host-` prefix requires the cookie path to be `/`. IdentityServer checks the name of the session cookie, the
`idsrv.external` cookie and the cookie of the configured scheme. If the name starts with `__Host-` and the resolved
path for the request isn't `/`, IdentityServer throws an `InvalidOperationException` before it issues the cookie.
:::

You get this exception in any path-based space, because the cookie path is the space path. You also get it when the
hosting `PathBase` isn't empty, for example when IdentityServer runs under `/host`. That applies to origin-only spaces
and to apps that don't use Spaces at all. The message starts with:

```text
Cookie '<name>' uses the '__Host-' prefix, which requires the cookie path to be '/', but the resolved IdentityServer cookie path is '<path>'.
```

Use the `__Secure-` prefix instead. It still enforces `Secure` but permits non-root paths.

IdentityServer doesn't run this check for the check-session cookie or the message cookies. They get the same path as
the other cookies.

## Existing Cookies

IdentityServer doesn't migrate or remove existing cookies. Cookies issued with `Path=/` before IdentityServer scoped
cookies to the base path stay in the browser until they expire. Browsers still send them to every path, and they can
exist next to a new cookie with the same name. Changing the path alone doesn't end existing sessions. In a named space
with data protection partitioning enabled, an older cookie can't be read, so the user signs in again. Otherwise, the
older cookie can still be accepted. If existing sessions must end, end them explicitly, for example by changing the
session cookie name.
