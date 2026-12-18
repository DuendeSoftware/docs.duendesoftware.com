---
title: Post-Quantum Cryptography
description: Does IdentityServer support post-quantum cryptography? How to sign tokens with ML-DSA and prepare for PQC.
date: 2026-12-07T08:00:00+01:00
sidebar:
  label: Post-quantum cryptography
  order: 95
---

Post-quantum cryptography (PQC) replaces algorithms such as RSA and ECDSA, which a large enough quantum computer could
break, with algorithms designed to resist that kind of attack. If your security team is asking about PQC readiness for
your identity provider, this page covers where IdentityServer stands today and what you can do now.

Duende IdentityServer doesn't include built-in post-quantum signing algorithms yet. You can still prepare most of your
system, and you can sign access tokens with ML-DSA today through IdentityServer's extensibility points.

:::tip[Built-in ML-DSA signing preview]
IdentityServer 8.1.1 is a preview release with built-in ML-DSA signing. It signs ID tokens and access tokens with ML-DSA
for the clients and APIs you choose, and leaves the others on the algorithm they use today. See
[Signing Tokens With ML-DSA](/identityserver/tokens/ml-dsa-signing.md).
:::

## Start With Post-Quantum TLS

The most urgent risk is "harvest now, decrypt later": an attacker records encrypted traffic today and decrypts it once
quantum hardware or a new cryptanalytic break makes that possible. TLS protects that traffic, so start there.

Use TLS 1.3 and enable hybrid post-quantum key exchange, such as `X25519MLKEM768`, on every reverse proxy, load balancer
and CDN that terminates TLS in front of IdentityServer. This happens at the infrastructure layer and doesn't need any
changes to IdentityServer.

Token signatures don't carry the same retroactive risk. A signature only matters while the token is valid, and access
and ID tokens are short-lived.

## Signing Tokens With ML-DSA

ML-DSA (Module-Lattice-Based Digital Signature Algorithm) is the post-quantum signature algorithm NIST standardized in
[FIPS 204](https://csrc.nist.gov/pubs/fips/204/final). [RFC 9964](https://www.rfc-editor.org/info/rfc9964) defines how to
use it in JWTs. It registers the `ML-DSA-44`, `ML-DSA-65` and `ML-DSA-87` algorithm names, and a new JSON Web Key type,
`AKP`, to publish ML-DSA public keys in a JWKS.

For most deployments, `ML-DSA-65` (NIST security level 3) is a good default. Use `ML-DSA-87` when you need level 5, for
example for CNSA 2.0.

### Platform Requirements

* .NET 10 and later provides the `MLDsa` type. It's marked `[Experimental]` (diagnostic `SYSLIB5006`), so its API may
  still change.
* `Microsoft.IdentityModel.JsonWebTokens` 8.23 and later can sign and validate ML-DSA tokens, and reads `AKP` keys from
  a JWKS. IdentityServer 8.1 depends on an older version, so reference a newer one in your host.
* ML-DSA needs Linux with OpenSSL 3.5 or later, or Windows with ML-DSA support in CNG. macOS isn't supported in .NET 10
  or .NET 11, so use a Linux container for local development. Check `MLDsa.IsSupported` at startup.

The same requirements apply to every API and client that validates ML-DSA signatures.

### What You Need To Add

IdentityServer 8.1 has these gaps for ML-DSA:

* **Automatic key management** only creates and rotates RSA (`RS*`, `PS*`) and ECDSA (`ES*`) keys. Load ML-DSA keys as
  static [signing credentials](/identityserver/fundamentals/key-management.md#static-key-management) instead, and
  rotate them by hand.
* **The JWKS endpoint** skips unknown key types, and IdentityServer's JWK model lacks the `pub` member required by
  `AKP` keys. Override `DiscoveryResponseGenerator.CreateJwkDocumentAsync` to add them using an extended JWK model,
  and replace `IHttpResponseWriter<JsonWebKeysResult>` to serialize keys by runtime type so `pub` is preserved.
  The linked sample demonstrates both customizations.
* **ID token hash claims** (`at_hash`, `c_hash` and `s_hash`) are computed from the signing algorithm name, which
  doesn't work for ML-DSA. The draft
  [OpenID Connect Token Hash Algorithms](https://openid.net/specs/openid-connect-token-hash-algorithms-1_0.html)
  specification proposes using `SHAKE256` for these hashes with ML-DSA, but it isn't final, and IdentityServer
  doesn't implement it. Keep ID tokens on a classical algorithm for now by setting
  `AllowedIdentityTokenSigningAlgorithms` on every client that receives ID tokens, as shown in the caution below.

The [post-quantum token signing sample](/identityserver/samples/tokens.mdx#post-quantum-token-signing-ml-dsa) fills
the first two gaps. It signs access tokens with `ML-DSA-65` for one API and `RS256` for another, from the same
IdentityServer.

:::caution[Configured keys become the default]
IdentityServer prefers configured signing credentials over keys from automatic key management. If ML-DSA is your first
or only configured signing credential, clients and APIs that don't restrict their signing algorithms receive ML-DSA signed tokens.
Set `AllowedAccessTokenSigningAlgorithms` on the APIs that need to stay on `RS256` or `ES256`, and
`AllowedIdentityTokenSigningAlgorithms` on every client that receives ID tokens:

```csharp
new Client
{
    ClientId = "web",
    AllowedGrantTypes = GrantTypes.Code,
    AllowedIdentityTokenSigningAlgorithms = { SecurityAlgorithms.RsaSha256 },
    // ...
};
```

The linked sample only uses the client credentials flow, so it doesn't issue ID tokens and doesn't need this setting.

On deployments that also use [SAML](#saml), the default `ISamlSigningService` picks up the ML-DSA credential too, and
throws because it only supports X.509 and RSA keys. Register a custom
[`ISamlSigningService`](/identityserver/reference/v8/saml/saml-signing-service.md) that selects your RSA or X.509
credential explicitly before you add an ML-DSA key.
:::

### Roll Out One API At A Time

Most JWT libraries outside .NET can't validate ML-DSA yet, so move relying parties one at a time. Use
[`AllowedAccessTokenSigningAlgorithms`](/identityserver/fundamentals/resources/api-resources.md#setting-a-signing-algorithm)
on each API resource to choose the algorithm its access tokens are signed with:

```csharp
new ApiResource("pqc-api")
{
    Scopes = { "pqc.api" },
    AllowedAccessTokenSigningAlgorithms = { "ML-DSA-65" }
};

new ApiResource("classic-api")
{
    Scopes = { "classic.api" },
    AllowedAccessTokenSigningAlgorithms = { SecurityAlgorithms.RsaSha256 }
};
```

Because each API requires a different algorithm, IdentityServer can't issue one access token for both. A client that
requests `pqc.api classic.api` together can't be served, because IdentityServer merges all requested scopes into a
single token. Have those clients request a separate token per API, either by asking for each API's scopes in separate
requests or with [resource isolation](/identityserver/fundamentals/resources/isolation/index.md) and the `resource`
parameter.

Every client and API downloads the same JWKS, including those that never use ML-DSA. Some JWT libraries throw on a key
type they don't recognize instead of ignoring it, so test your relying parties against a staging discovery endpoint
that includes an `AKP` key before you publish one in production.

### Plan For Larger Tokens

ML-DSA signatures are much larger than RSA or ECDSA signatures. In the sample, an `ML-DSA-65` access token is about
4,800 characters, compared with about 700 for `RS256`. Check these limits before you switch:

* **Cookies**: browsers limit a single cookie to about 4 KB. Web apps that store tokens in their authentication cookie
  can keep them on the server with [server-side sessions](/bff/fundamentals/session/server-side-sessions.mdx) or
  an ASP.NET Core `ITicketStore`.
* **HTTP headers**: many proxies and web servers limit request headers to 8 KB, which an `Authorization: Bearer` header
  with a larger ML-DSA token can exceed.
* **IdentityServer input limits**: `IdTokenHint` and `LoginHintToken` in
  [`InputLengthRestrictions`](/identityserver/reference/v8/options.md#inputlengthrestrictions) default to 4,000
  characters. Raise them if those tokens are signed with ML-DSA.

## Options That Rely On TLS Instead

You don't have to sign every token with ML-DSA to reduce your exposure:

* **ID tokens in the authorization code flow** come straight from the token endpoint over TLS. Once that TLS
  connection uses post-quantum key exchange, a classically signed ID token is fine, and it avoids the size issues above.
  If you still have clients on hybrid or implicit flows, move them to the authorization code flow with PKCE.
* **[Reference tokens](/identityserver/tokens/reference.md)** have no signature to upgrade. APIs validate them through
  the introspection endpoint over TLS, at the cost of extra network calls.

## SAML

There's no standard for post-quantum signatures in SAML yet. The XML signature algorithm URIs for ML-DSA only exist in
an individual IETF draft, and .NET's XML signature libraries don't implement ML-DSA. Keep SAML on classical signatures,
and rely on post-quantum TLS to protect encrypted assertions in transit.

## Readiness Checklist

1. List where you depend on RSA and ECDSA: TLS endpoints, token signing keys, client authentication such as
   `private_key_jwt` and mutual TLS, and SAML federations.
2. Enable TLS 1.3 with hybrid post-quantum key exchange on every hop in front of IdentityServer.
3. Move clients off hybrid and implicit flows to the authorization code flow with PKCE.
4. Find out which JWT libraries your clients and APIs use, whether they can validate ML-DSA, and whether they ignore
   unknown `AKP` keys.
5. Choose a token strategy per API: ML-DSA where the API supports it, reference tokens or classical signatures where it
   doesn't.
6. Avoid hard-coding signing algorithms in clients and APIs, so you can switch when built-in support arrives.
