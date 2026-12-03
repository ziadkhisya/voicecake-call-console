"""Run the Worker locally on http://127.0.0.1:8787 with a fresh local database and disposable logins.

Logins are written to .dev/logins.json (git-ignored). Run `pnpm dev` in another terminal for the React app.
"""
import importlib.util
import json
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WORKER = ROOT / "worker"
STATE = ROOT / ".dev" / "d1"
spec = importlib.util.spec_from_file_location("fixtures", ROOT / "tests" / "fixtures.py")
fixtures = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fixtures)

package = fixtures.build_fixture_package("hmac")
shutil.rmtree(STATE, ignore_errors=True)
STATE.mkdir(parents=True)
seed = STATE.parent / "fixtures.sql"
seed.write_text(package["sql"], encoding="utf-8")
(STATE.parent / "logins.json").write_text(json.dumps(package["users"], indent=2), encoding="utf-8")
wrangler = [shutil.which("node") or "node", str(WORKER / "node_modules/wrangler/bin/wrangler.js")]
local = ["--local", "--persist-to", str(STATE)]
subprocess.run(wrangler + ["d1", "migrations", "apply", "voicecake-console-db", *local], cwd=WORKER, check=True, capture_output=True)
subprocess.run(wrangler + ["d1", "execute", "voicecake-console-db", *local, "--file", str(seed)], cwd=WORKER, check=True, capture_output=True)
print("Local database ready. Logins: .dev/logins.json", flush=True)
sys.exit(subprocess.call(wrangler + ["dev", *local, "--ip", "127.0.0.1", "--port", "8787",
                                     "--var", f"CREDENTIAL_PEPPER:{package['pepper']}"], cwd=WORKER))
