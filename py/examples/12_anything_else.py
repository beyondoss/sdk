"""Do anything else on Beyond."""

from beyond_sdk import Beyond, NotFoundError

beyond = Beyond()

# Every operation, typed from the API's spec.
for app in beyond.api.apps.list().data:
    print(app.id, app.name)

try:
    beyond.api.snapshots.get("0123456789abc")
except NotFoundError as error:  # the same errors as everywhere else
    print(error.hint)
