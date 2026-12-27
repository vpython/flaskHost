"""do_build.sh must upload a new version without sending visitors to it.

gcloud and git are replaced by stand-ins that record how they were called.
"""
import os
import shutil
import subprocess
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parent.parent / 'do_build.sh'


@pytest.fixture
def build(tmp_path):
    shutil.copy(SCRIPT, tmp_path / 'do_build.sh')
    bin_dir = tmp_path / 'bin'
    bin_dir.mkdir()
    log = tmp_path / 'gcloud.log'

    def run(dirty='', fail_build=False, **env):
        (bin_dir / 'git').write_text(
            '#!/bin/sh\ncase "$1" in\n  rev-parse) echo abc1234;;\n'
            f'  status) printf "%s" "{dirty}";;\nesac\n')
        (bin_dir / 'gcloud').write_text(
            f'#!/bin/sh\necho "$@" >> "{log}"\n'
            + ('[ "$1" = builds ] && exit 1\n' if fail_build else '')
            + 'exit 0\n')
        for tool in ('git', 'gcloud'):
            (bin_dir / tool).chmod(0o755)
        result = subprocess.run(
            ['bash', 'do_build.sh'], cwd=tmp_path, capture_output=True, text=True,
            env={'PATH': f"{bin_dir}:{os.environ['PATH']}", **env})
        calls = log.read_text().splitlines() if log.exists() else []
        return result, calls
    return run


def deploy_call(calls):
    [call] = [c for c in calls if c.startswith('run deploy')]
    return call


def test_new_version_gets_no_traffic(build):
    result, calls = build()
    assert result.returncode == 0, result.stderr
    assert '--no-traffic' in deploy_call(calls)
    assert '--tag candidate' in deploy_call(calls)


def test_deploys_the_image_it_just_built(build):
    _, calls = build()
    [submit] = [c for c in calls if c.startswith('builds submit')]
    image = submit.split('--tag ')[1].split()[0]
    assert ':abc1234-' in image  # a name of its own, so older images stay for rollback
    assert f'--image {image}' in deploy_call(calls)


def test_runner_can_be_changed_with_the_same_deploy(build):
    url = 'https://storage.googleapis.com/rswvprunner/v9/untrusted/run.html'
    _, calls = build(RUNNER_URL=url)
    assert f'--update-env-vars PUBLIC_RUNNER_GUEST_URL={url}' in deploy_call(calls)


def test_wasm_runner_can_be_changed_too(build):
    url = 'https://storage.googleapis.com/wmvprunner/v9/index.html'
    _, calls = build(WASM_URL=url)
    assert deploy_call(calls).endswith(f'--update-env-vars PUBLIC_WASM_GUEST_URL={url}')


def test_both_runners_can_be_changed_at_once(build):
    _, calls = build(RUNNER_URL='https://r.example/run.html', WASM_URL='https://w.example/index.html')
    assert deploy_call(calls).endswith(
        '--update-env-vars PUBLIC_RUNNER_GUEST_URL=https://r.example/run.html,'
        'PUBLIC_WASM_GUEST_URL=https://w.example/index.html')


def test_runner_is_left_alone_by_default(build):
    _, calls = build()
    assert 'env-vars' not in deploy_call(calls)


def test_refuses_uncommitted_changes(build):
    result, calls = build(dirty=' M src/ide.js')
    assert result.returncode != 0
    assert calls == []


def test_failed_build_is_not_deployed(build, tmp_path):
    result, calls = build(fail_build=True)
    assert result.returncode != 0
    assert not [c for c in calls if c.startswith('run deploy')]
    assert not (tmp_path / 'VERSION').exists()
