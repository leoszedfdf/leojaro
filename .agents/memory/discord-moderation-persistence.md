---
name: Discord moderation persistence
description: Durable storage requirement for warning and appeal history.
---

Store Discord warnings and appeals in PostgreSQL rather than deployment-local JSON files. Replit deployment local files reset on publish or redeploy.

**Why:** Warning and appeal history had disappeared, and the workspace and published bot showed different quota dates because their databases are separate.

**How to apply:** Keep moderation and quota state in PostgreSQL. Verify or restore it in the database for the environment where the bot actually runs. Import legacy JSON at most once so removed records cannot be restored from stale files. Apply production schema changes through Replit Publish, not startup-time DDL.
