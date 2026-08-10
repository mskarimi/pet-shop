# Deployment troubleshooting

| Symptom | Check | Resolution |
| --- | --- | --- |
| Preflight fails | canonical `./scripts/deploy/application.sh <target>` output | Verify private DNS/VPN, externally managed firewall, database name/user/TLS, MinIO credentials, and both buckets. It intentionally hides credentials. |
| Nginx will not start | `docker compose ... run --rm --no-deps nginx nginx -t` | Confirm certificate mount/path and required template variables. |
| `/api/commerce` 404 | Request must begin `/api/commerce/store/` or the fixed payment callback surface | Do not proxy Medusa Admin or arbitrary routes. |
| `/api/content` 404 | Only `articles` and `categories` are exposed | Use mapped `/api/app/blog/*` for storefront blog behavior. |
| media 404 | Inspect the correct fixed bucket/key/policy | Do not use Console URLs or rewrite signed URLs. |
| application is unhealthy | protected Application VPS deployment logs | Check remote dependencies, secrets, migrations, and the storefront root, Medusa `/store/custom`, or Strapi Article API. Do not use an ad-hoc restart/rebuild path. |

After deployment, manually verify homepage, product list/detail, cart, auth/account, checkout/callback/wallet, blog list/detail, media GET/HEAD/range, and CMS uploads. These flows require real credentials and an approved production-like environment.
