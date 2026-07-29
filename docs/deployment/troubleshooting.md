# Deployment troubleshooting

| Symptom | Check | Resolution |
| --- | --- | --- |
| Preflight fails | `docker/scripts/verify-remote-services.sh` | Verify private DNS/VPN, firewall, database name/user/TLS, MinIO credentials, and both buckets. It intentionally hides credentials. |
| Nginx will not start | `docker compose ... run --rm --no-deps nginx nginx -t` | Confirm certificate mount/path and required template variables. |
| `/api/commerce` 404 | Request must begin `/api/commerce/store/` or the fixed payment callback surface | Do not proxy Medusa Admin or arbitrary routes. |
| `/api/content` 404 | Only `articles` and `categories` are exposed | Use mapped `/api/app/blog/*` for storefront blog behavior. |
| media 404 | Inspect the correct fixed bucket/key/policy | Do not use Console URLs or rewrite signed URLs. |
| application is unhealthy | `docker/scripts/logs.sh <service>` | Check remote dependencies, secrets, migrations, and the storefront root, Medusa `/store/custom`, or Strapi Article API before restarting. |

After deployment, manually verify homepage, product list/detail, cart, auth/account, checkout/callback/wallet, blog list/detail, media GET/HEAD/range, and CMS uploads. These flows require real credentials and an approved production-like environment.
