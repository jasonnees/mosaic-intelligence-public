"""Names for data payloads bound to one generated release."""
import hashlib

# These files follow independent revision lifecycles, or advertise the release.
INDEPENDENT = frozenset({
    'catalog.json', 'manifest.json', 'history.json', 'portfolio.json', 'cycles-source-audit.json', 'boomer-source.json',
})


def release_id_for(generated):
    if not isinstance(generated, str) or not generated:
        raise ValueError('Release generation is required')
    return hashlib.sha256(generated.encode('utf-8')).hexdigest()


def release_companions(names, release_id):
    """Map each canonical release payload to its generation-addressed companion."""
    return {name: f'releases/{release_id}/{name}' for name in sorted(set(names) - INDEPENDENT)}
