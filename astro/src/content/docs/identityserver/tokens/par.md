---
title: Pushed Authorization Requests
description: "Learn how Pushed Authorization Requests (PAR) in IdentityServer enhance OAuth security by moving request parameters to a secure back-channel call."
sidebar:
  label: Pushed Authorization Requests
  order: 175
redirect_from:
  - /identityserver/v5/tokens/par/
  - /identityserver/v6/tokens/par/
  - /identityserver/v7/tokens/par/
versions:
  since: "7.0"
---

Pushed Authorization Requests (PAR) is a relatively new [OAuth standard](https://datatracker.ietf.org/doc/html/rfc9126)
that improves the security of OAuth and OIDC flows by moving authorization parameters from the front channel to the back
channel (that is, from redirect URLs in the browser to direct machine to machine http calls on the back end).

This prevents an attacker in the browser from

- seeing authorization parameters (which could leak PII) and from
- tampering with those parameters (e.g., the attacker could change the scope of access being requested).

Pushing the authorization parameters also keeps request URLs short. Authorize parameters might get very long when using
more complex OAuth and OIDC features, and URLs that are long cause issues in many browsers and networking
infrastructure.

PAR is also a safer alternative to [passing request JWTs by reference](/identityserver/tokens/jar.mdx#passing-request-jwts-by-reference)
using the `request_uri` parameter, because IdentityServer does not need to fetch the request from a URL provided by the
client.

The use of PAR is encouraged by the [FAPI working group](https://openid.net/wg/fapi/) within the OpenID Foundation. For
example, [the FAPI2.0 Security Profile](https://openid.bitbucket.io/fapi/fapi-2_0-security-profile.html) requires the
use of PAR. This security profile is used by many of the groups working on open banking (primarily in Europe), in health
care, and in other industries with high security requirements.

## Licensing

:::note
This feature is part of the [Duende IdentityServer Business (legacy), Enterprise (legacy), Lite, Standard, Advanced, and Custom Edition](https://duendesoftware.com/products/identityserver).
:::

In the Duende IdentityServer Starter (legacy) edition, PAR requests will not be processed and instead log errors. 
If you have a starter edition license, you should disable the `EnablePushedAuthorizationEndpoint` flag so that discovery 
indicates that your IdentityServer does not support PAR:

```csharp
// Program.cs
builder.Services.AddIdentityServer(options =>
{
    options.Endpoints.EnablePushedAuthorizationEndpoint = false;
})
```

## Client Usage

Using PAR is similar to other flows that use the authorization endpoint, but it adds an initial back-channel request to
a new protocol endpoint for pushed authorization requests. This endpoint requires client authentication and accepts
POSTed form-urlencoded data containing all the same parameters that are accepted at the authorize endpoint.

If you authenticate with a JWT client assertion (`private_key_jwt`), use the authorization server's issuer identifier
as the only audience, as [RFC 10070](https://www.rfc-editor.org/rfc/rfc10070.html) requires. Don't use the PAR endpoint
URL. Set the `typ` header to `client-authentication+jwt` as well. IdentityServer still accepts the PAR endpoint URL as the
audience until strict validation applies. See [Strict Audience Validation](/identityserver/tokens/client-authentication.mdx#strict-audience-validation).

The result of the PAR request is JSON containing an identifier (the `request_uri` property) and expiration information (
the `expires_in` property). Clients then send that identifier to the authorize endpoint instead of the parameters that
were just pushed. From there, the OAuth or OIDC flow continues as normal. For example, in the authorization code flow,
the user will be redirected to log in and other UI pages as necessary before being redirected back to the client with an
authorization code which the client subsequently exchanges for tokens.

If you're building an ASP.NET Core application using .NET 9 or higher, using PAR is very straightforward:

```csharp {13-15}
// Program.cs
builder.Services
    .AddAuthentication(options =>
    {
        options.DefaultScheme = CookieAuthenticationDefaults.AuthenticationScheme;
        options.DefaultChallengeScheme = OpenIdConnectDefaults.AuthenticationScheme;
    })
    .AddCookie()
    .AddOpenIdConnect(OpenIdConnectDefaults.AuthenticationScheme, oidcOptions =>
    {
        // Your authority, client ID, ... configuration goes here.

        // By default, PushedAuthorizationBehavior is set to PushedAuthorizationBehavior.UseIfAvailable.
        // You can also require using PAR:
        oidcOptions.PushedAuthorizationBehavior = PushedAuthorizationBehavior.Require;
    });
```

.NET 8 does not have built-in support for PAR. If you're using .NET 8, we have a sample of how to implement this flow
available [here](/identityserver/samples/basics.mdx#mvc-client-with-pushed-authorization-requests).

## Data Store

Pushed authorization requests are stored in the `IPushedAuthorizationRequestStore`, which includes methods to store,
retrieve, and consume pushed requests. Pushed requests that are not used are removed by the token cleanup job.

## Configuration

- `IdentityServerOptions` now includes the `PushedAuthorization` property to configure PAR.
    - `PushedAuthorizationOptions.Required` causes PAR to be required globally. This defaults to `false`.
    - `PushedAuthorizationOptions.Lifetime` controls the lifetime of pushed authorization requests. The pushed
      authorization request's lifetime begins when the request to the PAR endpoint is received, and is validated until
      the authorize endpoint returns a response to the client application. Note that user interaction, such as entering
      credentials or granting consent, may need to occur before the authorize endpoint can do so. Setting the lifetime
      too low will likely cause login failures for interactive users, if pushed authorization requests expire before
      those users complete authentication. Some security profiles, such as the FAPI 2.0 Security Profile recommend an
      expiration within 10 minutes to prevent attackers from pre-generating requests. To balance these constraints, this
      lifetime defaults to 10 minutes.
    - `PushedAuthorizationOptions.AllowUnregisteredPushedRedirectUris` controls whether clients may use redirect uris
      that were not previously registered. This is a relaxation of security guidance that is specifically allowed by the
      PAR specification because the pushed authorization requests are authenticated. It defaults to `false`.
- The `Client` configuration object now includes two new properties to configure PAR on a per-client basis.
    - `Client.RequirePushedAuthorization` controls if this client requires PAR. PAR is required if either the global
      configuration is enabled or if the client's flag is enabled (this can't be used to opt out of the global
      configuration). This defaults to `false`, which means the global configuration will be used.
    - `Client.PushedAuthorizationLifetime` controls the lifetime of pushed authorization requests for a client. If this
      lifetime is set, it takes precedence over the global configuration. This defaults to `null`, which means the
      global configuration is used.
- The `EndpointOptions` now includes a new flag to enable or disable the PAR endpoint:
  `EnablePushedAuthorizationEndpoint`, which defaults to `true`.
