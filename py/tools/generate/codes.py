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
_JOBID = "Use a short id of 0-9, a-z, _ and -."

CODES: tuple[Code, ...] = (
    Code("bad_input", "Fix the argument the message names.", also="ValueError"),
    Code("unauthenticated", "Set BEYOND_API_KEY, or pass api_key, with a key that is still valid."),
    Code("forbidden", "Use a key that has the permission for this action."),
    Code(
        "unauthorized",
        "Use a key that has the permission for this action, and check tenant_id if you set one.",
    ),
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
    Code("card_required", "Add a card in the dashboard, then send it again."),
    Code("already_public", "Use sandbox.url(): a public sandbox needs no preview link."),
    Code("agent_not_deployed", "Deploy that agent, then repeat the call."),
    Code("repo_connection_ambiguous", 'Pass repo["connection_id"].'),
    Code("repo_not_with_snapshot", "Pass either repo or a snapshot, not both."),
    Code(
        "shape_fixed_by_snapshot",
        "Leave out vcpus and memory_mb, then resize with update() after it starts.",
    ),
    Code("region_unknown", "Pass a region the message lists, or leave region out."),
    Code(
        "region_mismatch",
        "Leave region out: a snapshot or template brings its own. A volume must be in the "
        "sandbox's region.",
    ),
    Code("ports_invalid", "Pass distinct ports that are not reserved, and not too many."),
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
    Code("outbound_too_many", 'Pass fewer entries in outbound["allow"]: use wider CIDRs.'),
    Code("outbound_needs_isolated", "Create the sandbox with private_networking=False."),
    Code("outbound_unsupported", "Leave out outbound: it cannot be limited here."),
    Code("outbound_not_applied", _UPDATE, retryable=True),
    Code("resources_pending", 'Call restart() to apply the new size, or use mode="filesystem".'),
    Code("snapshot_not_ready", "Wait until refresh() says the snapshot is ready."),
    Code("snapshot_failed", "Take a new one with sandbox.snapshot()."),
    Code("template_required", "Give the snapshot a template with set_template() first."),
    Code("template_fixed", "Take a new snapshot(): one keeps the first template it was given."),
    Code("repo_not_found", "Check the URL, and that a connection in the dashboard can read it."),
    Code("repo_connection_inactive", "Reconnect it in the dashboard, or pass another."),
    Code(
        "no_repository_build",
        "Build the template from a repository branch first: Template.build(name, repo=...).",
    ),
    Code("setup_invalid", "Pass shorter setup commands, without a NUL."),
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
        "Keep it secret by giving allowed_hosts, or delete it first and set it "
        'with "secret": False.',
    ),
    Code(
        "host_conflict",
        "Unlink the connection that already covers the host, with sandbox.connections.unlink().",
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
    Code(
        "stdin_taken",
        "Stop writing, or write again to take the input back.",
    ),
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
    Code("invalid_retain_bytes", "Pass a larger retain_bytes."),
    Code(
        "invalid_idempotency_key",
        "Use a short idempotency_key of 0-9, A-Z, a-z and . _ : - only.",
    ),
    Code("invalid_pty", "Pass cols and rows above 0, the size of a real terminal."),
    Code("invalid_notify", "Check the url and token in notify."),
    Code("spawn_failed", "Check that the program and cwd exist in the sandbox."),
    Code("too_many_writes", "Wait for earlier stdin writes before sending more."),
    Code("search_busy", _LATER),
    Code("retiring", _LATER),
    Code(
        "plan_limit",
        "Delete or pause what you no longer need, or ask for more with "
        "beyond.support_requests.create().",
        fields=(
            Field("limit", "CountedLimit | None", "None"),
            Field("max", "int | None", "None"),
            Field("used", "int | None", "None"),
            Field("pay_cents", "int | None", "None"),
            Field("next_max", "int | None", "None"),
        ),
    ),
    Code(
        "start_failed",
        "Check whether the sandbox remains before deleting it. "
        "Fix the cause before creating another.",
        fields=(
            Field("connection_id", "str | None", "None"),
            Field("sandbox_id", "str", '""'),
        ),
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
        "Check the IDs left after the wait before retrying. "
        "Failed installation may remove a new sandbox.",
        fields=(
            Field("connection_id", "str | None", "None"),
            Field("waited", "float", "0.0"),
        ),
        also="TimeoutError",
        named="WaitTimeoutError",
    ),
    Code(
        "conflict",
        "Read the current state, then decide whether to try again.",
        fields=(
            Field("connection_id", "str | None", "None"),
            Field("volume_id", "str | None", "None"),
        ),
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
        'Read on without gaps: errors="ignore" and count chunk.dropped, or start with '
        "more retain_bytes.",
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
            Field("result", "ExecResult | None", "None"),
            Field("oom_killed", "bool | None", "None"),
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
            Field("oom_killed", "bool | None", "None"),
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


#: What each error is, for its class's docstring. When it happens and what to do are the hint.
MEANINGS: dict[str, str] = {
    "bad_input": "An argument or a setting cannot be used as given.",
    "unauthenticated": "There is no API key, or the key is not valid.",
    "forbidden": "The key lacks the permission for this action.",
    "unauthorized": "The key may not do this.",
    "not_found": "What the call names does not exist, or not where this key can see it.",
    "rate": "Too many requests were made in a short time.",
    "unavailable": "The service cannot answer right now.",
    "overloaded": "The service has more work than it can take.",
    "timeout": "A request got no answer within its time limit.",
    "internal": "Something failed inside Beyond.",
    "not_implemented": "The call is not available here yet.",
    "idempotency_conflict": "An idempotency key was used again for a different request.",
    "paused": "The sandbox is paused, and the call needs it running.",
    "not_ready": "The sandbox is not ready for the call yet.",
    "not_supported": "This sandbox does not take that change.",
    "node_unavailable": "The machine that runs the sandbox cannot be reached for now.",
    "version_conflict": "What you were changing has changed since you read it.",
    "create_rate": "Sandboxes are being created faster than your plan allows.",
    "card_required": "The workspace has no card, so nothing new can start in it.",
    "already_public": "The sandbox is public, so it needs no preview link.",
    "agent_not_deployed": "The workspace has not deployed that agent.",
    "repo_connection_ambiguous": "More than one connection can read the repository.",
    "repo_not_with_snapshot": "A repository and a snapshot were both given.",
    "shape_fixed_by_snapshot": "A size was given where the snapshot fixes it.",
    "region_unknown": "There is no such region.",
    "region_mismatch": "A snapshot, template or volume is in another region.",
    "ports_invalid": "The ports to publish cannot be used.",
    "ports_not_applied": "New ports were saved and are not in force yet.",
    "public_traffic_not_applied": "A change of public traffic is saved and not in force yet.",
    "outbound_mode_conflict": "The outbound rules say two things at once.",
    "outbound_mode_invalid": "The outbound mode is not one there is.",
    "outbound_empty_allow_list": "An outbound allow list has nothing in it.",
    "outbound_entry_invalid": "An outbound entry is not an IP address or a CIDR.",
    "outbound_private_range": "An outbound entry covers private addresses.",
    "outbound_too_many": "An outbound allow list has too many entries.",
    "outbound_needs_isolated": "Outbound rules need a sandbox without private networking.",
    "outbound_unsupported": "Outbound connections cannot be limited here.",
    "outbound_not_applied": "New outbound rules were saved and are not in force yet.",
    "resources_pending": "A new size waits for a restart, and the call needs it applied.",
    "snapshot_not_ready": "The snapshot is still being captured.",
    "snapshot_failed": "The capture of a snapshot failed.",
    "template_required": "The snapshot needs a template for this.",
    "template_fixed": "The snapshot already belongs to another template.",
    "repo_not_found": "No connection can read the repository.",
    "repo_connection_inactive": "The connection to the code host no longer works.",
    "no_repository_build": "The template has no build from a repository branch to follow.",
    "setup_invalid": "The setup commands cannot be used.",
    "env_name_reserved": "A variable has a name that the platform sets itself.",
    "env_too_large": "The variables are too many or too long.",
    "refs_invalid": "A reference to another variable cannot be resolved.",
    "from_with_fields": "A variable taken from a group has other fields too.",
    "secret_in_setting": "A setting is built from a secret, which would expose it.",
    "value_not_sealed": "A variable was sent without being encrypted.",
    "allowed_hosts_invalid": "A variable's allowed_hosts cannot be used.",
    "allowed_hosts_required": "A secret has no allowed_hosts.",
    "in_url_invalid": "in_url was given for a setting.",
    "generation_invalid": "A variable's version number is wrong.",
    "generation_required": "A variable's version number is missing.",
    "would_expose": "The change would let programs read a stored secret.",
    "host_conflict": "Another linked connection already covers the host.",
    "host_has_credential": "A connection already puts a credential on requests to the host.",
    "session_sandbox_env": "The sandbox's variables belong to an agent session.",
    "key_changed": "The key that secrets are encrypted to was replaced.",
    "outside_retention": "The time asked for is older than what is kept.",
    "cursor_query_mismatch": "A cursor was used with filters other than its own.",
    "output_too_large": "A command printed more than one answer can carry.",
    "precondition_failed": "The file changed since you read it.",
    "is_directory": "The path is a folder, and the call needs a file.",
    "not_a_directory": "Part of the path is a file, and the call needs a folder.",
    "permission_denied": "The sandbox's user may not use the path.",
    "directory_not_empty": "The folder to delete still holds something.",
    "disk_full": "The sandbox's disk is full.",
    "invalid_archive": "An archive to unpack cannot be read, or leads outside its folder.",
    "archive_conflict": "Something in the sandbox is in the way of an upload.",
    "read_failed": "A file in the sandbox could not be read.",
    "io": "Reading or writing in the sandbox failed.",
    "too_large": "More was sent or asked for than one call can carry.",
    "transport": "The connection failed, so no answer came.",
    "protocol": "The answer was not one this SDK can read.",
    "endpoint": "The sandbox's own service did not answer as it should.",
    "not_offered": "This sandbox is too old to offer the call.",
    "sandbox_gone": "The sandbox no longer exists.",
    "session_ended": "The handle's session with the sandbox has ended.",
    "name_taken": "A running job already has the name.",
    "retain_over_budget": "Running jobs already keep too much output to keep this much more.",
    "job_ended": "The job has ended, and the call needs it running.",
    "job_starting": "The job is still starting.",
    "no_stdin": "The job was started without stdin.",
    "stdin_taken": "Another writer took over the job's stdin.",
    "mark_mismatch": "Another job has this ID now.",
    "no_terminal": "The job has no terminal.",
    "no_terminal_free": "The sandbox has no terminal left to give.",
    "terminal_stalled": "The program is not reading what was sent to its terminal.",
    "terminal_hung_up": "The job's terminal is closed.",
    "terminal_has_no_eof": "A terminal has no end of input that can be closed.",
    "unsupported_signal": "The signal cannot be sent.",
    "invalid_job_id": "The job ID has characters or a length it cannot have.",
    "invalid_job_name": "The job name has characters or a length it cannot have.",
    "invalid_retain_bytes": "retain_bytes is too small.",
    "invalid_idempotency_key": "The idempotency key has a length or characters it may not.",
    "invalid_pty": "The terminal size cannot be used.",
    "invalid_notify": "The notification settings cannot be used.",
    "spawn_failed": "The program could not be started.",
    "too_many_writes": "Too many writes to stdin are waiting.",
    "search_busy": "Too many searches are running in the sandbox.",
    "retiring": "The sandbox's service is being replaced.",
    "plan_limit": "Your plan's limit is reached.",
    "start_failed": "A sandbox failed to start or install a required credential.",
    "fork_failed": "A copy did not start, so the fork failed.",
    "action_refused": "A change was accepted and the sandbox then refused it.",
    "action_timed_out": "A change got no confirmation in time.",
    "change_not_applied": "A change was saved and is not in force yet.",
    "wait_timeout": "The time given to wait ran out.",
    "conflict": "The call clashes with the current state.",
    "volume_in_use": "A sandbox has the volume.",
    "snapshot_in_use": "Sandboxes made from the snapshot still exist.",
    "snapshot_tagged": "The snapshot has tags.",
    "build_in_progress": "Builds of the template are unfinished.",
    "build_failed": "A build failed.",
    "invalid_env_var": "A variable breaks a rule.",
    "generation_conflict": "A variable was changed by someone else first.",
    "node_key_changed": "The API offers another encryption key or workspace than expected.",
    "job_not_found": "There is no such job.",
    "job_exists": "A job with this ID already exists.",
    "job_running": "The job is running, and the call needs it ended.",
    "key_conflict": "An idempotency key was used again for a different command.",
    "stdin_closed": "The job's stdin takes no more input.",
    "gap": "Bytes are missing between what was written and what was sent next.",
    "output_lost": "Part of a job's output is no longer kept.",
    "ended_before_output": "The job ended before it printed what was waited for.",
    "command_failed": "A command ended with a failure.",
    "outcome_unknown": "It is not known whether the change took effect.",
    "command_timeout": "A command ran longer than its time limit.",
    "invalid_query": "A search query cannot be read.",
    "unknown": "An error with a code that is newer than this SDK.",
}

#: What each field of an error holds, by its name, or by ``code.name`` where one name means two.
FIELDS: dict[str, str] = {
    "job_id": "The job's ID.",
    "output_too_large.job_id": "The job that runs the command, or ``None``.",
    "outcome_unknown.job_id": "The job the change was for, or ``None``.",
    "command_failed.job_id": "The job the command ran as, or ``None``.",
    "result": "What the command did, when ``exec`` or ``shell`` raised this, else ``None``.",
    "limit": "Which of your numbers it is, or ``None``. ``support_requests.create`` takes it.",
    "max": "How many you may have, or ``None``.",
    "used": "How many you have, without this request, or ``None``.",
    "pay_cents": "This much more paid, in US cents, raises ``max`` to ``next_max``. Else ``None``.",
    "next_max": "The ``max`` that paying ``pay_cents`` reaches, or ``None``.",
    "sandbox_id": "The affected sandbox. A failed installation may already have removed it.",
    "fork_failed.sandbox_id": "The sandbox or copy that failed.",
    "volume_in_use.sandbox_id": "The sandbox that has the volume.",
    "operation": "Which change.",
    "saved": "The names of the arguments that were saved.",
    "waited": "How many seconds the call waited.",
    "connection_id": "The cloud connection that blocked startup, or ``None``.",
    "conflict.volume_id": "The volume that already has the name, or ``None``.",
    "volume_id": "The volume.",
    "sandboxes": "How many sandboxes use it.",
    "tags": "The tags on it.",
    "builds": "How many builds are unfinished.",
    "build_failed.reason": "What kind of failure.",
    "exit_code": "What it exited with, or ``None``.",
    "oom_killed": "As ``ExecResult.oom_killed``.",
    "output_tail": "The end of the output, or ``None``.",
    "invalid_env_var.key": "The variable.",
    "reason": "Which rule was broken.",
    "stdin_closed.reason": "Why it takes no more.",
    "key": "The variable that was changed first, or ``None``.",
    "next_generation": "The version the next write of it takes, or ``None``.",
    "expected_key": "The key that was expected, base64.",
    "offered_key": "The key the API offers, base64.",
    "expected_tenant_id": "The workspace that was expected, or ``None``.",
    "offered_tenant_id": "The workspace the API names.",
    "written": "How many bytes of input were written, or ``None``.",
    "lost_bytes": "How many bytes are gone.",
    "offset": "Where the gap starts in the output.",
    "signal": "The signal that ended it, or ``None``.",
    "timeout": "The time limit, in seconds.",
    "stdout": "What it printed to stdout before the limit.",
    "stderr": "The same for stderr, then the sandbox's own ``command exceeded its timeout``.",
    "at": "Where in the query the fault is, or ``None``.",
    "api_code": "The API's own code.",
}
