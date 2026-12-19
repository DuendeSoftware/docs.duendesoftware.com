---
title: Signing Tokens With ML-DSA
description: Can Duende IdentityServer sign JWTs with post-quantum ML-DSA (FIPS 204)? Use the IdentityServer 8.1.1 preview to sign ID tokens and access tokens with ML-DSA for selected clients.
date: 2026-12-18
preview: true
sidebar:
  label: ML-DSA token signing
  order: 230
---

The IdentityServer 8.1.1 preview can sign tokens with the Module-Lattice-Based Digital Signature Algorithm (ML-DSA),
the post-quantum signature algorithm that NIST standardized in [FIPS 204](https://csrc.nist.gov/pubs/fips/204/final).
[RFC 9964](https://www.rfc-editor.org/info/rfc9964) defines how to use ML-DSA in JSON Web Tokens (JWTs). It registers
the algorithm names `ML-DSA-44`, `ML-DSA-65`, and `ML-DSA-87`, and the Algorithm Key Pair (`AKP`) key type that
publishes ML-DSA public keys in a JSON Web Key Set (JWKS).

You don't have to move everything at once. A client or API can only validate an ML-DSA token if its JWT library supports
ML-DSA, so the preview lets you move one client or one API to ML-DSA, while every other client and API keeps receiving
tokens signed with the algorithm it uses today. This page shows you how to set that up, with static keys and with
automatic key management.

To see it working end to end, with a console client, an ASP.NET Core web app, and an API, see the
[post-quantum token signing sample](/identityserver/samples/tokens.mdx#post-quantum-token-signing-ml-dsa).

For background on post-quantum cryptography, and why you should start with Transport Layer Security (TLS), see
[Post-Quantum Cryptography](/identityserver/deployment/post-quantum-cryptography.md).

## Before You Start

Check these before you move a client or API to ML-DSA:

* **Keep your current algorithm as the default.** Clients and APIs that don't name an algorithm get tokens signed with
  the [default key](#how-identityserver-picks-the-default-key), the first signing key you configure. Configure your
  current key first and ML-DSA second, so your existing clients and APIs keep receiving the tokens they receive today.
  This page uses `RS256` as the example. Any other non-ML-DSA algorithm IdentityServer supports (`RS*`, `PS*`, or
  `ES*`) works the same way. See [Set The Default Signing Algorithm](#set-the-default-signing-algorithm).
* **Platform support.** ML-DSA only works on Windows 11 or Windows Server 2025 with current updates, or on Linux with
  OpenSSL 3.5 or later. macOS isn't supported. You also need .NET 10 or later. This applies to Duende IdentityServer
  and to every client and API that validates ML-DSA tokens. See
  [ML-DSA Needs Platform Support](#ml-dsa-needs-platform-support).
* **JWKS compatibility.** Publishing an ML-DSA key adds an `AKP` key to the JWKS that every client and API downloads,
  including those that never use ML-DSA. Some JWT libraries reject keys they don't recognize, even when they validate
  tokens signed with a different key. Test discovery and the JWKS against every relying party in a staging environment
  before you publish the key. Also see [Post-Quantum Cryptography](/identityserver/deployment/post-quantum-cryptography.md).
* **Code flow with PKCE.** ML-DSA ID tokens don't contain `at_hash`, `c_hash`, or `s_hash`, so ML-DSA clients can't use
  the hybrid flow or `response_type=id_token token`. Keep clients that need those on an algorithm such as
  `RS256`. See [ID Tokens And Hash Claims](#id-tokens-and-hash-claims).

## What ML-DSA Support Includes

The IdentityServer 8.1.1 preview adds ML-DSA wherever IdentityServer signs tokens or validates signatures:

* **Signing keys.** You can register ML-DSA keys with `AddSigningCredential`, or let
  [automatic key management](/identityserver/fundamentals/key-management.md#automatic-key-management) create, rotate,
  and retire them.
* **Discovery.** The JWKS endpoint publishes ML-DSA public keys as `AKP` keys, next to your RSA and ECDSA keys. The
  discovery document lists the ML-DSA algorithms in `id_token_signing_alg_values_supported`.
* **A choice per client and per API.** `AllowedIdentityTokenSigningAlgorithms` on a client and
  `AllowedAccessTokenSigningAlgorithms` on an API resource accept the ML-DSA algorithm names.
* **Tokens IdentityServer reads back.** IdentityServer accepts the ML-DSA tokens it issued as an `id_token_hint` at the
  end session endpoint, and as access tokens for [local APIs](/identityserver/apis/index.mdx).
* **Logout tokens.** A back-channel logout token is signed with an algorithm from the client's
  `AllowedIdentityTokenSigningAlgorithms`, the same rule as its ID token.
* **ML-DSA signatures from clients.** You can accept Demonstrating Proof of Possession (DPoP) proofs, client assertions,
  and request objects signed with ML-DSA. See [Accept ML-DSA Signatures From Clients](#accept-ml-dsa-signatures-from-clients).
* **Larger input limits.** The default limits for `IdTokenHint` and `LoginHintToken` are 8,000 characters, and the
  default for `DPoPProofToken` is 12,000 characters, so tokens signed with `ML-DSA-87` fit.

## ML-DSA Needs Platform Support

.NET doesn't implement ML-DSA itself. It calls the operating system's cryptography, so ML-DSA only works where the
operating system provides it:

| Platform | ML-DSA                                                                                          |
|----------|-------------------------------------------------------------------------------------------------|
| Windows  | Windows 11 and Windows Server 2025 with current updates (generally available since November 2025) |
| Linux    | OpenSSL 3.5 or later                                                                            |
| macOS    | Not supported in .NET 10. Use a Linux container for local development.                          |

The `MLDsa` type is only available in .NET 10 and later. Your IdentityServer project must target .NET 10 or later to
compile the examples on this page, and so must every .NET client and API that validates ML-DSA tokens.

Existing relying parties can still target .NET 8 or 9, but they can't validate ML-DSA tokens on those runtimes, whatever
package versions they use. Clients and APIs on other platforms need a JWT library that supports ML-DSA signatures and
`AKP` keys. Check your library's documentation before you move them to ML-DSA.

`MLDsa.IsSupported` tells you whether the machine your code runs on supports ML-DSA.

On a platform without ML-DSA, the failure depends on how you load keys. With static keys, your own call to
`MLDsa.ImportMLDsaPrivateSeed` throws `PlatformNotSupportedException` when the host starts. With automatic key
management and ML-DSA in `SigningAlgorithms`, IdentityServer starts, but every request that needs keys fails with HTTP
`500` and a `PlatformNotSupportedException`. That includes discovery, the JWKS endpoint, and `RS256` tokens for clients
and APIs that never use ML-DSA. Each failed request also leaves a new RSA key in the signing key store.

Check `MLDsa.IsSupported` when your host starts, so it fails at once with a clear error instead:

```csharp
// Program.cs
using System.Security.Cryptography;

if (!MLDsa.IsSupported)
{
    throw new PlatformNotSupportedException(
        "ML-DSA is unavailable. Use Windows with ML-DSA in CNG, or Linux with OpenSSL 3.5 or later.");
}
```

The .NET `MLDsa` type is marked `[Experimental]`. If your code uses it, like the check above or a static ML-DSA key,
suppress the `SYSLIB5006` diagnostic in that project.

Every client and API that validates ML-DSA tokens has the same platform requirements. .NET applications also need
[`Microsoft.IdentityModel.JsonWebTokens`](https://www.nuget.org/packages/Microsoft.IdentityModel.JsonWebTokens) 8.23.0
or later to validate ML-DSA signatures. ASP.NET Core's JWT bearer and OpenID Connect handlers read discovery through
[`Microsoft.IdentityModel.Protocols.OpenIdConnect`](https://www.nuget.org/packages/Microsoft.IdentityModel.Protocols.OpenIdConnect),
and the version they bring in ignores `AKP` keys in the JWKS, so token validation fails because no signing key is found.
Reference a newer version in those applications. It brings in a matching `Microsoft.IdentityModel.JsonWebTokens`:

```bash
dotnet add package Microsoft.IdentityModel.Protocols.OpenIdConnect --version 8.25.0
```

Applications that don't use the ASP.NET Core handlers, such as a console client that only reads tokens, can reference
`Microsoft.IdentityModel.JsonWebTokens` 8.23.0 or later directly.

## How IdentityServer Chooses A Signing Key

Unless a client or API asks for a specific algorithm, IdentityServer signs its tokens with the default key. The order of
your keys decides which key that is.

### How IdentityServer Picks The Default Key

The **default key** is the signing key IdentityServer uses when nothing asks for a specific algorithm. Its algorithm is
the **default signing algorithm**.

There is no setting called "default". IdentityServer takes the first signing key in its list:

* With static keys, the first key you register with `AddSigningCredential`.
* With automatic key management, the key for the first algorithm in `KeyManagement.SigningAlgorithms`.
* With both, the first static key. Static keys always come before automatically managed keys.

If you use automatic key management (it's on by default) and don't set `KeyManagement.SigningAlgorithms`, IdentityServer
manages one algorithm, `RS256`, so the default key is an `RS256` key. That is why your clients and APIs receive `RS256`
tokens without naming an algorithm.

The default changes as soon as you change the order of your keys:

| Your configuration                                                   | Default signing algorithm |
|----------------------------------------------------------------------|---------------------------|
| Automatic key management, `SigningAlgorithms` not set                | `RS256`                   |
| Automatic key management, `SigningAlgorithms` = `RS256`, `ML-DSA-65` | `RS256`                   |
| Automatic key management, `SigningAlgorithms` = `ML-DSA-65`, `RS256` | `ML-DSA-65`               |
| Static keys, `RS256` key registered first, then the ML-DSA key       | `RS256`                   |
| Static keys, ML-DSA key registered first, then the `RS256` key       | `ML-DSA-65`               |

### Which Tokens Use The Default Key

IdentityServer picks the key for every JWT it signs with one of two rules:

1. **The client or API names algorithms.** IdentityServer signs with a key for one of the algorithms in the client's
   `AllowedIdentityTokenSigningAlgorithms` (for ID tokens), or in the API resource's
   `AllowedAccessTokenSigningAlgorithms` (for access tokens). The default doesn't matter for this client or API.
2. **The client or API names no algorithm.** IdentityServer signs with the default key.

`AllowedIdentityTokenSigningAlgorithms` and `AllowedAccessTokenSigningAlgorithms` are empty by default. So every client
and API you haven't changed falls under the second rule, and gets tokens signed with the default key.

Some tokens are always signed with the default key, whatever the client or API names: tokens you create with the
`IdentityServerTools.IssueJwtAsync` overloads that take no algorithms, and SAML responses.

Back-channel logout tokens follow the client. A client that names ML-DSA gets an ML-DSA logout token, and a client that
names no algorithm gets one signed with the default key. If a client names only algorithms that have no signing key,
IdentityServer sends it no logout token, and logs an error with its client ID.

:::caution[Put your current key first and ML-DSA second]
In this preview, the order of your keys decides the default. Register your existing key (for example `RS256`) first and
your ML-DSA key second.

If ML-DSA comes first, it becomes the default, and every client and API that names no algorithm starts to receive
ML-DSA tokens. A client or API whose JWT library can't validate ML-DSA then can't sign users in or accept its access
tokens.
:::

## Set The Default Signing Algorithm

With automatic key management and with static keys, the key you configure first becomes the default.

### With Automatic Key Management

When you don't set `KeyManagement.SigningAlgorithms`, IdentityServer creates `RS256` keys for you. Once you set the list
yourself, IdentityServer only manages the algorithms you list, so list `RS256` first and add ML-DSA after it:

```csharp
// Program.cs
using Duende.IdentityServer.Configuration;
using Microsoft.IdentityModel.Tokens;

builder.Services.AddIdentityServer(options =>
{
    options.KeyManagement.SigningAlgorithms =
    [
        // First: the default key, for every client and API that names no algorithm
        new SigningAlgorithmOptions(SecurityAlgorithms.RsaSha256),

        // Second: only for clients and APIs that ask for it
        new SigningAlgorithmOptions(SecurityAlgorithms.MlDsa65)
    ];
});
```

Automatic key management creates, rotates, and retires ML-DSA keys on the same schedule as RSA keys, and stores them in
the same signing key store. `UseX509Certificate` isn't supported for ML-DSA keys.

When you add ML-DSA to an existing deployment, your current `RS256` key keeps signing tokens for your existing clients and
APIs. IdentityServer creates the ML-DSA key on the next request that needs keys. It also creates and publishes the next
`RS256` key at that point, which starts signing after the usual `PropagationTime`.

:::caution[The first ML-DSA key is used without waiting for PropagationTime]
A new RSA key is published for `PropagationTime` before IdentityServer signs with it. The first ML-DSA key is different:
IdentityServer can sign with it as soon as it exists. A client or API that you pin to ML-DSA too early receives tokens
signed with a key it hasn't loaded yet.

IdentityServer creates the ML-DSA key lazily, so a quiet deployment can wait out `PropagationTime` without ever
publishing it.

1. Deploy IdentityServer with ML-DSA in `SigningAlgorithms`.
2. Request the discovery document and the JWKS, and check that the `AKP` key is listed. That request also creates the key.
3. Wait until the clients and APIs you plan to move have refreshed the JWKS. Make sure the wait covers their refresh
   intervals, not only `PropagationTime`.
4. Only then [pin a client or API to ML-DSA](#pin-one-client-or-api-to-ml-dsa).
:::

### With Static Keys

Register your existing `RS256` key first, then your ML-DSA key. RFC 9964 stores an ML-DSA private key as a 32-byte seed,
which you can keep in your key vault:

```csharp
// Program.cs
using System.Security.Cryptography;
using Microsoft.IdentityModel.Tokens;

var rsaCertificate = LoadRsaCertificate(); // your existing signing certificate
byte[] mlDsaSeed = LoadMlDsaSeedFromVault(); // your code here

var mlDsaKey = new MlDsaSecurityKey(MLDsa.ImportMLDsaPrivateSeed(MLDsaAlgorithm.MLDsa65, mlDsaSeed));
mlDsaKey.KeyId = Base64UrlEncoder.Encode(mlDsaKey.ComputeJwkThumbprint());

var idsvrBuilder = builder.Services.AddIdentityServer(options => options.KeyManagement.Enabled = false);

// First: the default key
idsvrBuilder.AddSigningCredential(rsaCertificate, SecurityAlgorithms.RsaSha256);

// Second: only for clients and APIs that ask for it
idsvrBuilder.AddSigningCredential(mlDsaKey, SecurityAlgorithms.MlDsa65);
```

You rotate static ML-DSA keys by hand, the same way as RSA keys. To publish the next ML-DSA key before you sign with it,
register it on the same `idsvrBuilder` with `AddValidationKey`:

```csharp
// Program.cs
using Duende.IdentityServer.Models;
using Microsoft.IdentityModel.Tokens;

idsvrBuilder.AddValidationKey(new SecurityKeyInfo
{
    Key = nextMlDsaKey,
    SigningAlgorithm = SecurityAlgorithms.MlDsa65
});
```

See [Manual Key Rotation](/identityserver/fundamentals/key-management.md#manual-key-rotation) for the phases.

## Pin Clients And APIs To An Algorithm

A client or API that names an algorithm is pinned to it. IdentityServer signs its tokens with that algorithm, whatever
the default is. Use this to move one client or API to ML-DSA, and to keep the others on `RS256`.

### Pin One Client Or API To ML-DSA

With both keys in place, your existing clients and APIs keep receiving the same tokens, but they all download a JWKS
that now contains an `AKP` key. Check that their JWT libraries cope with it (see [Before You Start](#before-you-start))
before you rely on that. To move one client to ML-DSA ID tokens, name the algorithm on that client:

```csharp
// Config.cs
using Duende.IdentityServer.Models;
using Microsoft.IdentityModel.Tokens;

new Client
{
    ClientId = "pqc-web",
    AllowedGrantTypes = GrantTypes.Code,
    RequirePkce = true,
    AllowedIdentityTokenSigningAlgorithms = { SecurityAlgorithms.MlDsa65 },
    // ...
};
```

To move one API to ML-DSA access tokens, name the algorithm on its API resource:

```csharp
// Config.cs
using Duende.IdentityServer.Models;
using Microsoft.IdentityModel.Tokens;

new ApiResource("pqc-api")
{
    Scopes = { "pqc.api" },
    AllowedAccessTokenSigningAlgorithms = { SecurityAlgorithms.MlDsa65 }
};
```

Client and API settings are independent. A client that gets ML-DSA ID tokens can still call an `RS256` API, and the
other way around. Move a client or API only after its JWT library can validate ML-DSA.

### Pin Existing Clients And APIs To RS256

Clients and APIs that name no algorithm follow the default key. If someone changes the order of the keys later, they
move to ML-DSA without warning. To make sure a client or API stays on `RS256`, pin it:

```csharp
// Config.cs
using Duende.IdentityServer.Models;
using Microsoft.IdentityModel.Tokens;

new Client
{
    ClientId = "classic-web",
    AllowedIdentityTokenSigningAlgorithms = { SecurityAlgorithms.RsaSha256 },
    // ...
};

new ApiResource("classic-api")
{
    Scopes = { "classic.api" },
    AllowedAccessTokenSigningAlgorithms = { SecurityAlgorithms.RsaSha256 }
};
```

Pinning has a few rules:

* **Keep a key for every pinned algorithm.** If no key exists for the algorithms a client or API names, IdentityServer
  can't sign its tokens. The request fails with HTTP `500` and an `InvalidOperationException` ("No signing credential
  for algorithms (...) registered"), not with an OAuth error. For a code flow client, this happens at the token
  endpoint, after the user has signed in. A client without a key for its algorithms also gets no back-channel logout
  token.
* **Name one algorithm per client.** A client that names both `RS256` and ML-DSA can get either one, so IdentityServer
  treats it as an ML-DSA client and refuses the hybrid flow and `id_token token` for it. See
  [ID Tokens And Hash Claims](#id-tokens-and-hash-claims).
* **APIs that share a token must agree.** A client can't get one access token for an API pinned to `RS256` and an API
  pinned to ML-DSA. See [Tokens For More Than One API](#tokens-for-more-than-one-api).

### Tokens For More Than One API

IdentityServer issues one access token for all the APIs a client requests, so the APIs must agree on the algorithm. An
API that names no algorithm agrees with any algorithm.

If a client requests `classic.api pqc.api` in one request, and only `pqc-api` names `ML-DSA-65`, the token is signed
with ML-DSA, and `classic-api` receives an ML-DSA token too.

To prevent this, [pin the APIs that must stay on RS256](#pin-existing-clients-and-apis-to-rs256). The APIs then can't
share a token, and a request for both fails with HTTP `500` ("Signing algorithms requirements for requested resources
are not compatible"). Have those clients request a separate token per API, either with separate requests or with
[resource isolation](/identityserver/fundamentals/resources/isolation/index.md) and the `resource` parameter.

### ID Tokens And Hash Claims

:::caution[No at_hash, c_hash, or s_hash in ML-DSA ID tokens]
IdentityServer doesn't add the `at_hash`, `c_hash`, or `s_hash` claims to an ID token signed with ML-DSA. These claims
hash the access token, code, or state with the hash function of the signing algorithm. OpenID Connect doesn't define
that hash function for ML-DSA. A draft implementer's guide proposes SHAKE256, but it isn't final, and IdentityServer
doesn't implement it, so IdentityServer leaves the claims out.

If a client's ID tokens must contain any of these claims, ML-DSA doesn't support that client in this preview. Keep it
on `RS256`.
:::

For a client whose ID tokens can be signed with ML-DSA, each endpoint behaves as follows:

| Request                                                                                       | Result                                                                                                                                                                                |
|-----------------------------------------------------------------------------------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Token endpoint, for example in the authorization code flow                                    | ML-DSA ID token without `at_hash`. OpenID Connect makes `at_hash` optional here, because the client gets its tokens straight from the token endpoint.                                 |
| Authorize endpoint, `response_type=id_token`                                                  | ML-DSA ID token without `s_hash`.                                                                                                                                                     |
| Authorize endpoint, `response_type=code id_token`, `code id_token token`, or `id_token token` | Refused with `unsupported_response_type`, before the user signs in. OpenID Connect requires `c_hash` or `at_hash` in these ID tokens, so IdentityServer doesn't issue them without one. |
| Pushed Authorization Request (PAR) with one of these response types                           | Refused with `unsupported_response_type` when the request is pushed.                                                                                                                  |

The error description tells the client to use the code flow:

```txt
This client's ID tokens can be signed with an algorithm that can't produce the c_hash or at_hash this response type requires; use the code flow
```

IdentityServer treats a client as an ML-DSA client when:

* The client names only ML-DSA in `AllowedIdentityTokenSigningAlgorithms`.
* The client names `RS256` and ML-DSA. IdentityServer refuses this client too, because it can't know in advance which
  key signs the ID token.
* The client names no algorithm, and ML-DSA is the default key. This is one more reason to put `RS256` first.

Use the authorization code flow with PKCE for ML-DSA clients. If a client needs the hybrid flow, for example for
detached signatures with `s_hash`, keep that client on `RS256`.

## Accept ML-DSA Signatures From Clients

IdentityServer can also validate ML-DSA signatures that clients send. None of the ML-DSA algorithms are in the default
lists, so add the ones you accept:

```csharp
// Program.cs
using Microsoft.IdentityModel.Tokens;

builder.Services.AddIdentityServer(options =>
{
    // private_key_jwt client authentication
    options.SupportedClientAssertionSigningAlgorithms.Add(SecurityAlgorithms.MlDsa65);

    // signed authorization requests and CIBA request objects
    options.SupportedRequestObjectSigningAlgorithms.Add(SecurityAlgorithms.MlDsa65);

    // DPoP proofs
    options.DPoP.SupportedDPoPSigningAlgorithms.Add(SecurityAlgorithms.MlDsa65);
});
```

Discovery publishes these lists, so clients can see what you accept. The client assertion list appears in discovery
once `private_key_jwt` client authentication is enabled. Adding an algorithm doesn't change anything for
clients that keep using RSA or ECDSA. The request object list applies to both signed authorization requests and
[Client-Initiated Backchannel Authentication (CIBA)](/identityserver/ui/ciba.md) requests.

If a client sends an ML-DSA signature before you add the algorithm to the matching list, the error doesn't say so. A
client assertion gets `invalid_client` with no description, and a request object gets `invalid_request_object`
("Invalid JWT request"). The IdentityServer log shows `IDX10511` with `Kty: 'AKP'`, which reads like a bad signature.
Only DPoP names the cause: `invalid_dpop_proof` ("Invalid 'alg' value."). If you see these errors for an ML-DSA client,
check the lists first.

For client assertions and request objects, register the client's public key as an `AKP` JSON Web Key, next to any keys
it already has:

```csharp
// Config.cs
using Duende.IdentityServer;
using Duende.IdentityServer.Models;

new Secret
{
    Type = IdentityServerConstants.SecretTypes.JsonWebKey,
    Value = """{"kty":"AKP","alg":"ML-DSA-65","pub":"..."}"""
}
```

A DPoP proof carries its own public key, so there is nothing to register. IdentityServer binds the token to the
thumbprint of the proof's `AKP` key, as RFC 9964 describes.

On the client side, sign client assertions with an `MlDsaSecurityKey` that wraps the client's `MLDsa` key. Signing with
an `AKP` `JsonWebKey` fails with `IDX10621` in `Microsoft.IdentityModel.Tokens` 8.25.0:

```csharp
// Client
using System.Security.Cryptography;
using Microsoft.IdentityModel.Tokens;

var credentials = new SigningCredentials(
    new MlDsaSecurityKey(mlDsaKey) { KeyId = "client-key" },
    SecurityAlgorithms.MlDsa65);
```

With Duende.AccessTokenManagement, create the assertion in your `IClientAssertionService` implementation, so it's used
for PAR, code exchange, refresh, and revocation.

An ML-DSA request object is too large to send reliably in a URL (see [Plan For Larger Tokens](#plan-for-larger-tokens)),
so send it with [Pushed Authorization Requests (PAR)](/identityserver/tokens/par.md).

## Plan For Larger Tokens

ML-DSA signatures are much larger than RSA or ECDSA signatures. An access token signed with `ML-DSA-65` is about 4,800
characters, compared with about 700 for `RS256`. An ID token signed with `ML-DSA-87` is about 6,500 characters.

IdentityServer's own input limits fit these sizes in the preview, but limits outside IdentityServer can still refuse
them:

* **Cookies.** [RFC 6265](https://www.rfc-editor.org/rfc/rfc6265#section-6.1) only asks browsers to support 4,096 bytes
  per cookie, counting its name, value, and attributes. Web apps that store tokens in their authentication cookie can
  keep them on the server with [server-side sessions](/bff/fundamentals/session/server-side-sessions.mdx) or an
  ASP.NET Core `ITicketStore`.
* **HTTP headers.** Proxies and web servers limit the size of request headers. An `Authorization` header with an
  ML-DSA token is several KB, so check the header limits of every server and proxy in front of your APIs.
* **URLs.** Kestrel allows 8,192 bytes for the request line, and IIS allows 2,048 bytes for the query string. Send
  authorize requests that carry an ML-DSA token, such as a request object or an `id_token_hint`, with PAR. POSTing them
  to the authorize endpoint isn't enough: when the user has to sign in or give consent, IdentityServer sends the browser
  to that page with the whole authorize request in the `returnUrl` query parameter.

## Known Limits Of This Preview

### Not Supported

These features don't support ML-DSA in this preview. Keep the clients and APIs that use them on `RS256`.

* **The introspection endpoint.** Don't use introspection with ML-DSA access tokens, or for APIs that authenticate
  with ML-DSA. JWT introspection responses are signed with the default key.
* **Dynamic Client Registration (DCR).** DCR accepts ML-DSA keys, but doesn't check them. An `AKP` key that is
  malformed, or that includes the private seed, registers without an error, and the client only finds out when its
  first client assertion or request object is refused.
* **ML-DSA X.509 client certificates.** For client assertions, register the client's ML-DSA public key as an `AKP`
  JSON Web Key. X.509 certificates with ML-DSA keys aren't supported.
* **X.509 wrapping of managed keys.** Automatic key management can't wrap ML-DSA keys in an X.509 certificate, so
  `UseX509Certificate` must stay `false` for ML-DSA algorithms.
* **SAML.** SAML signing needs an RSA key or an X.509 certificate. With `RS256` first, SAML keeps working. If ML-DSA is
  the default key, SAML signing throws an `InvalidOperationException` ("Signing credential must be an X509 certificate
  or RSA key with private key"), and the SAML metadata only lists the RSA certificate. There is no standard for ML-DSA
  in SAML yet.

### Known Issues

* **ML-DSA DPoP doesn't work with Duende's client and API libraries.** IdentityServer issues DPoP-bound tokens for an
  ML-DSA key, but the current releases of Duende's client and API libraries can't use them yet, at the time of
  writing:
  * [Duende.AccessTokenManagement](/accesstokenmanagement/index.mdx) throws `InvalidOperationException: invalid key
    type: AKP` when the DPoP key is an ML-DSA key. A web app that uses it fails sign-in with HTTP `500`.
  * [JwtBearer Extensions](/identityserver/apis/aspnetcore/dpop-options.md) refuse ML-DSA DPoP proofs. Their default
    `ProofTokenMaxLength` is 4,000 characters, and an `ML-DSA-65` proof is about 8,300. With a larger limit and ML-DSA
    in `ValidAlgorithms`, the API still refuses the proof with `invalid_dpop_proof` ("Invalid 'jwk' value.").

  Use DPoP with an RSA or ECDSA key for now.
