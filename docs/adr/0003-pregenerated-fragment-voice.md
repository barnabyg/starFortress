# 3. Announcer uses pre-generated neural TTS fragments

Date: 2026-12-07. Status: accepted.

## Context

Voice announcements ("Enemy cruiser off the starboard bow, Captain") are central to the feel. Options were runtime browser speech synthesis (inconsistent, robotic), or pre-generated clips.

## Decision

Generate voice lines offline with a neural TTS service, one voice per officer role, and assemble announcements at runtime from fragments (`[subject] [bearing] [state] [address]`), with several takes and urgency variants per fragment. Apply a shared intercom filter in Web Audio so fragment joins are less noticeable.

## Consequences

- Consistent, high-quality voices; no runtime network dependency.
- The phrase grammar must be designed up front; new phrases need a regeneration step, so a script that regenerates the clip library from a manifest is required.
- The TTS service's licence must permit redistributing generated audio in the game (open question).
- Fragment concatenation can sound stilted; mitigated by takes per fragment and keeping fragments to natural phrase boundaries.
