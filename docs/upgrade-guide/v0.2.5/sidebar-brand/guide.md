---
kind: upgrade-guide
description: "The expanded sidebar displays a localized name without a separate mark."
---

# Sidebar brand

## Change

The expanded sidebar renders `sidebar.brand.name` without `sidebar.brand.mark`. The mark slot remains available in the collapsed rail. Official builds use the localized name fallback instead of registering a fixed wordmark.

## Migration

1. If a deployment needs a mark in the expanded sidebar, include it in the component registered for `sidebar.brand.name`. Keep a separate `sidebar.brand.mark` occupant for the collapsed rail.
2. Open both sidebar widths to check the resulting brand.
