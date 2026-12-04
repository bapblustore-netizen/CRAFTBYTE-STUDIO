"""Coordinate a single-worker Studio with its optional Linux release manager."""
from contextlib import contextmanager
import os


@contextmanager
def work_slot():
    path = os.environ.get("CRAFTBYTE_DEPLOY_GATE")
    if not path:
        yield True
        return
    import fcntl
    with open(path, "rb") as gate:
        try:
            fcntl.flock(gate, fcntl.LOCK_SH | fcntl.LOCK_NB)
        except BlockingIOError:
            yield False
        else:
            yield True
