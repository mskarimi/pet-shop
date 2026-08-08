# Deployment Policy

This policy applies to every project deployment role and environment, including Infrastructure VPSes, Application VPSes, replacements, and future server pairs.

## Firewall ownership

UFW is externally managed host configuration. Project deployment automation may inspect it read-only with `sudo ufw status` or `sudo ufw status verbose`, but never enables, disables, resets, or changes its rules. In particular, deployment tooling must not run `ufw enable`, `ufw disable`, `ufw reset`, `ufw allow`, `ufw deny`, `ufw delete`, or change UFW defaults.

An inactive UFW stays inactive. An active UFW stays active with its existing rules. If diagnostics or a connectivity check proves an externally managed firewall blocks a required path, stop that affected deployment step and report the conflict; do not work around it by changing UFW.

## Service isolation and validation

Firewall state never compensates for an incorrect Docker bind. Infrastructure deployment must first confirm its configured private IP exists using `ip -br addr` and `ip route`; it must block rather than bind sensitive services to a public address.

- PostgreSQL publishes only on the Infrastructure private IP, restricts clients with `listen_addresses` and `pg_hba.conf`, and uses separate application roles.
- MinIO API publishes only on that private IP; its Console is loopback-only unless explicitly approved otherwise.
- Application deployments use the approved Docker/Nginx exposure architecture independently of UFW. Public-port provider/OS firewall decisions are external unless explicitly authorized.

Every deployer inspects `docker ps`, safe `docker inspect` port-binding data, and `ss -lntp`. It blocks unexpected `0.0.0.0`, `:::`, or public-IP bindings for sensitive services. Preserve strict SSH host-key verification and existing SSH policy; do not use UFW to solve SSH scanner or `MaxStartups` problems.
