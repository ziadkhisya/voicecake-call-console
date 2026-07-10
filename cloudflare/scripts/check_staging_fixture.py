"""Check remote disposable verifier parity without printing verifier material."""

from __future__ import annotations

import argparse
import base64
import hmac
import hashlib
import json
import re
import shutil
import subprocess
from pathlib import Path

CLOUDFLARE = Path(__file__).resolve().parents[1]
NODE = shutil.which("node") or str(
    Path.home() / ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node.exe"
)
WRANGLER = CLOUDFLARE / "node_modules/wrangler/bin/wrangler.js"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sql", type=Path, required=True)
    parser.add_argument("--credentials", type=Path, required=True)
    args = parser.parse_args()
    line = next(line for line in args.sql.read_text(encoding="utf-8").splitlines() if "VALUES ('fixture-owner'" in line)
    verifier = re.findall(r"'((?:''|[^'])*)'", line)[-1].replace("''", "'")
    package = json.loads(args.credentials.read_text(encoding="utf-8"))
    parts = verifier.split("$")
    if parts[0] == "pbkdf2-sha256" and len(parts) == 4:
        _, iterations, encoded_salt, encoded_digest = parts
        salt = base64.urlsafe_b64decode(encoded_salt + "=" * (-len(encoded_salt) % 4))
        expected = base64.urlsafe_b64decode(encoded_digest + "=" * (-len(encoded_digest) % 4))
        actual = hashlib.pbkdf2_hmac(
            "sha256",
            f"{package['users']['owner']['password']}\0{package['pepper']}".encode(),
            salt,
            int(iterations),
            dklen=32,
        )
    elif parts[0] == "hmac-sha256" and len(parts) == 3:
        _, encoded_salt, encoded_digest = parts
        salt = base64.urlsafe_b64decode(encoded_salt + "=" * (-len(encoded_salt) % 4))
        expected = base64.urlsafe_b64decode(encoded_digest + "=" * (-len(encoded_digest) % 4))
        actual = hmac.new(
            package["pepper"].encode(),
            salt + package["users"]["owner"]["password"].encode(),
            hashlib.sha256,
        ).digest()
    else:
        raise ValueError("Unsupported fixture verifier")
    query = "SELECT credential_verifier = '" + verifier.replace("'", "''") + "' AS matches FROM users WHERE id = 'fixture-owner'"
    completed = subprocess.run(
        [
            NODE,
            str(WRANGLER),
            "d1",
            "execute",
            "voicecake-b8-staging-db",
            "--remote",
            "--command",
            query,
            "--json",
        ],
        cwd=CLOUDFLARE,
        check=True,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    payload = json.loads(completed.stdout)
    print(
        json.dumps(
            {
                "localPasswordMatchesSeed": actual == expected,
                "remoteVerifierMatchesSeed": bool(payload[0]["results"][0]["matches"]),
            }
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
