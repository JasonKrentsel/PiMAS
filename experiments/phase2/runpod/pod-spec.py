#!/usr/bin/env python3
"""Write the RunPod create-pod body for the PiMAS model server."""

import argparse
import json
from pathlib import Path
import shlex


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("public_key", type=Path, help="SSH public key file")
    parser.add_argument("--name", default="pimas-edward-pilot-96gb")
    args = parser.parse_args()
    key = args.public_key.read_text(encoding="utf-8").strip().split()
    if len(key) < 2 or key[0] != "ssh-ed25519":
        parser.error("supply an OpenSSH Ed25519 public key")
    public_key = shlex.quote(" ".join(key[:2]))

    bootstrap = f"""set -eu
if ! command -v sshd >/dev/null; then
  export DEBIAN_FRONTEND=noninteractive
  apt-get -o Acquire::Retries=3 update
  apt-get -o Acquire::Retries=3 install -y --no-install-recommends openssh-server
fi
install -d -m 700 /root/.ssh
install -d -m 755 /run/sshd
umask 077
printf '%s\\n' {public_key} > /root/.ssh/authorized_keys
ssh-keygen -A
exec /usr/sbin/sshd -D -e -o PasswordAuthentication=no -o KbdInteractiveAuthentication=no -o PermitRootLogin=prohibit-password -o AllowTcpForwarding=local -o PermitOpen=127.0.0.1:8000"""
    print(json.dumps({
        "name": args.name,
        "cloud": "SECURE",
        "gpu": {
            "id": "NVIDIA RTX PRO 6000 Blackwell Server Edition",
            "count": 1,
            "minCudaVersion": "13.0",
        },
        "image": "vllm/vllm-openai:v0.31.0",
        "disk": 35,
        "ports": ["22/tcp"],
        "mounts": {"persistent": {"size": 100, "path": "/workspace"}},
        "entrypoint": ["/bin/bash", "-lc"],
        "cmd": [bootstrap],
    }, indent=2))


if __name__ == "__main__":
    main()
