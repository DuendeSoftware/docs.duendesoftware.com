---
title: "Refresh Token Service"
description: "Reference for the IRefreshTokenService interface, handling creation, validation, and lifecycle customization of OAuth refresh tokens in IdentityServer."
sidebar:
  label: Refresh Token
  order: 50
redirect_from:
  - /identityserver/v5/reference/services/refresh_token_service/
  - /identityserver/v6/reference/services/refresh_token_service/
  - /identityserver/reference/services/refresh-token-service/
---

#### Duende.IdentityServer.Services.IRefreshTokenService

All refresh token handling is implemented in the `DefaultRefreshTokenService` (which is the default implementation of
the `IRefreshTokenService` interface):

```csharp
public interface IRefreshTokenService
{
    /// <summary>
    /// Validates a refresh token.
    /// </summary>
    /// <param name="token">The refresh token.</param>
    /// <param name="client">The client.</param>
    /// <param name="ct">The cancellation token.</param>
    Task<TokenValidationResult> ValidateRefreshTokenAsync(string token, Client client, CancellationToken ct);

    /// <summary>
    /// Creates the refresh token.
    /// </summary>
    /// <param name="request">The refresh token creation request.</param>
    /// <param name="ct">The cancellation token.</param>
    Task<string> CreateRefreshTokenAsync(RefreshTokenCreationRequest request, CancellationToken ct);

    /// <summary>
    /// Updates the refresh token.
    /// </summary>
    /// <param name="request">The refresh token update request.</param>
    /// <param name="ct">The cancellation token.</param>
    Task<string> UpdateRefreshTokenAsync(RefreshTokenUpdateRequest request, CancellationToken ct);
}
```

:::note[Breaking change in v8.0]
`CreateRefreshTokenAsync` and `UpdateRefreshTokenAsync` signatures changed in v8.0. The individual parameters
(`ClaimsPrincipal subject`, `Token accessToken`, `Client client`, `string handle`, `RefreshToken refreshToken`) have been
replaced by `RefreshTokenCreationRequest` and `RefreshTokenUpdateRequest` request objects respectively. Update any custom
implementations or subclasses of `DefaultRefreshTokenService` to use the new signatures.
:::

The behavior of the refresh token service is complex. We don't recommend
implementing the interface from scratch, unless you know exactly what you
are doing. If you want to customize how refresh tokens are handled, we
recommended that you create a class that derives from the default implementation
and override its virtual methods, calling the methods in the base class before
adding your own custom logic.

The most common customizations to the refresh token service involve how to
handle consumed tokens. In these situations, the token usage has been set to
one-time only, but the same token gets sent more than once. This could either
point to a replay attack of the refresh token, bugs in the client code, or
transient network failures.

When one-time use refresh tokens are used, they are not necessarily deleted from
the database. The `DeleteOneTimeOnlyRefreshTokensOnUse` configuration flag,
added in version 6.3, controls if such tokens are immediately deleted or
consumed. If configured for consumption instead of deletion, then when the token
is used, the `ConsumedTime` property will be set. If a token is received that
has already been consumed, the default service will call the
`AcceptConsumedTokenAsync` virtual method. The purpose of
`AcceptConsumedTokenAsync` is to determine if a consumed token should be allowed
to be used to produce new tokens. The default implementation of
`AcceptConsumedTokenAsync` rejects all consumed tokens, causing the protocol
request to fail with the "invalid_grant" error. Your customized implementation
could instead add a grace period to allow recovery after network failures.

`AcceptConsumedTokenAsync` runs before the token request validator checks the refresh token's DPoP or mTLS binding, so
don't revoke anything there. To revoke access when a consumed token is replayed, do two things together: override
`AcceptConsumedTokenAsync` to return `true` so the consumed token reaches validation, and in an
`ICustomTokenRequestValidator`, which runs after the binding is validated, revoke the grants and reject the request with
`invalid_grant`. Accepting consumed tokens without rejecting them in the validator lets a replayed token get new tokens.
See [Replay Detection](/identityserver/tokens/refresh.mdx#replay-detection).

If you use DPoP or mTLS, `AcceptConsumedTokenAsync` runs before IdentityServer
checks the key the refresh token is bound to. Use it to decide whether to accept
a consumed token, for example within a grace period, but not for side effects
such as revocation. See [replay detection](/identityserver/tokens/refresh.md#replay-detection)
for where to revoke instead.

See also: [Refreshing a token](/identityserver/tokens/refresh.md)
