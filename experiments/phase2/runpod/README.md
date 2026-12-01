# RunPod model server for the Edward pilot

The pod uses one 96 GB RTX PRO 6000 Blackwell Server Edition and `vllm/vllm-openai:v0.31.0`.
[`serve.sh`](serve.sh) pins the Qwen3.8-27B BF16 target and the public Inco DFlash2 draft to specific revisions.
`PIMAS_SPECULATOR=mtp` selects native two-token MTP for a comparison on the same target.

From WSL, generate the body for RunPod’s create-pod API with your SSH public key. The pod exposes TCP 22 and
uses `/workspace` for the checkpoint cache and model server files.

```bash
python3 experiments/phase2/runpod/pod-spec.py ~/.ssh/pimas_runpod_ed25519.pub > /tmp/pimas-pod.json
```

After creating the pod, set `POD_HOST` and `POD_SSH_PORT` from its direct SSH details. Store a dedicated bearer
key at `~/.config/pimas/runpod_vllm_api_key` with mode `0600`. Upload that key over SSH and start the server:

```bash
ssh_args=(-p "$POD_SSH_PORT" -i "$HOME/.ssh/pimas_runpod_ed25519" -o BatchMode=yes)
pod="root@$POD_HOST"
ssh "${ssh_args[@]}" "$pod" 'install -d -m 700 /workspace/pimas; umask 077; cat > /workspace/pimas/vllm_api_key' \
  < ~/.config/pimas/runpod_vllm_api_key
ssh "${ssh_args[@]}" "$pod" 'umask 077; cat > /workspace/pimas/serve.sh' < experiments/phase2/runpod/serve.sh
ssh "${ssh_args[@]}" "$pod" 'cd /workspace/pimas; nohup bash ./serve.sh </dev/null >vllm.log 2>&1 & echo $! >vllm.pid'
ssh "${ssh_args[@]}" -fNT -o ExitOnForwardFailure=yes -L 127.0.0.1:18100:127.0.0.1:8000 "$pod"
```

Once the tunnel responds, check the setup and run the six-task clean control with all three watchdog plug-ins:

```bash
export TASKS=experiments/phase2/runpod/tasks-6.txt N=6 K=1
bash experiments/phase2/run-pilot.sh --check-only control-rp
bash experiments/phase2/run-pilot.sh control-rp watchdog
```

The launcher uses the checkout’s usual Harbor configuration. If WSL cannot execute the Windows Docker
credential helper, use a separate `DOCKER_CONFIG` directory containing `{"auths":{}}` for these public images.
