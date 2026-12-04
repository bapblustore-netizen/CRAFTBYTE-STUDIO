"""Deploy fast-forward releases of Craftbyte Studio on its GDATA host."""
import fcntl
import io
import json
import os
import re
import shutil
import sqlite3
import subprocess
import sys
import tarfile
import tempfile
import time
from contextlib import closing
from pathlib import Path
from urllib.request import urlopen

APP = Path("/opt/craftbyte-studio")
ROOT = Path("/opt/craftbyte-releases")
CURRENT = ROOT / "current"
GATE = ROOT / "gate.lock"
PENDING = ROOT / "pending"
FAILED = ROOT / "failed"
DB = Path("/var/lib/craftbyte-studio/studio.sqlite3")
LOCKED_TOOL = Path("/usr/local/sbin/craftbyte-autodeploy")
UNITS = Path("/etc/systemd/system")
SERVICE = "craftbyte-studio.service"
UPDATER = "craftbyte-autodeploy"
BRANCH = "game-workflow"
REPO = "https://github.com/bapblustore-netizen/CRAFTBYTE-STUDIO"
BASE = "154e75de5db68eb5c6611b957d3d8b1c7b811012"
LIVE = "http://127.0.0.1:18086"
ORIGIN = "https://studio.craftbyte.asia"
PYTHON = APP / ".venv/bin/python"
HOST_RULES = {
    "server.py": ("'::1'}:", f"'::1'}} and str(request.base_url).rstrip('/') != {ORIGIN!r}:"),
    "dist/app.js": ("&&!window.CRAFTBYTE_LOCAL", f"&&!window.CRAFTBYTE_LOCAL&&location.origin!=={ORIGIN!r}"),
}


def run(*args, **kwargs):
    return subprocess.run(args, check=True, **kwargs)


def git(*args):
    return run("git", "-C", APP, *args, stdout=subprocess.PIPE).stdout


def write(path, value, mode=0o644):
    tmp = path.with_name(path.name + ".new")
    tmp.write_text(value)
    tmp.chmod(mode)
    tmp.replace(path)


def apply_host(path, source):
    old, new = HOST_RULES[path]
    if source.count(old) != 1 or new in source:
        raise RuntimeError(f"Review the production origin rule in {path}")
    return source.replace(old, new)


def select(path):
    link = ROOT / "current.next"
    link.unlink(missing_ok=True)
    link.symlink_to(path)
    link.replace(CURRENT)


def healthy():
    for _ in range(18):
        try:
            with urlopen(LIVE + "/api/health", timeout=3) as response:
                result = json.load(response)
            if result["app"] == "craftbyte-studio" and result["ffmpeg"] and "ai_settings" in result:
                return
        except (OSError, ValueError, KeyError):
            pass
        time.sleep(1)
    raise RuntimeError("Studio health check failed")


def build(sha):
    final = ROOT / sha
    if final.is_dir():
        return final
    # Disallow Git symlinks/submodules and use only regular files from a Git archive.
    stage = Path(tempfile.mkdtemp(prefix="stage-", dir=ROOT))
    try:
        with tarfile.open(fileobj=io.BytesIO(git("archive", sha)), mode="r:") as archive:
            for member in archive:
                parts = Path(member.name).parts
                if (not parts or Path(member.name).is_absolute() or ".." in parts or
                    parts[0] in {".env", ".git", "storage", ".venv"} or
                    not (member.isdir() or member.isreg())):
                    raise RuntimeError("Unsupported release archive entry")
                archive.extract(member, stage, filter="data")
        stage.chmod(0o755)
        for name in HOST_RULES:
            path = stage / name
            path.write_text(apply_host(name, path.read_text()))
        # The unprivileged build only needs to write these three generated files.
        outputs = [stage / "dist" / name for name in (
            "affiliate-demo.mp4", "craftbyte-studio-source.zip", "craftbyte-shopee-extension.zip")]
        import pwd
        uid = pwd.getpwnam("nobody").pw_uid
        for path in outputs:
            path.touch()
            os.chown(path, uid, -1)
        opts = ["systemd-run", "--quiet", "--wait", "--pipe", "--collect",
                "-p", "User=nobody", "-p", "PrivateNetwork=yes", "-p", "PrivateTmp=yes",
                "-p", "PrivateDevices=yes", "-p", "ProtectSystem=strict", "-p", "ProtectHome=yes",
                "-p", "NoNewPrivileges=yes", "-p", "RuntimeMaxSec=12min", "-p", "MemoryMax=2G",
                "-p", "InaccessiblePaths=-/var/lib/craftbyte-studio -/var/lib/private -/etc/craftbyte-studio.env -/opt/craftbyte-studio/.env",
                "-p", "WorkingDirectory=" + str(stage),
                "-p", "ReadWritePaths=" + " ".join(map(str, outputs)),
                "-E", "PYTHONDONTWRITEBYTECODE=1", "-E", "CRAFTBYTE_DATA_DIR=/tmp/studio-test"]
        run(*opts, PYTHON, "build.py")
        suites = sorted((stage / "tests").glob("test_*.py"))
        if not suites:
            raise RuntimeError("No Studio test suites found")
        for suite in suites:
            run(*opts, PYTHON, "-m", "unittest", "discover", "-s", "tests", "-p", suite.name, "-q")
        if shutil.which("node"):
            run(*opts, "node", "tests/test_extension.cjs")
        for path in outputs:
            os.chown(path, 0, 0)
            path.chmod(0o644)
        if (APP / ".env").is_file():
            (stage / ".env").symlink_to(APP / ".env")
        stage.rename(final)
        return final
    finally:
        if stage.exists():
            shutil.rmtree(stage)


def busy():
    states = {
        "jobs": ("queued", "running"),
        "campaigns": ("queued", "preparing", "rendering", "distributing"),
        "muse_jobs": ("queued", "submitting", "polling", "downloading"),
        "publish_jobs": ("initializing", "uploading", "finishing", "publishing", "processing"),
    }
    with closing(sqlite3.connect(f"file:{DB}?mode=ro", uri=True)) as db:
        for table, values in states.items():
            fields = ",".join("?" for _ in values)
            sql = f"SELECT 1 FROM {table} WHERE json_extract(payload, '$.status') IN ({fields}) LIMIT 1"
            if db.execute(sql, values).fetchone():
                return True
    return False


def backup():
    target = ROOT / "before-switch.sqlite3"
    tmp = target.with_suffix(".new")
    tmp.unlink(missing_ok=True)
    tmp.touch(mode=0o600)
    with closing(sqlite3.connect(f"file:{DB}?mode=ro", uri=True)) as src, closing(sqlite3.connect(tmp)) as dst:
        src.backup(dst)
    tmp.replace(target)


def restore_database():
    with closing(sqlite3.connect(f"file:{ROOT}/before-switch.sqlite3?mode=ro", uri=True)) as src:
        with closing(sqlite3.connect(f"file:{DB}?mode=rw", uri=True)) as dst:
            src.backup(dst)


def restart(path):
    select(path)
    run("systemctl", "start", SERVICE)
    healthy()
    pid = run("systemctl", "show", "-p", "MainPID", "--value", SERVICE, capture_output=True).stdout.decode().strip()
    if Path(f"/proc/{pid}/cwd").resolve() != path:
        raise RuntimeError("Studio is running a different release")


def update():
    # Recover after interruption before the revision was committed. A post-reboot
    # database may have received writes, so never rewind it in this recovery path.
    if PENDING.exists():
        rev, old = PENDING.read_text().splitlines()
        previous = APP if old == BASE else ROOT / old
        run("systemctl", "stop", SERVICE)
        restart(previous)
        write(FAILED, rev)
        PENDING.unlink()
    previous = CURRENT.resolve(strict=True)
    last = BASE if previous == APP else previous.name
    ref = "refs/craftbyte-autodeploy/candidate"
    git("fetch", "--quiet", "--no-tags", REPO, f"+refs/heads/{BRANCH}:{ref}")
    sha = git("rev-parse", ref + "^{commit}").decode().strip()
    if sha == last or (FAILED.exists() and FAILED.read_text().strip() == sha):
        return
    git("merge-base", "--is-ancestor", last, sha)
    if git("diff", "--name-only", BASE, sha, "--", "requirements*.txt"):
        print("Dependency change requires a separately prepared environment", flush=True)
        write(FAILED, sha)
        return
    if busy():
        print("Studio is busy. Will check again.", flush=True)
        return
    try:
        candidate = build(sha)
    except Exception:
        write(FAILED, sha)
        raise
    with GATE.open("rb") as gate:
        try:
            fcntl.flock(gate, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            print("Waiting for an active request", flush=True)
            return
        if busy():
            return
        healthy()
        # Record intent before stopping even the first legacy process.
        write(PENDING, sha + "\n" + last)
        run("systemctl", "stop", SERVICE)
        snapshotted = False
        try:
            if busy():
                restart(previous)
                PENDING.unlink()
                return
            backup()
            snapshotted = True
            restart(candidate)
        except Exception:
            run("systemctl", "stop", SERVICE)
            if snapshotted:
                restore_database()
            restart(previous)
            write(FAILED, sha)
            PENDING.unlink()
            raise
        PENDING.unlink()
        FAILED.unlink(missing_ok=True)
        print(f"Studio verified and deployed {sha}", flush=True)
    for directory in ROOT.iterdir():
        if directory.is_dir() and re.fullmatch(r"[0-9a-f]{40}", directory.name) and directory not in (candidate, previous):
            shutil.rmtree(directory)


def install():
    healthy()
    ROOT.mkdir(mode=0o755, exist_ok=True)
    if not CURRENT.exists():
        for name in HOST_RULES:
            baseline = git("show", f"{BASE}:{name}").decode()
            if apply_host(name, baseline) != (APP / name).read_text():
                raise RuntimeError(f"Unexpected local changes in {name}. Review before installing.")
        select(APP)
    GATE.touch(mode=0o644)
    if Path(__file__).resolve() != LOCKED_TOOL:
        shutil.copyfile(__file__, LOCKED_TOOL)
        LOCKED_TOOL.chmod(0o755)
    drop = UNITS / (SERVICE + ".d")
    drop.mkdir(exist_ok=True)
    write(drop / "30-craftbyte-releases.conf",
          f"[Service]\nWorkingDirectory={CURRENT}\nEnvironment=CRAFTBYTE_DEPLOY_GATE={GATE}\nTimeoutStopSec=2h\n")
    write(UNITS / (UPDATER + ".service"), f"""[Unit]
Description=Deploy the reviewed Craftbyte Studio branch
After=network-online.target

[Service]
Type=oneshot
ExecStart=/usr/bin/python3 -I {LOCKED_TOOL} update
Environment=GIT_TERMINAL_PROMPT=0
TimeoutStartSec=3h
""")
    write(UNITS / (UPDATER + ".timer"), f"""[Unit]
Description=Check GitHub for Craftbyte Studio releases

[Timer]
OnActiveSec=5s
OnUnitInactiveSec=2min
AccuracySec=5s
Unit={UPDATER}.service

[Install]
WantedBy=timers.target
""")
    run("systemctl", "daemon-reload")
    run("systemctl", "enable", "--now", UPDATER + ".timer")
    print("Studio release timer enabled", flush=True)


if __name__ == "__main__":
    if sys.argv[1:] == ["install"]:
        install()
    elif sys.argv[1:] == ["update"]:
        with (ROOT / "deploy.lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            update()
    else:
        sys.exit("Use install or update")
