"""A lock-only upgrade must still satisfy the supported direct requirements."""
from pathlib import Path

from packaging.requirements import Requirement
from packaging.utils import canonicalize_name

ROOT = Path(__file__).resolve().parents[1]


def packages(filename):
    for line in (ROOT / filename).read_text().splitlines():
        line = line.split('#', 1)[0].strip()
        if line and not line.startswith('-r '):
            yield Requirement(line)


def test_declared_dependencies_have_compatible_exact_pins():
    pins = {canonicalize_name(pkg.name): list(pkg.specifier) for pkg in packages('requirements-lock.txt')}
    for filename in ('requirements.txt', 'requirements-dev.txt'):
        for package in packages(filename):
            if package.marker and not package.marker.evaluate():
                continue
            pin, = pins[canonicalize_name(package.name)]
            assert pin.operator == '==' and '*' not in pin.version
            assert pin.version in package.specifier, f'{pin} conflicts with {package}'
