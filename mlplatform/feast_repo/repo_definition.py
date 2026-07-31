"""Feast repo entrypoint stub.

When Feast is installed, load views from features.communication.
Import path assumes feast apply cwd = mlplatform/feast_repo.
"""

try:
    from features.communication import child, communication_daily
except ImportError:  # pragma: no cover
    child = None
    communication_daily = None

__all__ = ["child", "communication_daily"]
