# Media

- Provider: Strapi Upload default local provider; `config/plugins.ts` has no upload override.
- Runtime storage: `public/uploads/`; repository preserves only `.gitkeep`. Example source assets live in `data/uploads/` and are imported by `seed:example`.
- Supported schema fields allow images/files/videos except `shared.slider.files` and `shared.seo.shareImage`, which allow images only.
- Seed uploads reuse a file with the same upload-library name; it does not delete obsolete media.
- Media URLs and derivatives are deployment assets. Persistent/shared storage is required when instances are ephemeral or scaled; document provider, URL, size, and cleanup contracts before changing them.

Update for provider/config, upload constraints, lifecycle/cleanup, public URL, or consumer changes.
