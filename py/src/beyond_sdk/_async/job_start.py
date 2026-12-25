"""``jobs.start``: what a failed one says, and stopping what an interrupted one began."""

from __future__ import annotations

import logging
import uuid
from dataclasses import dataclass
from functools import partial

import beyond_execd as execd
from beyond_execd import PtySize

from beyond_sdk._async.guest import AsyncGuest
from beyond_sdk._cleanup import CANCEL_LIMIT
from beyond_sdk._command_checks import Command, shell_hint
from beyond_sdk._engine_errors import change_error, may_have_run, translate
from beyond_sdk._io_async import ShieldedRequest, run_shielded
from beyond_sdk.errors import BeyondError, SpawnFailedError

_LOG = logging.getLogger("beyond_sdk")


@dataclass(frozen=True, slots=True, kw_only=True)
class StartOptions:
    """The options of ``jobs.start`` as the caller gave them."""

    pty: PtySize | None
    id: str | None
    name: str | None
    label: str | None
    stdin: bool | None
    hold: bool
    idempotency_key: str | None
    retain_bytes: int | None
    heartbeat: float | None


async def _send(
    jobs: execd.AsyncJobs, command: Command, options: StartOptions, job_id: str, key: str
) -> execd.AsyncPipedJob | execd.AsyncPtyJob:
    if options.pty is None:
        return await jobs.start(
            command.argv,
            id=job_id,
            name=options.name,
            cwd=command.cwd,
            env=command.env,
            stdin=options.stdin,
            hold=options.hold,
            idempotency_key=key,
            retain_bytes=options.retain_bytes,
            label=options.label,
            heartbeat=options.heartbeat,
        )
    # A terminal's input is always open: ``Jobs.start`` refuses ``stdin=False``.
    return await jobs.start(
        command.argv,
        pty=options.pty,
        id=job_id,
        name=options.name,
        cwd=command.cwd,
        env=command.env,
        stdin=None if options.stdin is None else True,
        hold=options.hold,
        idempotency_key=key,
        retain_bytes=options.retain_bytes,
        label=options.label,
        heartbeat=options.heartbeat,
    )


def _failed_start(
    guest: AsyncGuest, error: execd.ExecdError, job_id: str, program: str, *, sent: bool
) -> BeyondError:
    """``outcome_unknown`` with the job's ID if it may have begun."""
    if not sent:
        return translate(error, guest.error_context())
    made = change_error(
        error,
        guest.error_context(),
        f"the start of job {job_id}",
        f'Look for it with sandbox.jobs.get("{job_id}") before starting it again.',
        job_id=job_id,
    )
    return shell_hint(made, program) if isinstance(made, SpawnFailedError) else made


async def _kill(job: execd.AsyncJob) -> bool:
    try:
        return not await job.kill(grace=0)
    except (execd.ExecdError, BeyondError):
        return False


async def _find_and_kill(jobs: execd.AsyncJobs, job_id: str) -> bool:
    try:
        job = await jobs.get(job_id)
    except (execd.ExecdError, BeyondError):
        return False
    return await _kill(job)


async def _stop_started(
    guest: AsyncGuest,
    jobs: execd.AsyncJobs,
    attempt: ShieldedRequest[execd.AsyncPipedJob | execd.AsyncPtyJob],
    job_id: str,
    key: str,
    *,
    own_id: bool,
    interrupt: BaseException,
) -> None:
    """Stops what an interrupted start began, so that nothing is left running unannounced."""
    # A start that has not left is given up at once; one that has is heard out.
    outcome = await attempt.outcome_after_cancel(CANCEL_LIMIT if guest.front.sent(key) else 0.0)
    if isinstance(outcome, tuple):
        stopped = await _kill(outcome[0])
    elif not guest.front.sent(key) or (
        isinstance(outcome, execd.ExecdError) and not may_have_run(outcome)
    ):
        return
    else:
        # No answer. An ID the caller chose may name an older job, which is not ours to stop.
        stopped = own_id and await _find_and_kill(jobs, job_id)
    if stopped:
        interrupt.add_note(f"Job {job_id} had started, and was stopped.")
        return
    left = (
        f"Job {job_id} may be running: it could not be confirmed stopped. Look for it with "
        f'sandbox.jobs.get("{job_id}"), and kill() it.'
    )
    interrupt.add_note(left)
    _LOG.warning("%s", left)


async def start_job(
    guest: AsyncGuest, jobs: execd.AsyncJobs, command: Command, options: StartOptions
) -> execd.AsyncPipedJob | execd.AsyncPtyJob:
    """Starts a job. The ID is chosen here, so that a start with no answer can name its job.

    With the caller's own ``idempotency_key`` nothing is stopped: an earlier call may have started
    the job.

    Returns:
        The engine's handle.
    """
    own_id = options.id is None
    job_id = uuid.uuid4().hex[:16] if options.id is None else options.id
    key = uuid.uuid4().hex if options.idempotency_key is None else options.idempotency_key
    attempt: ShieldedRequest[execd.AsyncPipedJob | execd.AsyncPtyJob] = ShieldedRequest()
    guest.front.watch(key)
    try:
        return await attempt.run(partial(_send, jobs, command, options, job_id, key))
    except execd.ExecdError as error:
        sent = guest.front.sent(key)
        raise _failed_start(guest, error, job_id, command.program, sent=sent) from error
    except Exception:
        raise
    except BaseException as interrupt:
        if options.idempotency_key is None:
            await run_shielded(
                partial(
                    _stop_started,
                    guest,
                    jobs,
                    attempt,
                    job_id,
                    key,
                    own_id=own_id,
                    interrupt=interrupt,
                )
            )
        raise
    finally:
        guest.front.unwatch(key)
