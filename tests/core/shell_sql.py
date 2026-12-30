"""Runs SQL through the real shell/db.py, for shellDatabase() in helpers.mjs.

The argument is the stage folder. Each line of stdin is {"sql", "params"}; each line of stdout is the result or {"error"}.
"""

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from shell import db  # noqa: E402

for line in sys.stdin.buffer:
    asked = json.loads(line)
    try:
        answer = db.run(asked["sql"], asked["params"], stage=Path(sys.argv[1]))
    except db.DbError as error:
        answer = {"error": str(error)}
    print(json.dumps(answer), flush=True)
