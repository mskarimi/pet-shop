#!/usr/bin/env python3
"""Renew the Application certificate and reconcile Nginx without a deployment."""
from __future__ import annotations

import argparse
import fcntl
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import socket
import signal
import ssl
import subprocess
import sys
import tarfile
import time
import uuid

IMAGE = 'certbot/certbot@sha256:34ee91d2f43008eb78a007d22f23ed4b2eaa9a454cb27ca2c042b49527a695b4'
UTILITY = 'pet-shop-tls-renewal'
ROOT = Path('/opt/pet-shop-application')


class Failure(Exception):
    pass


class Busy(Failure):
    pass


def command(args, timeout=30, log=None):
    try:
        result = subprocess.run(args, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                timeout=timeout, check=False)
    except subprocess.TimeoutExpired as error:
        raise Failure('Timed out: ' + ' '.join(args[:2])) from error
    if log is not None:
        log.write(result.stdout + result.stderr)
        log.flush()
    if result.returncode:
        raise Failure('Command failed: ' + ' '.join(args[:2]) + f' (exit {result.returncode})')
    return result.stdout.decode('utf-8').strip()


def read_runtime(root):
    reader = Path(__file__).with_name('dotenv.py')
    if not reader.exists():
        reader = Path(__file__).resolve().parents[2] / 'shared/dotenv.py'
    spec = importlib.util.spec_from_file_location('petshop_dotenv', reader)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    try:
        values = module.read_file(str(root / 'runtime/.env.runtime'))
        names = [values[key] for key in ('PUBLIC_DOMAIN', 'WWW_DOMAIN', 'PANEL_DOMAIN', 'CMS_DOMAIN')]
        if len(set(names)) != 4 or any(not re.fullmatch(r'[a-z0-9][a-z0-9.-]*\.[a-z]{2,}', name) for name in names):
            raise ValueError('invalid certificate hostname set')
        if names[1] != 'www.' + names[0] or values['NGINX_PHASE'] != 'production':
            raise ValueError('existing production TLS lineage required')
        for key in ('ACME_WEBROOT', 'SSL_CERTIFICATE_HOST_DIR'):
            if not Path(values[key]).is_absolute() or not Path(values[key]).is_dir():
                raise ValueError('missing absolute TLS directory')
        expected = '/etc/nginx/certs/live/' + names[0] + '/'
        if values['SSL_CERTIFICATE_PATH'] != expected + 'fullchain.pem' or values['SSL_CERTIFICATE_KEY_PATH'] != expected + 'privkey.pem':
            raise ValueError('unexpected TLS container paths')
    except (ValueError, KeyError) as error:
        raise Failure('Protected runtime is missing or has invalid TLS inputs') from error
    return values, names


def disk_fingerprint(path):
    pem = path.read_text()
    der = ssl.PEM_cert_to_DER_cert(pem[:pem.index('-----END CERTIFICATE-----') + len('-----END CERTIFICATE-----')])
    return hashlib.sha256(der).hexdigest()


def served_fingerprint(name, verify):
    # Unverified mode is metadata observation only, allowing comparison while the
    # currently served certificate is expired. Acceptance always uses verify=True.
    context = ssl.create_default_context() if verify else ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    if not verify:
        context.check_hostname = False
        context.verify_mode = ssl.CERT_NONE
    with socket.create_connection(('127.0.0.1', 443), timeout=5) as conn:
        with context.wrap_socket(conn, server_hostname=name) as tls:
            return hashlib.sha256(tls.getpeercert(binary_form=True)).hexdigest()


def nginx_container(values):
    ids = command(['docker', 'ps', '--filter', 'label=com.docker.compose.project=pet-shop',
                   '--filter', 'label=com.docker.compose.service=nginx', '--format', '{{.ID}}']).splitlines()
    if len(ids) != 1:
        raise Failure('Exactly one running pet-shop Nginx container is required')
    cid = ids[0]
    mounts = json.loads(command(['docker', 'inspect', '--format', '{{json .Mounts}}', cid]))
    expected = {'/var/www/certbot': values['ACME_WEBROOT'], '/etc/nginx/certs': values['SSL_CERTIFICATE_HOST_DIR']}
    for target, source in expected.items():
        matching = [m for m in mounts if m['Destination'] == target]
        if len(matching) != 1 or Path(matching[0]['Source']).resolve() != Path(source).resolve() or matching[0]['RW']:
            raise Failure('Nginx TLS mounts do not match protected runtime read-only paths')
    return cid


def ensure_no_active_work():
    processes = command(['ps', '-eo', 'args='])
    if re.search(r'docker compose .*compose\.production\.yml (build|run|up)|(?:^|\s)(?:bash\s+)?\S*/(?:remote-deploy|migrate-backend|migrate-cms)\.sh(?:\s|$)', processes, re.M):
        raise Busy('Application deployment work is active; retry later')


def backup(root, cert_dir, fingerprint):
    directory = root / 'backups/tls'
    directory.mkdir(parents=True, mode=0o700, exist_ok=True)
    directory.chmod(0o700)
    target = directory / (fingerprint + '.tar.gz')
    if target.exists():
        if target.stat().st_mode & 0o077:
            raise Failure('Existing TLS backup has unsafe permissions')
        return
    temporary = target.with_suffix('.tmp')
    try:
        with temporary.open('xb') as output:
            os.chmod(temporary, 0o600)
            with tarfile.open(fileobj=output, mode='w:gz') as archive:
                archive.add(cert_dir, arcname='letsencrypt')
        os.replace(temporary, target)
    finally:
        if temporary.exists():
            temporary.unlink()
    print('[PASS] Root-only certificate/account backup preserved')


def cleanup_utility(cid):
    # Only an exact ID proven to belong to this invocation reaches this function.
    try:
        command(['docker', 'stop', '--time', '20', cid], timeout=30)
    except Failure:
        command(['docker', 'rm', '--force', cid], timeout=30)
        raise
    else:
        command(['docker', 'rm', cid], timeout=30)


def renew(values, names, dry_run, log):
    command(['docker', 'image', 'inspect', '--format', '{{.Id}}', IMAGE])
    existing = command(['docker', 'ps', '-a', '--filter', f'name=^/{UTILITY}$', '--format', '{{.ID}}'])
    if existing:
        raise Busy('Named TLS utility already exists; inspect it before retrying')
    token = uuid.uuid4().hex
    args = ['docker', 'create', '--pull=never', '--name', UTILITY,
            '--label', 'io.petshop.maintenance=tls-renewal',
            '--label', 'io.petshop.renewal-invocation=' + token,
            '--mount', 'type=bind,src=' + values['ACME_WEBROOT'] + ',dst=/var/www/certbot',
            '--mount', 'type=bind,src=' + values['SSL_CERTIFICATE_HOST_DIR'] + ',dst=/etc/letsencrypt',
            IMAGE, 'renew', '--config', '/dev/null', '--cert-name', names[0], '--non-interactive',
            '--no-random-sleep-on-renew', '--server',
            'https://acme-staging-v02.api.letsencrypt.org/directory' if dry_run else
            'https://acme-v02.api.letsencrypt.org/directory']
    if dry_run:
        args.append('--dry-run')
    try:
        cid = command(args)
        if not re.fullmatch('[0-9a-f]{64}', cid):
            raise Failure('Docker did not return an exact utility container ID')
    except Failure:
        # A timed-out CLI may have created a container in the daemon. Recover
        # only this unpredictable invocation token, never another named utility.
        recovered = command(['docker', 'ps', '-a', '--no-trunc', '--filter',
                             f'name=^/{UTILITY}$', '--filter',
                             'label=io.petshop.renewal-invocation=' + token,
                             '--format', '{{.ID}}'])
        if recovered:
            if not re.fullmatch('[0-9a-f]{64}', recovered):
                raise Failure('Ambiguous utility ownership; inspect manually before retrying')
            identity = command(['docker', 'inspect', '--format',
                                '{{index .Config.Labels "io.petshop.renewal-invocation"}}|{{.Config.Image}}', recovered])
            if identity != token + '|' + IMAGE:
                raise Failure('Ambiguous utility ownership; inspect manually before retrying')
            cleanup_utility(recovered)
        raise
    try:
        command(['docker', 'start', '-a', cid], timeout=300, log=log)
        code = command(['docker', 'inspect', '--format', '{{.State.ExitCode}}', cid])
        if code != '0':
            raise Failure('Certbot renewal failed; inspect the protected maintenance log')
    finally:
        cleanup_utility(cid)


def verify(names, expected):
    for name in names:
        if served_fingerprint(name, verify=True) != expected:
            raise Failure('Nginx certificate differs from disk for ' + name)
    print('[PASS] All four origin TLS names validate and match the disk certificate')


def reconcile(cid, names, cert):
    expected = disk_fingerprint(cert)
    matches = all(served_fingerprint(name, verify=False) == expected for name in names)
    if not matches:
        command(['docker', 'exec', cid, 'nginx', '-t'])
        command(['docker', 'exec', cid, 'nginx', '-s', 'reload'])
        for attempt in range(10):
            if all(served_fingerprint(name, verify=False) == expected for name in names):
                break
            time.sleep(1)
        else:
            raise Failure('Nginx did not start serving the disk certificate after reload')
        print('[PASS] Nginx gracefully reloaded the renewed certificate')
    else:
        print('[PASS] Nginx already serves the disk certificate; no reload needed')
    verify(names, expected)


def run(root=ROOT, dry_run=False, verify_only=False):
    values, names = read_runtime(root)
    cert_dir = Path(values['SSL_CERTIFICATE_HOST_DIR'])
    cert = cert_dir / 'live' / names[0] / 'cert.pem'
    if verify_only:
        nginx_container(values)
        verify(names, disk_fingerprint(cert))
        return
    with (root / 'deploy.lock').open('a') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError as error:
            raise Busy('Application deployment lock is occupied; retry later') from error
        ensure_no_active_work()
        cid = nginx_container(values)
        # Prevent configured hooks from gaining an undocumented execution path.
        renewal = cert_dir / 'renewal' / (names[0] + '.conf')
        config = renewal.read_text()
        if not re.search(r'^authenticator\s*=\s*webroot\s*$', config, re.M):
            raise Failure('Existing HTTP webroot renewal configuration is required')
        if not re.search(r'^server\s*=\s*https://acme-v02\.api\.letsencrypt\.org/directory\s*$', config, re.M):
            raise Failure('Expected production ACME renewal server is required')
        for name in names:
            if not re.search(r'^' + re.escape(name) + r'\s*=\s*/var/www/certbot\s*$', config, re.M):
                raise Failure('All four names must retain the mounted HTTP webroot mapping')
        if re.search(r'^\s*(?:pre_hook|post_hook|renew_hook|deploy_hook)\s*=', config, re.M):
            raise Failure('Unexpected renewal hooks require operator review')
        for kind in ('pre', 'post', 'deploy'):
            folder = cert_dir / 'renewal-hooks' / kind
            if folder.exists() and any(p.is_file() and os.access(p, os.X_OK) for p in folder.iterdir()):
                raise Failure('Unexpected executable renewal hook requires operator review')
        if not dry_run:
            backup(root, cert_dir, disk_fingerprint(cert))
        logs = root / 'maintenance/tls/logs'
        logs.mkdir(parents=True, mode=0o700, exist_ok=True)
        logs.chmod(0o700)
        with (logs / 'last-certbot.log').open('wb') as log:
            os.chmod(log.name, 0o600)
            renew(values, names, dry_run, log)
        if dry_run:
            print('[PASS] Staging ACME renewal succeeded; no Nginx reload performed')
            return
        reconcile(cid, names, cert)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--dry-run', action='store_true', help='Run staging ACME validation (writes challenge/log files)')
    mode.add_argument('--verify-only', action='store_true', help='Read-only origin TLS verification')
    args = parser.parse_args()
    if os.geteuid() != 0:
        print('[FAIL] Run as root on the Application VPS', file=sys.stderr)
        return 1
    def interrupted(signum, frame):
        raise Failure('TLS maintenance interrupted; exact utility cleanup requested')

    signal.signal(signal.SIGTERM, interrupted)
    signal.signal(signal.SIGINT, interrupted)
    os.umask(0o077)
    os.environ['COMPOSE_PARALLEL_LIMIT'] = '1'
    try:
        run(dry_run=args.dry_run, verify_only=args.verify_only)
    except Busy as error:
        print('[BUSY] ' + str(error), file=sys.stderr)
        return 75
    except (Failure, OSError, ValueError, ssl.SSLError) as error:
        print('[FAIL] ' + str(error), file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
