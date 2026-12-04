---
title: "Operational Options"
description: "Configure Entity Framework Core operational store options including database schema, pooling settings, and cleanup parameters for persisted grants."
sidebar:
  order: 10
redirect_from:
  - /identityserver/v5/reference/efoptions/operational/
  - /identityserver/v6/reference/efoptions/operational/
  - /identityserver/reference/efoptions/operational/
---

## Duende.IdentityServer.EntityFramework.Options.OperationalStoreOptions

These options are configurable when using the Entity Framework Core for
the [operational store](/identityserver/data/operational.md):

You set the options at startup time in your `AddEntityFrameworkOperationalStore` method. On IdentityServer versions before 8.1, call `AddOperationalStore` instead. It still works in 8.1 but is marked obsolete.

```csharp
// Program.cs
builder.Services.AddIdentityServer()
    .AddEntityFrameworkOperationalStore(options =>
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

* **`PersistedGrants`**
* **`DeviceFlowCodes`**
* **`Keys`**
* **`ServerSideSessions`**
* **`PushedAuthorizationRequests`**
* **`SamlSigninStates`**
* **`SamlLogoutSessions`**
* **`SamlLogoutSessionRequestIndices`**

### Persisted Grants Cleanup

Settings that affect the background cleanup of expired entries from the operational store. Cleanup includes persisted grants, device codes, pushed authorization requests, SAML signin states, and SAML logout sessions.

* **`EnableTokenCleanup`**

  Gets or sets a value indicating whether stale entries will be automatically cleaned up from the database.
  This is implemented by periodically connecting to the database (according to the TokenCleanupInterval) from the
  hosting application.
  Defaults to `false`.

* **`RemoveConsumedTokens`**

  Gets or sets a value indicating whether consumed tokens will be included in the automatic clean up.
  Defaults to `false`.

* **`ConsumedTokenCleanupDelay`**

  Gets or sets the consumed token cleanup delay (in seconds). The default is `0`. This delay is the amount of time that must elapse before tokens marked as consumed can be deleted. Note that only refresh tokens with OneTimeOnly usage can be marked as consumed.

* **`TokenCleanupInterval`**

  Gets or sets the token cleanup interval (in seconds). The default is `3600` (1 hour).

* **`TokenCleanupBatchSize`**

  Gets or sets the number of records to remove per batch operation.
  The cleanup job will perform multiple batch operations as long as there are more records to remove than the configured `TokenCleanupBatchSize`. 
  Defaults to `100`.

* **`FuzzTokenCleanupStart`**

  The background token cleanup job runs at a configured interval. If multiple nodes run the cleanup
  job at the same time there will be updated conflicts in the store. To avoid that, the startup time
  can be fuzzed. The first run is scheduled at a random time between the host startup and the configured
  TokenCleanupInterval. Subsequent runs are run on the configured TokenCleanupInterval. Defaults to `true`

