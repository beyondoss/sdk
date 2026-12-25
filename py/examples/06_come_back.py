"""Come back later."""

from beyond_sdk import Sandbox

# Today: start something and keep the ID.
first = Sandbox.create(labels={"task": "import"}, ttl=86_400)
first.jobs.start(["sh", "-c", "sleep 5; echo imported 1200 rows"], id="import")

# Later, in another process: the ID is enough. A sandbox you connect to is
# never deleted for you (it is not a context manager).
sandbox = Sandbox.connect(first.id)
job = sandbox.jobs.get("import")
done = job.collect(text=True)  # waits if it is still running
print(done.end, done.stdout)

# Lost the ID? Find it by label.
for found in Sandbox.list(labels={"task": "import"}):
    print(found.id, found.state.status, found.expires_at)

sandbox.delete()
