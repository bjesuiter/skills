"""Read session files line by line, including Codex rollouts compressed to .jsonl.zst."""

import shutil
import subprocess
from contextlib import contextmanager


def have_zstd():
    return shutil.which("zstd") is not None


@contextmanager
def open_lines(path):
    """Yield the file's lines as bytes. Raises OSError when decompression fails."""
    if path.suffix != ".zst":
        with path.open("rb") as stream:
            yield stream
        return
    process = subprocess.Popen(["zstd", "-dcq", str(path)], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    finished = False
    try:
        yield process.stdout
        finished = True
    finally:
        # A reader that stops early closes the pipe, so zstd's exit code only counts after a full read.
        process.stdout.close()
        code = process.wait()
    if finished and code:
        raise OSError(f"zstd failed for {path}")
