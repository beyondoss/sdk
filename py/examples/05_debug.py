"""See what went wrong."""

from datetime import UTC, datetime, timedelta

from beyond_sdk import CommandFailedError, Sandbox

with Sandbox.create() as sandbox:
    # A one-off command hands its output back, and can raise when it fails.
    try:
        sandbox.exec(["node", "-e", 'console.error("no such table"); process.exit(1)'], check=True)
    except CommandFailedError as error:
        print(error.exit_code, error.output_tail)

    # A background job's output is logged, and JSON lines can be searched.
    job = sandbox.jobs.start(
        ["node", "-e", 'console.log(JSON.stringify({level:"error",message:"card declined"}))'],
    )
    job.wait()

    with sandbox.logs(query="level:error", since="15m", context=3) as logs:
        for entry in logs:
            match entry.type:
                case "line":
                    print(entry.job, entry.line)
                case "exited":
                    print(entry.job, "exited with", entry.code)
                case "gap":
                    print(entry.job, "output was dropped here")
                case "started" | "unknown":
                    pass

    # Was it the machine? Memory use and out-of-memory kills, over the last hour.
    now = datetime.now(UTC)
    answer = sandbox.metrics(
        start=now - timedelta(hours=1), end=now, names=["oom_kills", "memory_used_bytes_max"]
    )
    for metric in answer.metrics:
        print(metric.name, metric.values)
