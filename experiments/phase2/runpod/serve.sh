#!/usr/bin/env bash
set -euo pipefail
umask 077

state=${PIMAS_RUNPOD_STATE:-/workspace/pimas}
target_revision=1d4bf0f2ff6012fd82039f2fa52739d0dd7c60c0
case ${PIMAS_SPECULATOR:-dflash2} in
  dflash2)
    speculative='{"method":"dflash","model":"incoai/Qwen3.8-27B-DFlash2","revision":"015e795645c74b1a0eeef3b570031fb62e769bc5","num_speculative_tokens":7}'
    ;;
  mtp)
    speculative='{"method":"mtp","num_speculative_tokens":2}'
    ;;
  *)
    printf 'PIMAS_SPECULATOR must be dflash2 or mtp.\n' >&2
    exit 2
    ;;
esac

VLLM_API_KEY=$(cat "$state/vllm_api_key")
: "${VLLM_API_KEY:?The RunPod model requires a nonempty bearer key}"
export VLLM_API_KEY CUDA_VISIBLE_DEVICES=0 VLLM_USE_FLASHINFER_SAMPLER=0
export HF_HOME="$state/hf_cache" VLLM_CACHE_ROOT="$state/vllm_cache"

exec vllm serve Qwen/Qwen3.8-27B \
  --revision "$target_revision" --tokenizer-revision "$target_revision" --dtype bfloat16 \
  --served-model-name qwen3.8-27b --tensor-parallel-size 1 \
  --gpu-memory-utilization 0.90 --max-model-len 131072 --max-num-seqs 32 \
  --max-num-batched-tokens 8192 --reasoning-parser qwen3 --enable-prefix-caching \
  --limit-mm-per-prompt '{"image":16,"video":0}' \
  --enable-auto-tool-choice --tool-call-parser qwen3_coder \
  --speculative-config "$speculative" --enable-prompt-tokens-details \
  --host 127.0.0.1 --port 8000
