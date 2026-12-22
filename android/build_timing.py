"""Export fixed, non-sensitive Android build stage timings for the current attempt."""
import json
import os
from pathlib import Path
import re
import sys

STAGES = (
    'dependencies', 'telegram', 'assets', 'ui-package', 'resources', 'native-compile',
    'dex', 'native-assemble', 'apk-package', 'runtime-stage', 'key',
    'arm64-align', 'arm64-sign', 'arm64-content',
    'universal-align', 'universal-sign', 'universal-content', 'ui-sign',
)


def millis(value):
    if not re.fullmatch(r'[0-9]{1,11}\.[0-9]{2,9}', value):
        raise ValueError
    seconds, fraction = value.split('.')
    return int(seconds) * 1000 + int((fraction + '0')[:3])


def report(lines, env):
    sha = env['GITHUB_SHA']
    run = int(env['GITHUB_RUN_ID'])
    attempt = int(env['GITHUB_RUN_ATTEMPT'])
    if not re.fullmatch('[0-9a-f]{40}', sha) or not 0 < run < 2**63 or not 0 < attempt < 2**31:
        raise ValueError
    order = list(STAGES)
    if not any(line.startswith('runtime-stage ') for line in lines):
        order.remove('runtime-stage')
    parsed = []
    for line in lines:
        name, wall, clock = line.split()
        parsed.append((name, millis(wall), millis(clock)))
    if (len(parsed) < 2 or parsed[-1][0] not in ('success', 'failed')
            or [row[0] for row in parsed[:-1]] != order[:len(parsed)-1]
            or parsed[-1][0] == 'success' and len(parsed) != len(order) + 1):
        raise ValueError
    stages = []
    for (name, start, tick), (following, end, stop) in zip(parsed, parsed[1:]):
        if not 0 <= stop - tick <= 600000 or abs((end-start) - (stop-tick)) > 2000:
            raise ValueError
        stages.append(dict(name=name, started_ms=start, ended_ms=end, duration_ms=stop-tick,
                           status='failed' if following == 'failed' else 'success'))
    return dict(schema=1, run=run, attempt=attempt, sha=sha, stages=stages)


if __name__ == '__main__':
    source = Path(sys.argv[1])
    if source.stat().st_size > 2048:
        raise ValueError
    result = report(source.read_text(encoding='ascii').splitlines(), os.environ)
    target = Path(os.environ['RUNNER_TEMP']) / 'timing.json'
    with target.open('x', encoding='ascii') as output:
        json.dump(result, output, separators=(',', ':'))
