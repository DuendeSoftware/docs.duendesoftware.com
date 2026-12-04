---
title: "Configuration Options"
description: "Configuration options available when using Entity Framework Core as the configuration store in IdentityServer"
sidebar:
  order: 20
redirect_from:
  - /identityserver/v5/reference/efoptions/configuration/
  - /identityserver/v6/reference/efoptions/configuration/
  - /identityserver/reference/efoptions/configuration/
---

## Duende.IdentityServer.EntityFramework.Options.ConfigurationStoreOptions

These options are configurable when using the Entity Framework Core for
the [configuration store](/identityserver/data/configuration.md):

You set the options at startup time in your `AddEntityFrameworkConfigurationStore` method. On IdentityServer versions before 8.1, call `AddConfigurationStore` instead. It still works in 8.1 but is marked obsolete.

```csharp
// Program.cs
var builder = services.AddIdentityServer()
    .AddEntityFrameworkConfigurationStore(options =>
    {
        // configure options here..
    })
```

### Pooling

Settings that affect the DbContext pooling feature of Entity Framework Core.

* **`EnablePooling`**

  Gets or set if EF DbContext pooling is enabled. Defaults to `false`.


* **`PoolSize`**

  Gets or set the pool size to use when DbContext pooling is enabled. If not set, the EF default is used.

### Schema

Settings that affect the database schema and table names.

* **`DefaultSchema`**

  Gets or sets the default schema. Defaults to `null`.

`TableConfiguration` settings for each individual table (schema and name) managed by this feature:

Identity Resource related tables:

* **`IdentityResource`**
* **`IdentityResourceClaim`**
* **`IdentityResourceProperty`**

API Resource related tables:

* **`ApiResource`**
* **`ApiResourceSecret`**
* **`ApiResourceScope`**
* **`ApiResourceClaim`**
* **`ApiResourceProperty`**

Client related tables:

* **`Client`**
* **`ClientGrantType`**
* **`ClientRedirectUri`**
* **`ClientPostLogoutRedirectUri`**
* **`ClientScopes`**
* **`ClientSecret`**
* **`ClientClaim`**
* **`ClientIdPRestriction`**
* **`ClientCorsOrigin`**
* **`ClientProperty`**

API Scope related tables:

* **`ApiScope`**
* **`ApiScopeClaim`**
* **`ApiScopeProperty`**

Identity provider related tables:

* **`IdentityProvider`**

SAML Service Provider related tables:

* **`SamlServiceProvider`**
* **`SamlAssertionConsumerService`**
* **`SamlSingleLogoutService`**
* **`SamlCertificate`**
* **`SamlClaimMapping`**
* **`SamlAuthnContextMapping`**
* **`SamlAllowedScope`**
* **`SamlRequestedClaimType`**

