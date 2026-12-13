#!/usr/bin/python3
"""Deploy one approved SiteFlow image on the host; never migrate MySQL."""
import fcntl
import importlib.util
import json
import os
from pathlib import Path
import re
import shutil
import signal
import sys
import tempfile
import time
from urllib.parse import urlsplit

spec = importlib.util.spec_from_file_location('manual_public', Path(__file__).with_name('manual-public.py'))
runtime = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runtime)
run, require = runtime.run, runtime.require
UPSTREAM = Path('/etc/nginx/siteflow-app-upstream.conf')
REPOSITORY = 'ghcr.io/syucream02/siteflow'


def request(stream):
    # Valid requests are 178 bytes including the newline. Reject trailing data.
    line = stream.read(179)
    match = re.fullmatch(rb'([a-f0-9]{40}) (sha256:[a-f0-9]{64}) ([a-f0-9]{64})\n', line)
    require(match is not None, 'INVALID_RELEASE_REQUEST')
    return tuple(field.decode('ascii') for field in match.groups())


def replace(path, content):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as stream:
        temporary = Path(stream.name)
        try:
            stream.write(content)
            stream.flush()
            os.fsync(stream.fileno())
            stream.close()
            os.replace(temporary, path)
        finally:
            temporary.unlink(missing_ok=True)


def upstream(port):
    return (f'proxy_pass http://127.0.0.1:{port};\n'
            f'set $siteflow_release_port {port};\n').encode('ascii')


def route_ready(port):
    host = urlsplit(runtime.PUBLIC).hostname
    response = run(['curl', '--disable', '--silent', '--fail', '--max-time', '5', '--noproxy', '*',
                    '--resolve', f'{host}:443:127.0.0.1', '--include', runtime.PUBLIC + '/api/ready'])
    headers, separator, body = response.partition('\r\n\r\n')
    require(separator and headers.splitlines()[0].split()[1] == '200' and
            re.findall(r'^x-siteflow-release-port:[ \t]*(\d+)[ \t]*\r?$', headers, re.I | re.M) == [str(port)] and
            json.loads(body).get('ok') is True, 'HTTPS_ROUTE_NOT_READY')


def wait_for(check, port):
    deadline = time.monotonic() + 45
    while time.monotonic() < deadline:
        try:
            check(port)
            return
        except (RuntimeError, OSError, ValueError):
            time.sleep(1)
    raise RuntimeError('READINESS_TIMEOUT_' + str(port))


def create_args(current, image, name, port):
    host = current['HostConfig']
    settings = runtime.signature(current)
    networks = current['NetworkSettings']['Networks']
    require(len(networks) == 1 and host['NetworkMode'] not in ('host', 'none', 'default', 'bridge') and
            not any(host.get(key) for key in ('Privileged', 'Devices', 'DeviceRequests', 'CapAdd', 'VolumesFrom')) and
            settings['readonly'] and settings['log'] == 'none' and settings['memory'] > 0 and
            current['Config']['User'] in ('node', '1000', '1000:1000'), 'UNSUPPORTED_APP_RUNTIME')
    options = ['docker', 'create', '--pull=never', '--name', name, '--network', next(iter(networks)),
               '--user', current['Config']['User'], '--publish', f'127.0.0.1:{port}:3000',
               '--memory', str(settings['memory']), '--memory-swap', str(settings['swap']),
               '--read-only', '--restart', 'no', '--log-driver', settings['log'],
               '--stop-timeout', str(current['Config'].get('StopTimeout') or 30)]
    for key, value in settings['env'].items():
        options.extend(['--env', f'{key}={value}'])
    for mount in current['Mounts']:
        # Docker can include tmpfs mount destinations in its mount listing.
        if mount['Type'] == 'tmpfs' and mount['Destination'] in (host.get('Tmpfs') or {}):
            continue
        require(mount['Type'] == 'bind' and not mount['RW'] and
                Path(mount['Source']).is_file() and ',' not in mount['Source'] and
                ',' not in mount['Destination'], 'UNSUPPORTED_APP_MOUNT')
        options.extend(['--mount', f"type=bind,source={mount['Source']},target={mount['Destination']},readonly"])
    for destination, flags in (host.get('Tmpfs') or {}).items():
        options.extend(['--tmpfs', f'{destination}:{flags}'])
    for item in settings['ulimits']:
        options.extend(['--ulimit', f"{item['Name']}={item['Soft']}:{item['Hard']}"])
    for key, option in (('CapDrop', '--cap-drop'), ('SecurityOpt', '--security-opt')):
        for item in host.get(key) or []:
            options.extend([option, item])
    return options + [image]


def require_capacity(current):
    available = next(int(line.split()[1]) for line in Path('/proc/meminfo').read_text().splitlines()
                     if line.startswith('MemAvailable:'))
    docker_root = run(['docker', 'info', '--format', '{{.DockerRootDir}}'])
    require(available * 1024 >= current['HostConfig']['Memory'] + 128 * 1024**2 and
            shutil.disk_usage(docker_root).free >= 2 * 1024**3, 'INSUFFICIENT_HOST_CAPACITY')


def switch(port):
    replace(UPSTREAM, upstream(port))
    run(['nginx', '-t'])
    run(['nginx', '-s', 'reload'])
    wait_for(route_ready, port)


def deploy(rec, sha, digest, schema):
    require(rec.get('schemaHash') == schema, 'DB_SCHEMA_CHANGED_MANUAL_RELEASE_REQUIRED')
    old_name, old_port = runtime.app_target(rec)
    require(old_port in (3101, 3102), 'INITIAL_SSH_RELEASE_SETUP_REQUIRED')
    require(UPSTREAM.is_file() and not UPSTREAM.is_symlink() and UPSTREAM.read_bytes() == upstream(old_port),
            'UPSTREAM_STATE_MISMATCH')
    current = runtime.validate(old_name, rec)
    db = runtime.validate(runtime.DB, rec)
    require(current['State']['Running'] and db['State']['Running'] and
            db['State']['Health']['Status'] == 'healthy', 'CURRENT_SERVICES_NOT_HEALTHY')
    runtime.ready(old_port)
    route_ready(old_port)
    if rec.get('sha') == sha and rec.get('digest') == digest:
        print('ALREADY_RELEASED')
        return

    require_capacity(current)
    port = 3102 if old_port == 3101 else 3101
    name = 'siteflow-next-ssh-' + sha[:12]
    image = REPOSITORY + '@' + digest
    options = create_args(current, image, name, port)
    run(['docker', 'pull', image], timeout=300)
    manifest, = json.loads(run(['docker', 'image', 'inspect', image]))
    require(image in manifest['RepoDigests'] and
            manifest['Config']['Labels']['org.opencontainers.image.revision'] == sha,
            'IMAGE_IDENTITY_MISMATCH')

    active = runtime.ROOT / 'release.json'
    candidate = None
    switching = False
    try:
        candidate = run(options)
        created = runtime.inspect(candidate)
        require(created['Id'] == candidate and created['Image'] == manifest['Id'], 'CANDIDATE_IMAGE_MISMATCH')
        expected = runtime.canonical_signature(runtime.signature(current))
        expected.update(id=candidate, image=manifest['Id'],
                        ports={'3000/tcp': [{'HostIp': '127.0.0.1', 'HostPort': str(port)}]})
        pending = {**rec, 'app': {'name': name, 'port': port}, 'sha': sha, 'digest': digest,
                   'containers': {runtime.DB: rec['containers'][runtime.DB], name: expected}}
        runtime.validate(name, pending)
        run(['docker', 'start', candidate])
        wait_for(runtime.ready, port)
        require(runtime.validate(name, pending)['State']['Running'], 'CANDIDATE_STOPPED')

        switching = True
        switch(port)
        replace(runtime.ROOT / 'release.previous.json', active.read_bytes())
        replace(active, (json.dumps(pending, indent=2) + '\n').encode())
    except Exception:
        if switching:
            try:
                switch(old_port)
            except Exception:
                # Both containers must remain available for manual recovery.
                raise RuntimeError('APP_ROLLBACK_FAILED_MANUAL_REVIEW') from None
            print('APP_ROLLED_BACK', file=sys.stderr)
        if candidate:
            # Only the ID returned by this release can be removed.
            try:
                run(['docker', 'rm', '--force', candidate])
            except Exception:
                print('CANDIDATE_CLEANUP_FAILED_MANUAL_REVIEW', file=sys.stderr)
        raise

    try:
        run(['docker', 'stop', '--time', '30', current['Id']], timeout=40)
    except Exception:
        print('PREVIOUS_APP_STOP_FAILED_MANUAL_REVIEW', file=sys.stderr)
    print('SSH_RELEASE_OK')


def main():
    sha, digest, schema = request(sys.stdin.buffer)
    runtime.guard()
    runtime.PUBLIC = runtime.configured_public_origin()
    with (runtime.ROOT / 'ssh-release.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        deploy(runtime.record(), sha, digest, schema)


if __name__ == '__main__':
    # A disconnected SSH client must not interrupt an in-progress switch.
    signal.signal(signal.SIGHUP, signal.SIG_IGN)
    try:
        main()
    except Exception as error:
        print(str(error) if isinstance(error, RuntimeError) else 'SSH_RELEASE_FAILED', file=sys.stderr)
        sys.exit(1)
