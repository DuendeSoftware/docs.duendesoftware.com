---
title: "Manage Spaces"
description: "Use ISpaceAdmin to update a space and to delete, undelete and purge it, from a protected administration path."
date: 2026-12-04
sidebar:
  label: "Manage Spaces"
  order: 15
---

Use `ISpaceAdmin` from a protected administration path to create and manage spaces. IdentityServer assigns each new
space its pool, and a space's pool can't be changed after it's created. Authorize and audit space administration as
changes to a security boundary, and reserve deletion for deliberate deprovisioning.

See [Create A Space](/identityserver/spaces/getting-started.mdx#create-a-space) for how to create a space with
`ISpaceAdmin`.

## Update a Space

Use `ISpaceAdmin` to change a space's name, enabled state, match patterns or extended properties. Call
`GetAsync(SpaceId id, CancellationToken cancellationToken)` to get the current `SpaceConfiguration`, call its `ToUpdate()` method to
get a mutable `UpdateSpace`, change what you need, then call `UpdateAsync(SpaceId id, UpdateSpace space, DataVersion
expectedVersion, CancellationToken cancellationToken)` with the `DataVersion` from the `SpaceConfiguration` you read:

```csharp
var current = await spaceAdmin.GetAsync(spaceId, cancellationToken);
if (!current.Found)
{
    // handle not found, for example return a 404
    return;
}

var update = current.Item.ToUpdate();
update.Enabled = false;

var result = await spaceAdmin.UpdateAsync(spaceId, update, current.Version, cancellationToken);
if (!result.IsSuccess)
{
    // handle the failure, for example version_conflict
}
```

`UpdateAsync` fails with `version_conflict` when the space was modified since you read it. `SpaceConfiguration.PoolId`
is immutable: `UpdateSpace` doesn't expose a `PoolId` property, so a pool can never change after the space is created.
`CreateSpace`, which `CreateAsync` takes, has the same `Name`, `Enabled`, `MatchPatterns` and `ExtendedProperties`
properties as `UpdateSpace`, plus an optional `PoolId` you can set when creating a space.

## Space Lifecycle: Delete, Undelete, and Purge

`ISpaceAdmin` manages the end of a space's life, through delete, undelete, and purge operations. Each method returns a
`SaveResult<SpaceId>`. Check its success state instead of assuming the call worked.

1. `DeleteAsync(SpaceId id, CancellationToken cancellationToken)` soft deletes the space. Its pool data is retained, but blocked from reads and writes.
   The space's match patterns and pool ID stay reserved, so no other space can claim them.
   Deleting a space that is already deleted succeeds without changing anything. It fails with `not_found` for an
   unknown space and with `version_conflict` when the space was modified concurrently.
2. `UndeleteAsync(SpaceId id, CancellationToken cancellationToken)` restores a deleted space to active, along with its matching
   rules. Calling it on a space that is already active succeeds without changing anything.
3. `PurgeAsync(SpaceId id, CancellationToken cancellationToken)` permanently removes the space. It purges all data in the space's
   storage pool and then deletes the space record. A purge can't be undone. It releases the space's match patterns so
   another space can claim them. Automatic assignment never reuses a purged pool ID. A caller can still choose it
   explicitly on a later `CreateAsync`. Do that only if you are sure the purge removed every row, because residual
   data would become visible to the new space.

`PurgeAsync` is only valid for a space that you already deleted with `DeleteAsync`. Otherwise it returns a failed
result and doesn't throw:

| Situation                                              | Failure                                                                            |
|---------------------------------------------------------|-------------------------------------------------------------------------------------|
| The space doesn't exist or is already purged           | `not_found`                                                                        |
| The space is still active                              | `validation_failed`, asking you to call `DeleteAsync` first. No data is removed.   |
| The space uses the reserved Default or Management pool | `validation_failed`. No data is removed.                                           |
| Purging failed in one or more storage instances        | `purge_incomplete`. The space record is kept, so call `PurgeAsync` again to retry. |

`PurgeAsync` purges the space's pool from every registered storage instance. If any instance fails, it returns
`purge_incomplete` and keeps the deleted space record, match patterns, and pool ID reserved so the operation can be
retried. Data may already have been removed from instances that succeeded.

A purge doesn't check for concurrent changes to the space: it deletes the space record after purging the pool, even
if another call updated or undeleted the space in the meantime. Don't run a purge at the same time as other
administrative operations on the same space.

### Undelete Failures

`UndeleteAsync` returns a failed result and leaves the space deleted in these cases:

| Error code          | Cause                                                                                                                                                                                          |
|---------------------|------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `eav_conflict`      | Another space has claimed a unique extended property value that the deleted space held. You get one error per conflicting value, naming the attribute, the value, and the space that holds it. |
| `validation_failed` | Another space now uses one of the space's origins with a different path configuration (with a path where the deleted space has none, or the other way around).                                 |
| `version_conflict`  | The space was modified concurrently.                                                                                                                                                           |
| `not_found`         | The space was never created or has already been purged.                                                                                                                                        |

An attribute the current schema no longer defines, or a stored value that no longer fits it, doesn't make
`UndeleteAsync` fail. It restores the space with what still fits the schema and logs what it left out, the same way
any other read of an entity with drifted extended properties does. It runs no required-attribute check: a restored
space can be missing a required attribute until a later `UpdateAsync` call, which does run the check. See
[Validation on save and after a schema change](/identityserver/data/providers/duende-storage/schemas.md#validation-on-save-and-after-a-schema-change).

An undelete never partially restores a space on any of the failures above. It either fully succeeds or leaves the space deleted.

Deleting a space releases its unique extended property values so other spaces can claim them. That's why a later
`UndeleteAsync` can fail with `eav_conflict`.
