import importlib.util
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('ssh_release', Path(__file__).parents[1] / 'deploy/ssh-release.py')
release = importlib.util.module_from_spec(spec)
spec.loader.exec_module(release)

SHA = 'a' * 40
DIGEST = 'sha256:' + 'b' * 64
SCHEMA = 'c' * 64
OLD = 'old-app-id'
CANDIDATE = 'new-app-id'
OLD_NAME = 'siteflow-next-v1'
NAME = 'siteflow-next-ssh-' + SHA[:12]
PROBE = release.route_ready


class SshReleaseTests(unittest.TestCase):
    def setUp(self):
        temporary = self.enterContext(tempfile.TemporaryDirectory())
        self.root = Path(temporary)
        self.active = self.root / 'release.json'
        self.upstream = self.root / 'upstream.conf'
        self.old = {'app': {'name': OLD_NAME, 'port': 3101}, 'schemaHash': SCHEMA,
                    'containers': {release.runtime.DB: {'id': 'unchanged-db'}}}
        self.active.write_text(json.dumps(self.old))
        self.upstream.write_bytes(release.upstream(3101))
        self.enterContext(patch.object(release, 'UPSTREAM', self.upstream))
        self.enterContext(patch.object(release.runtime, 'ROOT', self.root))
        self.enterContext(patch.object(release.runtime, 'PUBLIC', 'https://siteflow.invalid'))
        self.enterContext(patch.object(release, 'require_capacity'))
        self.enterContext(patch.object(release, 'create_args', return_value=['docker', 'create']))
        self.enterContext(patch.object(release.runtime, 'signature', return_value={'mounts': []}))
        self.enterContext(patch.object(release.runtime, 'inspect',
                                       return_value={'Id': CANDIDATE, 'Image': 'new-image-id'}))
        self.enterContext(patch.object(release.runtime, 'ready'))
        self.events = []
        self.route = self.enterContext(patch.object(release, 'route_ready', side_effect=self.check_route))
        self.enterContext(patch.object(release, 'wait_for', side_effect=lambda check, port: check(port)))
        self.commands = self.enterContext(patch.object(release, 'run', side_effect=self.command))
        self.validation = self.enterContext(patch.object(release.runtime, 'validate', side_effect=self.validate))

    def command(self, args, **_options):
        self.events.append(tuple(args))
        if args[:2] == ['docker', 'create']:
            return CANDIDATE
        if args[:3] == ['docker', 'image', 'inspect']:
            return json.dumps([{'Id': 'new-image-id', 'RepoDigests': [release.REPOSITORY + '@' + DIGEST],
                                'Config': {'Labels': {'org.opencontainers.image.revision': SHA}}}])
        return ''

    def validate(self, name, _rec):
        cid = OLD if name == OLD_NAME else CANDIDATE
        return {'Id': cid, 'State': {'Running': True, 'Health': {'Status': 'healthy'}}}

    def check_route(self, port):
        self.events.append(('https', port))
        self.assertEqual(self.upstream.read_bytes(), release.upstream(port))

    def test_accepts_only_a_single_fixed_format_request(self):
        line = f'{SHA} {DIGEST} {SCHEMA}\n'.encode()
        self.assertEqual(release.request(io.BytesIO(line)), (SHA, DIGEST, SCHEMA))
        for bad in (line + b'x', line[:-1], line.replace(b'sha256:', b'latest:')):
            with self.assertRaisesRegex(RuntimeError, 'INVALID_RELEASE_REQUEST'):
                release.request(io.BytesIO(bad))

    def test_schema_change_stops_before_any_container_or_proxy_operation(self):
        with self.assertRaisesRegex(RuntimeError, 'DB_SCHEMA_CHANGED'):
            release.deploy(self.old, SHA, DIGEST, 'd' * 64)
        self.commands.assert_not_called()
        self.validation.assert_not_called()
        self.route.assert_not_called()
        self.assertEqual(json.loads(self.active.read_text()), self.old)

    def test_keeps_mysql_and_commits_management_record_after_https(self):
        release.deploy(self.old, SHA, DIGEST, SCHEMA)
        active = json.loads(self.active.read_text())
        self.assertEqual(active['app'], {'name': NAME, 'port': 3102})
        self.assertEqual(active['containers'][release.runtime.DB], self.old['containers'][release.runtime.DB])
        self.assertEqual(active['digest'], DIGEST)
        self.assertEqual(json.loads((self.root / 'release.previous.json').read_text()), self.old)
        self.assertLess(self.events.index(('https', 3102)), self.events.index(('docker', 'stop', '--time', '30', OLD)))

    def test_failed_candidate_does_not_switch_traffic(self):
        release.runtime.ready.side_effect = [None, RuntimeError('APP_NOT_READY')]
        with self.assertRaisesRegex(RuntimeError, 'APP_NOT_READY'):
            release.deploy(self.old, SHA, DIGEST, SCHEMA)
        self.assertEqual(self.upstream.read_bytes(), release.upstream(3101))
        self.assertNotIn(('nginx', '-s', 'reload'), self.events)
        self.assertIn(('docker', 'rm', '--force', CANDIDATE), self.events)
        self.assertEqual(json.loads(self.active.read_text()), self.old)

    def test_failed_https_switch_restores_previous_route_and_record(self):
        def route(port):
            self.check_route(port)
            if port == 3102:
                raise RuntimeError('HTTPS_ROUTE_NOT_READY')

        self.route.side_effect = route
        with self.assertRaisesRegex(RuntimeError, 'HTTPS_ROUTE_NOT_READY'):
            release.deploy(self.old, SHA, DIGEST, SCHEMA)
        self.assertEqual(self.events.count(('nginx', '-s', 'reload')), 2)
        self.assertLess(self.events.index(('https', 3102)), len(self.events) - 2)
        self.assertEqual(self.events[-2:], [('https', 3101), ('docker', 'rm', '--force', CANDIDATE)])
        self.assertEqual(json.loads(self.active.read_text()), self.old)

    def test_rollback_failure_preserves_both_containers(self):
        self.route.side_effect = [None, RuntimeError('NEW_FAILED'), RuntimeError('OLD_FAILED')]
        with self.assertRaisesRegex(RuntimeError, 'APP_ROLLBACK_FAILED'):
            release.deploy(self.old, SHA, DIGEST, SCHEMA)
        self.assertFalse(any(event[:2] in (('docker', 'rm'), ('docker', 'stop')) for event in self.events))

    def test_real_https_check_requires_the_expected_route(self):
        self.commands.side_effect = None
        self.commands.return_value = 'HTTP/2 200\r\nx-siteflow-release-port: 3102\r\n\r\n{"ok":true}'
        PROBE(3102)
        with self.assertRaisesRegex(RuntimeError, 'HTTPS_ROUTE_NOT_READY'):
            PROBE(3101)


if __name__ == '__main__':
    unittest.main()
