"""Show a running app."""

from beyond_sdk import Sandbox

sandbox = Sandbox.create(http_ports=[3000], ttl=3600)
sandbox.files.write("/workspace/site/index.html", "<h1>Hello</h1>")

# -u: unbuffered, so the line we wait for is printed at once.
server = sandbox.jobs.start(
    ["python3", "-u", "-m", "http.server", "3000", "--directory", "/workspace/site"]
)
server.wait_for_output("Serving HTTP", timeout=30)

# A link to open in a browser. It works until the sandbox expires, in an hour.
link = sandbox.preview_url(port=3000)
print(link.url, link.expires_at)
