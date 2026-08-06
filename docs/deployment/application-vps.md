# Application VPS

Run Docker Engine/Compose, place a real `.env.production` beside `compose.production.yml`, and mount real certificates into the configured `SSL_CERTIFICATE_HOST_DIR`. Only Nginx publishes `80` and `443`; storefront (`8000`), Medusa (`9000`), and Strapi (`1337`) use `expose` on `pet-shop-app-network`.

## Topology

```txt
Internet -> Nginx -> storefront:8000 | backend:9000 | cms:1337
                         \---- private/VPN ----> Infrastructure VPS
```

Use provider private networking first, then WireGuard. A public infrastructure address is acceptable only with source allowlists and TLS. Do not place private IPs in images, source, or committed Compose files.

See [production environment inventory](environment-inventory.md) for the protected-file split, runtime validation, and public/private variable boundary.

## Operation

Build/pull an image before `up.sh`, because its remote preflight executes one-shot application containers. Start individual services with `docker compose --env-file .env.production -f compose.production.yml up -d <service>`; service readiness and remote dependency implications remain the operator’s responsibility. Use `health-check.sh` for shallow upstream checks and run the documented application-flow smoke tests after releases.

Preserve previous tagged images for rollback: change `IMAGE_TAG` back to the known-good tag, run `deploy.sh --no-migrate`, and restore a database only through the infrastructure recovery process. Renew host-managed certificates before expiry, reload Nginx after renewal, and verify `https://<domain>/healthz`.
