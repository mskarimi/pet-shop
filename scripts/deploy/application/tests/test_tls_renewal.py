"""Isolated maintenance failure tests. No production files, Docker, or network."""
from __future__ import annotations

import fcntl
import importlib.util
import io
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import Mock, patch

HERE = Path(__file__).resolve().parents[1] / 'maintenance'
spec = importlib.util.spec_from_file_location('renew_tls', HERE / 'renew-tls.py')
tls = importlib.util.module_from_spec(spec)
spec.loader.exec_module(tls)
NAMES = ['shop.example', 'www.shop.example', 'panel.shop.example', 'cms.shop.example']
CID = 'a' * 64


class RenewalTests(unittest.TestCase):
    def test_cleanup_is_exact_and_runs_after_acme_failure(self):
        calls = []
        def cmd(args, **kwargs):
            calls.append(args)
            if args[:3] == ['docker', 'ps', '-a']:
                return ''
            if args[:2] == ['docker', 'create']:
                return CID
            if args[:3] == ['docker', 'start', '-a']:
                raise tls.Failure('ACME failed')
            return ''
        with patch.object(tls, 'command', side_effect=cmd):
            with self.assertRaisesRegex(tls.Failure, 'ACME'):
                tls.renew({'ACME_WEBROOT': '/acme', 'SSL_CERTIFICATE_HOST_DIR': '/certs'}, NAMES, False, io.BytesIO())
        self.assertEqual(calls[-2:], [['docker', 'stop', '--time', '20', CID], ['docker', 'rm', CID]])
        create = next(a for a in calls if a[:2] == ['docker', 'create'])
        self.assertIn('--pull=never', create)
        self.assertIn(tls.IMAGE, create)
        self.assertNotIn('/var/run/docker.sock', ' '.join(create))
        self.assertNotIn('--force-renewal', create)

    def test_create_timeout_recovers_only_its_owned_container(self):
        calls = []
        token = 'unique-fixture-token'
        def cmd(args, **kwargs):
            calls.append(args)
            if args[:2] == ['docker', 'create']:
                raise tls.Failure('create timeout')
            if args[:3] == ['docker', 'ps', '-a']:
                return CID if '--no-trunc' in args else ''
            if args[:2] == ['docker', 'inspect']:
                return token + '|' + tls.IMAGE
            return ''
        with patch.object(tls.uuid, 'uuid4', return_value=Mock(hex=token)), patch.object(tls, 'command', side_effect=cmd):
            with self.assertRaisesRegex(tls.Failure, 'create timeout'):
                tls.renew({'ACME_WEBROOT': '/acme', 'SSL_CERTIFICATE_HOST_DIR': '/certs'}, NAMES, False, io.BytesIO())
        self.assertEqual(calls[-2:], [['docker', 'stop', '--time', '20', CID], ['docker', 'rm', CID]])
        recovery = next(a for a in calls if '--no-trunc' in a)
        self.assertIn('label=io.petshop.renewal-invocation=' + token, recovery)

    def test_create_timeout_does_not_remove_unowned_container(self):
        calls = []
        def cmd(args, **kwargs):
            calls.append(args)
            if args[:2] == ['docker', 'create']:
                raise tls.Failure('create timeout')
            if args[:3] == ['docker', 'ps', '-a']:
                return CID if '--no-trunc' in args else ''
            if args[:2] == ['docker', 'inspect']:
                return 'someone-else|' + tls.IMAGE
            return ''
        with patch.object(tls, 'command', side_effect=cmd):
            with self.assertRaisesRegex(tls.Failure, 'ownership'):
                tls.renew({'ACME_WEBROOT': '/acme', 'SSL_CERTIFICATE_HOST_DIR': '/certs'}, NAMES, False, io.BytesIO())
        self.assertFalse(any(a[1] in ('rm', 'stop') for a in calls))

    def test_stop_failure_still_attempts_exact_force_removal_and_fails_job(self):
        with patch.object(tls, 'command', side_effect=[tls.Failure('stop failed'), 'removed']) as cmd:
            with self.assertRaisesRegex(tls.Failure, 'stop failed'):
                tls.cleanup_utility(CID)
        self.assertEqual(cmd.call_args.args[0], ['docker', 'rm', '--force', CID])

    def test_staging_pins_ca_and_ignores_global_cli_config(self):
        calls = []
        def cmd(args, **kwargs):
            calls.append(args)
            if args[:2] == ['docker', 'create']:
                return CID
            if args[:3] == ['docker', 'ps', '-a']:
                return ''
            if args[:2] == ['docker', 'inspect']:
                return '0'
            return ''
        with patch.object(tls, 'command', side_effect=cmd):
            tls.renew({'ACME_WEBROOT': '/acme', 'SSL_CERTIFICATE_HOST_DIR': '/certs'}, NAMES, True, io.BytesIO())
        create = next(a for a in calls if a[:2] == ['docker', 'create'])
        self.assertIn('--dry-run', create)
        self.assertEqual(create[create.index('--config') + 1], '/dev/null')
        self.assertEqual(create[create.index('--server') + 1], 'https://acme-staging-v02.api.letsencrypt.org/directory')

    def test_existing_utility_is_not_removed(self):
        with patch.object(tls, 'command', side_effect=['image', CID]) as cmd:
            with self.assertRaises(tls.Busy):
                tls.renew({'ACME_WEBROOT': '/acme', 'SSL_CERTIFICATE_HOST_DIR': '/certs'}, NAMES, False, io.BytesIO())
            self.assertFalse(any(c.args[0][1] in ('create', 'stop', 'rm') for c in cmd.call_args_list))

    def test_noop_does_not_reload_and_still_validates_every_name(self):
        with patch.object(tls, 'disk_fingerprint', return_value='new'), patch.object(tls, 'served_fingerprint', return_value='new') as served, patch.object(tls, 'command') as cmd:
            tls.reconcile(CID, NAMES, Path('/unused'))
            cmd.assert_not_called()
            self.assertEqual([c.args[0] for c in served.call_args_list if c.kwargs['verify']], NAMES)

    def test_pending_reload_is_retried_after_a_prior_failure(self):
        with patch.object(tls, 'disk_fingerprint', return_value='new'), patch.object(tls, 'served_fingerprint', side_effect=['old'] + ['new'] * 8), patch.object(tls, 'command') as cmd:
            tls.reconcile(CID, NAMES, Path('/unused'))
            self.assertEqual([c.args[0] for c in cmd.call_args_list], [['docker', 'exec', CID, 'nginx', '-t'], ['docker', 'exec', CID, 'nginx', '-s', 'reload']])

    def test_failed_nginx_test_prevents_reload(self):
        with patch.object(tls, 'disk_fingerprint', return_value='new'), patch.object(tls, 'served_fingerprint', return_value='old'), patch.object(tls, 'command', side_effect=tls.Failure('bad config')) as cmd:
            with self.assertRaisesRegex(tls.Failure, 'bad config'):
                tls.reconcile(CID, NAMES, Path('/unused'))
            self.assertEqual(cmd.call_count, 1)
            self.assertEqual(cmd.call_args.args[0][-1], '-t')

    def test_failed_reload_does_not_claim_success(self):
        with patch.object(tls, 'disk_fingerprint', return_value='new'), patch.object(tls, 'served_fingerprint', return_value='old'), patch.object(tls, 'command', side_effect=['ok', tls.Failure('reload failed')]):
            with self.assertRaisesRegex(tls.Failure, 'reload failed'):
                tls.reconcile(CID, NAMES, Path('/unused'))

    def test_stale_certificate_after_reload_fails(self):
        with patch.object(tls, 'disk_fingerprint', return_value='new'), patch.object(tls, 'served_fingerprint', return_value='old'), patch.object(tls, 'command'), patch.object(tls.time, 'sleep'):
            with self.assertRaisesRegex(tls.Failure, 'did not start serving'):
                tls.reconcile(CID, NAMES, Path('/unused'))

    def test_tls_validation_failure_is_not_accepted_even_if_fingerprint_matches(self):
        with patch.object(tls, 'served_fingerprint', side_effect=tls.ssl.SSLCertVerificationError('expired')):
            with self.assertRaises(tls.ssl.SSLCertVerificationError):
                tls.verify(NAMES, 'same')

    def test_wrong_or_writable_mount_blocks(self):
        mounts = [{'Destination': '/var/www/certbot', 'Source': '/acme', 'RW': True}]
        with patch.object(tls, 'command', side_effect=[CID, json.dumps(mounts)]):
            with self.assertRaisesRegex(tls.Failure, 'mounts'):
                tls.nginx_container({'ACME_WEBROOT': '/acme', 'SSL_CERTIFICATE_HOST_DIR': '/certs'})

    def test_process_scan_blocks_orphaned_deployment(self):
        with patch.object(tls, 'command', return_value='docker compose --env-file x -f compose.production.yml build backend'):
            with self.assertRaises(tls.Busy):
                tls.ensure_no_active_work()

    def test_lock_contention_does_not_start_any_command(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            with (root / 'deploy.lock').open('w') as lock:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                with patch.object(tls, 'read_runtime', return_value=({'SSL_CERTIFICATE_HOST_DIR': d}, NAMES)), patch.object(tls, 'command') as cmd:
                    with self.assertRaises(tls.Busy):
                        tls.run(root)
                    cmd.assert_not_called()

    def test_backup_is_private_and_reuses_certificate_generation(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            certs = root / 'certs'
            certs.mkdir()
            (certs / 'account-key').write_text('private-fixture')
            tls.backup(root, certs, 'generation')
            target = root / 'backups/tls/generation.tar.gz'
            original = target.read_bytes()
            tls.backup(root, certs, 'generation')
            self.assertEqual(target.read_bytes(), original)
            self.assertEqual(target.stat().st_mode & 0o777, 0o600)
            self.assertEqual(target.parent.stat().st_mode & 0o777, 0o700)

    def test_command_timeout_is_failure_and_output_is_not_leaked(self):
        with patch.object(tls.subprocess, 'run', side_effect=subprocess.TimeoutExpired(['docker'], 1)):
            with self.assertRaisesRegex(tls.Failure, 'Timed out'):
                tls.command(['docker', 'start'], timeout=1)
        with patch.object(tls.subprocess, 'run', return_value=Mock(returncode=1, stdout=b'secret', stderr=b'token')):
            with self.assertRaises(tls.Failure) as context:
                tls.command(['docker', 'start'])
            self.assertNotIn('secret', str(context.exception))
            self.assertNotIn('token', str(context.exception))

    def test_staging_does_not_backup_or_reconcile(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            renewal = root / 'certs/renewal'
            renewal.mkdir(parents=True)
            content = 'authenticator = webroot\nserver = https://acme-v02.api.letsencrypt.org/directory\n'
            content += '\n'.join(n + ' = /var/www/certbot' for n in NAMES)
            (renewal / 'shop.example.conf').write_text(content)
            with patch.object(tls, 'read_runtime', return_value=({'SSL_CERTIFICATE_HOST_DIR': str(root / 'certs')}, NAMES)), patch.object(tls, 'ensure_no_active_work'), patch.object(tls, 'nginx_container', return_value=CID), patch.object(tls, 'renew') as renew, patch.object(tls, 'backup') as backup, patch.object(tls, 'reconcile') as reconcile:
                tls.run(root, dry_run=True)
                self.assertTrue(renew.call_args.args[2])
                backup.assert_not_called()
                reconcile.assert_not_called()

    def test_verify_only_creates_no_lock_or_working_files(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            with patch.object(tls, 'read_runtime', return_value=({'SSL_CERTIFICATE_HOST_DIR': d}, NAMES)), patch.object(tls, 'nginx_container'), patch.object(tls, 'disk_fingerprint', return_value='new'), patch.object(tls, 'verify'):
                tls.run(root, verify_only=True)
                self.assertEqual(list(root.iterdir()), [])


class InstallerTests(unittest.TestCase):
    def test_reinstall_is_idempotent_and_staging_does_not_enable_timer(self):
        with tempfile.TemporaryDirectory() as d:
            base = Path(d)
            root = base / 'application'
            (root / 'runtime').mkdir(parents=True)
            (root / 'runtime/.env.runtime').write_text('test-fixture')
            units = base / 'units'
            units.mkdir()
            source = base / 'source'
            (source / 'systemd').mkdir(parents=True)
            for name in ('renew-tls.py',):
                (source / name).write_bytes((HERE / name).read_bytes())
            (source / 'dotenv.py').write_text('fixture reader')
            for path in (HERE / 'systemd').iterdir():
                (source / 'systemd' / path.name).write_bytes(path.read_bytes())
            script = (HERE / 'install-tls-renewal.sh').read_text().replace('root=/opt/pet-shop-application', 'root=' + str(root)).replace('/etc/systemd/system/', str(units) + '/')
            installer = source / 'install.sh'
            installer.write_text(script)
            bindir = base / 'bin'
            bindir.mkdir()
            log = base / 'commands'
            for name, body in {'id': 'echo 0', 'systemd-analyze': 'exit 0', 'systemctl': 'echo "$*" >> "$TEST_LOG"', 'flock': 'exit 0'}.items():
                p = bindir / name
                p.write_text('#!/bin/sh\n' + body + '\n')
                p.chmod(0o755)
            env = dict(os.environ, PATH=str(bindir) + ':' + os.environ['PATH'], TEST_LOG=str(log))
            for _ in range(2):
                subprocess.run(['bash', str(installer)], check=True, env=env, capture_output=True)
            self.assertEqual(len(list(units.iterdir())), 2)
            self.assertEqual((root / 'maintenance/tls/renew-tls.py').read_bytes(), (HERE / 'renew-tls.py').read_bytes())
            self.assertNotIn('enable', log.read_text())
            subprocess.run(['bash', str(installer), '--enable'], check=True, env=env, capture_output=True)
            self.assertEqual(log.read_text().count('enable --now pet-shop-tls-renewal.timer'), 1)
            self.assertIn('Persistent=true', (units / 'pet-shop-tls-renewal.timer').read_text())
            self.assertIn('00,12:00:00 UTC', (units / 'pet-shop-tls-renewal.timer').read_text())


if __name__ == '__main__':
    unittest.main()
