# Media

- Provider: official `@strapi/provider-upload-aws-s3` configured for MinIO in `config/plugins.ts`.
- Ownership: CMS writes originals and derivatives only to `pet-shop-strapi`; the Medusa bucket is never shared.
- URLs: `MINIO_STRAPI_FILE_URL` is the absolute public storefront base ending `/media/content`. `MINIO_ENDPOINT` is the unchanged S3 API endpoint; path-style provider requests, multipart, and signed operations never use `/media`.
- Access: browsers require anonymous object GET/HEAD. Configure this with the documented MinIO `download` policy; never grant anonymous write or bucket administration.
- Legacy: existing `public/uploads/` files and `/uploads/...` records are not moved, deleted, or rewritten. The checked `files` table has no records; plan any future migration separately.
- Seed source assets remain in `data/uploads/`; `seed:example` uploads them through the configured provider.
- `article.cover`, `category.image`, `shared.slider.files`, and `shared.seo.shareImage` allow images only. Dynamic `shared.media.file` and author avatar retain their existing broader media contracts.
- Lifecycle: upload, replace, and delete use the provider; delete must remove the corresponding MinIO objects. Confirm Media Library preview and returned API URLs after deployment.
- Delivery: development uses the storefront rewrite; production uses the fixed-bucket Nginx edge with GET/HEAD only. See the storefront [routing contract](../../../storefront/docs/platform/service-routing.md) and [deployment edge guide](../../../../docs/deployment/nginx.md).

Update for provider/config, upload constraints, lifecycle/cleanup, public URL, or consumer changes.
