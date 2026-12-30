"""Bounded process execution for independent production receiver jobs.

The child and its descendants share an isolated process group. On timeout we
terminate only that group, never the runner or another track. The caller
must re-read authenticated durable receipts before interpreting a retry.
"""
import os
import signal
import subprocess

def run_stage(command, *, timeout):
    with subprocess.Popen(command, start_new_session=True) as proc:
        try:
            return proc.wait(timeout=timeout)
        except subprocess.TimeoutExpired:
            try:
                os.killpg(proc.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            proc.wait()
            raise
