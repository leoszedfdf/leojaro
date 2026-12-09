---
name: Discord interaction acknowledgements
description: Avoid Discord component timeouts during moderation actions.
---

For Discord components that do database or network work, acknowledge within the interaction deadline. Use `deferUpdate` when the original message will be edited, then finish with `editReply` or `followUp`.

**Why:** Warning records and appeal DMs could be saved before the final response hit Discord error 10062 (`Unknown interaction`), making moderators think the warning failed and retry.

**How to apply:** Defer before database writes, member fetches, or DMs on slow moderation paths. A timeout does not mean the moderation action was rolled back; verify the record before retrying.
