# Changelog

## 0.3.0 · 2026-12-13

- Keep the host's launcher, account notices, feedback, sign-out dialog, menu placement and theme extensions. Decorate the existing display name and avatar only.
- Add mouse entry and delayed dismissal across the native button and its anchored popup. Preserve keyboard and touch interaction.
- Retire the old Claude Style name override when ownership can be verified. New aliases no longer write through to theme settings.
- Preserve the profile settings page, image cropping and a reversible pause. Requires DSH 0.3.0-rc.1 or later. Tested with the stock UI and Claude Style 0.23.0 on that build.
- The display override depends on the host DOM. It may need adjustment if a release or theme replaces the account controls.

## 0.2.0

- Added an avatar crop dialog with drag, zoom, keyboard movement and a live circular preview. The image is saved only after confirmation.
- Kept a square 128 × 128 PNG export and the native circular avatar presentation.
- Corrected switch sizing and explicitly preserved round corners under host and theme styles.
- Replaced the plugin icon with a compact blue and cyan identity card.
- Added crop resource, boundary and export regressions; retained reversible Claude Style name synchronization and theme-provided cost cards.

## 0.1.2

- Replaced the internal Harness Client Menu dependency with a plugin-owned menu mounted through public slots.
- Preserved custom names, avatars and Claude Style cost-card integration, including scoped keyboard and focus handling.
