---
title: Upgrading IdentityServer
description: "Guide for upgrading between IdentityServer versions, including instructions for database migrations, breaking changes, and version-specific upgrade paths."
sidebar:
  label: Overview
  order: 1
redirect_from:
  - /identityserver/v5/upgrades/
  - /identityserver/v6/upgrades/
  - /identityserver/v7/upgrades/
---

Upgrading to a new IdentityServer version is done by updating the NuGet package and handling any breaking
changes. Some updates contain changes to the stores used by IdentityServer that requires database
schema updates. If you are using our Entity Framework based stores we recommend using Entity Framework
Migrations.

Not sure whether your current version is still supported? Check the
[supported IdentityServer versions](/general/support-and-issues.mdx#duende-identityserver).

## Rolling Upgrades And Downgrades

A rolling upgrade runs the old and new version of your application side by side against the same database while
nodes are replaced one by one.

* **Releases that don't change stored data support rolling upgrades.**
* **Releases that change stored data don't.** That's any release with a new Entity Framework migration, a new Duende
  Storage schema version or a new version of a stored record. Stop every old instance, migrate the database, then start
  the new instances. Plan for downtime. A blue-green deployment that briefly runs both versions against the same
  database counts as a rolling upgrade. Blue-green with separate databases is fine.
* **Downgrades aren't supported.** Once a newer version has written data, an older version can't reliably read it.
  Back up the database before upgrading, and restore the backup if you need to go back.
* **Entity Framework schema changes are backwards compatible on a best-effort basis only.** If you need zero-downtime
  upgrades, you can engineer for them in your own application, for example with expand/contract migrations, but the
  libraries don't do this for you.

Each upgrade guide says whether that release changes stored data.

## Upgrading to v8.1

* [**IdentityServer v8.0 to v8.1**](/identityserver/upgrades/v8_0-to-v8_1.md)
* [**IdentityServer4 to Duende IdentityServer v8.1**](/identityserver/upgrades/identityserver4-to-duende-identityserver-v8.mdx)

## Upgrading to v8.0

* [**IdentityServer v7.4 to v8.0**](/identityserver/upgrades/v7_4-to-v8_0.md)
* [**Migrate from the Rock Solid Knowledge (RSK) SAML addon to Duende IdentityServer built-in SAML support**](/identityserver/upgrades/rsk-saml-to-duende-identityserver.md)

## Upgrading to v7.0

* [**IdentityServer v7.1 to v7.2**](/identityserver/upgrades/v7_3-to-v7_4.md)
* [**IdentityServer v7.2 to v7.3**](/identityserver/upgrades/v7_2-to-v7_3.md)
* [**IdentityServer v7.1 to v7.2**](/identityserver/upgrades/v7_1-to-v7_2.md)
* **IdentityServer v7.0 to v7.1**:
  
  IdentityServer v7.1 includes support for **.NET 9** and many other smaller fixes and
  enhancements. There are no schema changes needed for IdentityServer 7.1. There are two changes that may require small
  code changes for a minority of users:
  
  - _`IdentityModel`_ package renamed to _`Duende.IdentityModel`_ which may require code updates to referenced namespaces
    and types.
  - `ClientConfigurationStore` now uses `IConfigurationDbContext`.

### Upgrading from version 6 to version 7

We recommend upgrading incrementally through each minor version of the 6.x release before upgrading from
6.3 to 7.0. At each step, update the NuGet package, apply database schema changes (if any), and check for
breaking changes that affect your implementation.

##### Upgrading from version 6.0

There are changes to the stores which requires database schema updates. If you use the Entity Framework
based stores you need to apply the upgrade and database migrations
from [6.0 - 6.1](/identityserver/upgrades/v6_0-to-v6_1.md). Then
continue with the [Upgrading from version 6.2](#upgrading-from-version-62) guide. If you are experienced with the Entity Framework
Migrations Tooling you may also create a single migration from 6.0 to 7.0.

##### Upgrading from version 6.1

There no schema changes or other breaking changes between 6.1 and 6.2.
Follow the [Upgrading from version 6.2](#upgrading-from-version-62) guide.

##### Upgrading from version 6.2

There are changes to the stores which requires database schema updates. If you use the Entity Framework
based stores you need to apply the upgrade and database migrations
from [6.2 - 6.3](/identityserver/upgrades/v6_2-to-v6_3.md). If you
are experienced with the Entity Framework Migrations Tooling you may also create a single migration from
6.2 to 7.0.

There were minor breaking changes in 6.3, most notably rotated refresh tokens are now deleted immediately
on use by default. Review
the [list in the upgrade guide](/identityserver/upgrades/v6_2-to-v6_3.md#step-4-breaking-changes) to check
if any of them affect your implementation.

Then continue with "Upgrading from version 6.3" below.

##### Upgrading from version 6.3

Follow the [upgrade guide version 6.3 - 7.0](/identityserver/upgrades/v6_3-to-v7_0.md)
