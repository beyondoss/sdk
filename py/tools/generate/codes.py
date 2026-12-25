"""Every error code: its class, its next step and what it carries.

The codes and which are retryable are the TypeScript SDK's (``ts/src/core/hints.ts``), which the
generator checks. The hints say the same in Python's spelling.
"""

from __future__ import annotations

from dataclasses import dataclass

from names import camel


@dataclass(frozen=True, slots=True)
class Field:
    name: str
    annotation: str
    default: str


@dataclass(frozen=True, slots=True)
class Code:
    code: str
    hint: str
    fields: tuple[Field, ...] = ()
    retryable: bool = False
    #: Also this builtin, so that a plain ``except`` for it catches the error.
    also: str = ""
    #: When the code's own name would shadow a builtin or say too little.
    named: str = ""

    @property
    def class_name(self) -> str:
        return self.named or f"{camel(self.code)}Error"


_UPDATE = "Send the same update() again: the change is saved and not yet in force."
_MODE = 'Pass outbound["mode"] allow_all, deny_all or allow_list, with "allow" only for allow_list.'
_LATER = "Wait a moment, then send it again."
_HOSTS = "Give a secret a list of host names in allowed_hosts, and a setting none."
_GENERATIONS = (
    "Change variables with sandbox.env or beyond.env_groups, which number each change for you."
)
_JOBID = "Use 1 to 64 characters of 0-9, a-z, _ and -."

CODES: tuple[Code, ...] = (
    Code("bad_input", "Fix the argument the message names.", also="ValueError"),
    Code("unauthenticated", "Set BEYOND_API_KEY, or pass api_key, with a key that is still valid."),
    Code("forbidden", "Use a key that has the permission for this action."),
    Code("unauthorized", "Use a key that has the permission for this action."),
    Code(
        "not_found",
        "Check the ID, name or path you passed, and that tenant_id names the right workspace.",
    ),
    Code("rate", "Slow down and try again after a moment.", retryable=True),
    Code("unavailable", "Try again after a moment.", retryable=True),
    Code("overloaded", "Try again after a moment: nothing was done.", retryable=True),
    Code(
        "timeout",
        "Check whether it took effect before repeating a change.",
        retryable=True,
        also="TimeoutError",
        named="RequestTimeoutError",
    ),
    Code("internal", "Try again. If it keeps happening, send support the request_id."),
    Code(
        "not_implemented",
        "Do this another way: it is not available here yet.",
        named="NotAvailableError",
    ),
    Code("idempotency_conflict", "Use a new idempotency_key, or repeat the first request exactly."),
    Code("paused", "Call sandbox.resume() first."),
    Code(
        "not_ready",
        "Wait until refresh() says the sandbox is active, then try again.",
        retryable=True,
    ),
    Code("not_supported", "Leave that change out, or make it on a sandbox you created yourself."),
    Code(
        "node_unavailable",
        "Try again in a moment: the sandbox's node is being recovered.",
        retryable=True,
    ),
    Code(
        "version_conflict", "Call refresh(), check the change still makes sense, then update again."
    ),
    Code("create_rate", "Wait a moment before creating more sandboxes.", retryable=True),
    Code("already_public", "Use sandbox.url(): a public sandbox needs no preview link."),
    Code("repo_connection_ambiguous", 'Pass repo["connection_id"].'),
    Code("repo_not_with_snapshot", "Pass either repo or a snapshot, not both."),
    Code(
        "shape_fixed_by_snapshot",
        "Leave out vcpus and memory_mb, then resize with update() after it starts.",
    ),
    Code("ports_invalid", "Pass up to 16 distinct ports; 8788 and 9444 are reserved."),
    Code("ports_not_applied", _UPDATE, retryable=True),
    Code("public_traffic_not_applied", _UPDATE, retryable=True),
    Code("outbound_mode_conflict", _MODE),
    Code("outbound_mode_invalid", _MODE),
    Code(
        "outbound_empty_allow_list",
        'Put an address or CIDR in outbound["allow"], or use mode deny_all.',
    ),
    Code(
        "outbound_entry_invalid",
        "List IP addresses or CIDRs. For a host name, give a secret an allowed_hosts.",
    ),
    Code(
        "outbound_private_range",
        'Narrow outbound["allow"] to public addresses: private ranges cannot be listed.',
    ),
    Code("outbound_too_many", 'Pass at most 100 entries in outbound["allow"]: use wider CIDRs.'),
    Code("outbound_needs_isolated", "Create the sandbox with private_networking=False."),
    Code("outbound_unsupported", "Leave out outbound: it cannot be limited here."),
    Code("outbound_not_applied", _UPDATE, retryable=True),
    Code("resources_pending", 'Call restart() to apply the new size, or use mode="filesystem".'),
    Code("snapshot_not_ready", "Wait until refresh() says the snapshot is ready."),
    Code("snapshot_failed", "Take a new one with sandbox.snapshot()."),
    Code("snapshot_limit", "Delete snapshots you no longer need, or raise max_snapshots."),
    Code("snapshot_rate", "Wait a moment before taking more snapshots.", retryable=True),
    Code("template_required", "Give the snapshot a template with set_template() first."),
    Code("template_fixed", "Take a new snapshot(): one keeps the first template it was given."),
    Code("repo_not_found", "Check the URL, and that a connection in the dashboard can read it."),
    Code("repo_connection_inactive", "Reconnect it in the dashboard, or pass another."),
    Code(
        "no_repository_build",
        "Build the template from a repository branch first: Template.build(name, repo=...).",
    ),
    Code("setup_invalid", "Pass setup commands of at most 16 KiB, without a NUL."),
    Code("env_name_reserved", "Rename the variable: the platform sets that name itself."),
    Code("env_too_large", "Send fewer or shorter variables."),
    Code("refs_invalid", 'Check the name in each {"from": ...} and ${...} reference.'),
    Code("from_with_fields", 'Give {"from": ...} alone, with no other field.'),
    Code(
        "secret_in_setting",
        "Make that variable a secret with allowed_hosts, or take the reference to a secret out.",
    ),
    Code(
        "value_not_sealed",
        "Set variables with env_vars or sandbox.env, which encrypt them, not beyond.api.",
    ),
    Code("allowed_hosts_invalid", _HOSTS),
    Code("allowed_hosts_required", _HOSTS),
    Code("in_url_invalid", "Leave out in_url on a setting: it is only for secrets."),
    Code("generation_invalid", _GENERATIONS),
    Code("generation_required", _GENERATIONS),
    Code(
        "would_expose",
        'Keep it secret by giving allowed_hosts, or delete it first and set it with "secret": False.',
    ),
    Code(
        "host_conflict",
        "Unlink the connection that already covers the host, with beyond.connections.unlink().",
    ),
    Code(
        "host_has_credential",
        "Use another host in allowed_hosts, or unlink the connection that covers it.",
    ),
    Code(
        "session_sandbox_env",
        "Change these variables through the agent session that owns the sandbox.",
    ),
    Code("key_changed", "Send the change again: it is then encrypted to the new key."),
    Code("outside_retention", "Pass a later start: nothing that old is kept."),
    Code(
        "cursor_query_mismatch",
        "Use a cursor only with the filters that made it, or start again without it.",
    ),
    Code(
        "output_too_large",
        "Run it with jobs.start() and read output(), or make it print less.",
        fields=(Field("job_id", "str | None", "None"),),
    ),
    Code(
        "precondition_failed",
        "Read the file again with stat(path, etag=True), then write with that etag.",
    ),
    Code("is_directory", "Give the path of a file; files.list() shows what a folder holds."),
    Code(
        "not_a_directory",
        "Give the path of a folder: part of this one is a file.",
        named="PathNotADirectoryError",
    ),
    Code("permission_denied", "Use a path that the sandbox's user may read or write."),
    Code("directory_not_empty", "Pass recursive=True to delete it with all it holds."),
    Code(
        "disk_full", "Free space in the sandbox, with files.delete() for one, then send it again."
    ),
    Code("invalid_archive", "Remove paths and links that lead outside the folder being copied."),
    Code(
        "archive_conflict",
        "Delete the file or folder in the way with files.delete(), then upload again.",
    ),
    Code("read_failed", "Read it again; if that fails too, call restart() on the sandbox."),
    Code("io", "Check the path and the sandbox's free disk space, then try again."),
    Code("too_large", "Send or ask for less at a time."),
    Code(
        "transport",
        "Check the network and base_url, and whether a change took effect before repeating it.",
        retryable=True,
        also="ConnectionError",
    ),
    Code("protocol", "Check base_url and any proxy in between."),
    Code(
        "endpoint",
        "Check the sandbox with refresh(), then try again; report status if it persists.",
    ),
    Code("not_offered", "Create a new sandbox: this one is too old to offer that call."),
    Code("sandbox_gone", "Create another one with Sandbox.create()."),
    Code("session_ended", "Get a new handle with Sandbox.connect(id), then try again."),
    Code("name_taken", "Kill the job that holds the name, or pick another name."),
    Code("retain_over_budget", "Ask for fewer retain_bytes, or remove() running jobs."),
    Code("job_ended", "Read it with info() and output(), or start a new job with jobs.start()."),
    Code("job_starting", _LATER),
    Code("no_stdin", "Start the job with stdin=True."),
    Code("mark_mismatch", "Get the job that has this id now with jobs.get(id)."),
    Code("no_terminal", "Start the job with pty to use a terminal."),
    Code("no_terminal_free", "Remove a terminal job you no longer need, then start again."),
    Code("terminal_stalled", "Let the program read its input, then send it again."),
    Code("terminal_hung_up", "Start another job: this terminal is closed."),
    Code(
        "terminal_has_no_eof",
        'Send the character "\\u0004" with stdin.write() instead of stdin.close().',
    ),
    Code(
        "unsupported_signal", "Use SIGHUP, SIGINT, SIGQUIT, SIGUSR1, SIGUSR2, SIGTERM or SIGKILL."
    ),
    Code("invalid_job_id", _JOBID),
    Code("invalid_job_name", _JOBID),
    Code("invalid_retain_bytes", "Pass retain_bytes of at least 8 MiB."),
    Code(
        "invalid_idempotency_key",
        "Use 1 to 128 characters of 0-9, A-Z, a-z and . _ : - in idempotency_key.",
    ),
    Code("invalid_pty", "Pass cols and rows from 1 to 1024."),
    Code("invalid_notify", "Check the url and token in notify."),
    Code("spawn_failed", "Check that the program and cwd exist in the sandbox."),
    Code("too_many_writes", "Wait for earlier stdin writes before sending more."),
    Code("search_busy", _LATER),
    Code("retiring", _LATER),
    Code(
        "plan_limit",
        "Delete what you no longer need, or raise the limit with beyond.limits.increase().",
        fields=(
            Field("limit", "str | None", "None"),
            Field("max", "int | None", "None"),
            Field("used", "int | None", "None"),
        ),
    ),
    Code(
        "start_failed",
        "Delete that sandbox with delete(), fix the cause, then create another.",
        fields=(Field("sandbox_id", "str", '""'),),
    ),
    Code(
        "fork_failed",
        "Fork again once the cause is fixed. Delete any child listed in sandbox_ids.",
        fields=(Field("sandbox_id", "str", '""'),),
    ),
    Code(
        "action_refused",
        "Read sandbox.state.last_failure, then try again if it still makes sense.",
        fields=(Field("operation", "LifecycleOperation", '"unknown"'),),
    ),
    Code(
        "action_timed_out",
        "It may still happen. Call refresh() before trying again.",
        fields=(Field("operation", "LifecycleOperation", '"unknown"'),),
    ),
    Code(
        "change_not_applied",
        "Send the same change again, without ttl, to put it in force.",
        fields=(Field("saved", "tuple[str, ...]", "()"),),
    ),
    Code(
        "wait_timeout",
        "Wait again with a longer limit, or check the state later: the work carries on.",
        fields=(Field("waited", "float", "0.0"),),
        also="TimeoutError",
        named="WaitTimeoutError",
    ),
    Code(
        "conflict",
        "Read the current state, then decide whether to try again.",
        fields=(Field("volume_id", "str | None", "None"),),
    ),
    Code(
        "volume_in_use",
        "Delete the sandbox in sandbox_id first, or fork it to get a copy of the volume.",
        fields=(
            Field("volume_id", "str", '""'),
            Field("sandbox_id", "str", '""'),
        ),
    ),
    Code(
        "snapshot_in_use",
        "Delete the sandboxes created from it first.",
        fields=(Field("sandboxes", "int", "0"),),
    ),
    Code(
        "snapshot_tagged",
        "Remove its tags with remove_tag() or set_tags([]) first.",
        fields=(Field("tags", "tuple[str, ...]", "()"),),
    ),
    Code(
        "build_in_progress",
        "Wait for the builds with wait(), or delete them.",
        fields=(Field("builds", "int", "0"),),
    ),
    Code(
        "build_failed",
        "Read output_tail and reason, fix the cause, then build again with a new idempotency_key.",
        fields=(
            Field("reason", "BuildErrorCode", '"unknown"'),
            Field("exit_code", "int | None", "None"),
            Field("output_tail", "str | None", "None"),
        ),
    ),
    Code(
        "invalid_env_var",
        "Fix the variable named by key; reason says which rule.",
        fields=(
            Field("key", "str", '""'),
            Field("reason", "EnvVarReason", '"unknown"'),
        ),
    ),
    Code(
        "generation_conflict",
        "Read the variables again, then repeat the change.",
        fields=(
            Field("key", "str | None", "None"),
            Field("next_generation", "int | None", "None"),
        ),
    ),
    Code(
        "node_key_changed",
        "Check that base_url and tenant_id are yours, then set node_key to the key you expect.",
        fields=(
            Field("expected_key", "str", '""'),
            Field("offered_key", "str", '""'),
            Field("expected_tenant_id", "str | None", "None"),
            Field("offered_tenant_id", "str", '""'),
        ),
    ),
    Code(
        "job_not_found",
        "List the jobs with jobs.list(), in the scope it was started in: jobs.scope(name).",
        fields=(Field("job_id", "str", '""'),),
    ),
    Code(
        "job_exists",
        "Reach that job with jobs.get(job_id), or start with another id.",
        fields=(Field("job_id", "str", '""'),),
    ),
    Code(
        "job_running",
        "Stop it with kill(), or wait() for it to end, then remove() it.",
        fields=(Field("job_id", "str", '""'),),
    ),
    Code(
        "key_conflict",
        "Use a new idempotency_key, or repeat the first command exactly to get its job.",
        fields=(Field("job_id", "str", '""'),),
    ),
    Code(
        "stdin_closed",
        "Start the job with stdin=True, and write before calling stdin.close().",
        fields=(
            Field("reason", "str", '"closed"'),
            Field("written", "int | None", "None"),
        ),
    ),
    Code(
        "gap",
        "Send the bytes from position written first, with stdin.write_at(written, data).",
        fields=(Field("written", "int | None", "None"),),
    ),
    Code(
        "output_lost",
        'Read on without gaps: errors="ignore" and count chunk.dropped, or start with more retain_bytes.',
        fields=(
            Field("lost_bytes", "int", "0"),
            Field("offset", "int", "0"),
        ),
    ),
    Code(
        "ended_before_output",
        "Read output_tail, exit_code and signal to see why the job ended.",
        fields=(
            Field("job_id", "str", '""'),
            Field("exit_code", "int | None", "None"),
            Field("signal", "str | None", "None"),
            Field("output_tail", "str", '""'),
        ),
    ),
    Code(
        "command_failed",
        "Read output_tail, exit_code and signal to see why it failed.",
        fields=(
            Field("exit_code", "int | None", "None"),
            Field("signal", "str | None", "None"),
            Field("output_tail", "str | None", "None"),
            Field("job_id", "str | None", "None"),
        ),
    ),
    Code(
        "outcome_unknown",
        "Check whether it took effect before sending it again: nothing is sent twice for you.",
        fields=(Field("job_id", "str | None", "None"),),
    ),
    Code(
        "command_timeout",
        "Pass a longer timeout, or run it with jobs.start(), which has no time limit.",
        fields=(
            Field("timeout", "float", "0.0"),
            Field("stdout", "str", '""'),
            Field("stderr", "str", '""'),
        ),
        also="TimeoutError",
        named="CommandTimeoutError",
    ),
    Code(
        "invalid_query",
        "Fix the query at the position in at.",
        fields=(Field("at", "int | None", "None"),),
    ),
    Code(
        "unknown",
        "Upgrade the SDK; api_code is a code it does not know.",
        fields=(Field("api_code", "str", '""'),),
        named="UnknownCodeError",
    ),
)
