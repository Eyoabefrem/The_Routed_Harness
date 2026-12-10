#!/usr/bin/env bash
set -euo pipefail

CONFIG="${1:?Usage: run_config.sh <A|B|rules|llm|best> <task_id> [jobs_dir]}"
TASK_ID="${2:?Usage: run_config.sh <A|B|rules|llm|best> <task_id> [jobs_dir]}"
JOBS_DIR="${3:-runs/${CONFIG}}"

export SSL_CERT_FILE
SSL_CERT_FILE="$(python3 -c 'import certifi; print(certifi.where())')"
export PYTHONPATH="."

if [ -f ".env" ]; then
  set -a
  # shellcheck disable=SC1091
  . ./.env
  set +a
fi

STRONG_MODEL="gemini/gemini-4-hydrogen"
CHEAP_MODEL="openrouter/openai/gpt-5-nano"

case "${CONFIG}" in
  A)
    MODEL="${STRONG_MODEL}"
    ENGINE="rules"
    DISABLED="1"
    ;;
  B)
    MODEL="${CHEAP_MODEL}"
    ENGINE="rules"
    DISABLED="1"
    ;;
  rules)
    MODEL="${STRONG_MODEL}"
    ENGINE="rules"
    DISABLED="0"
    ;;
  llm)
    MODEL="${STRONG_MODEL}"
    ENGINE="llm"
    DISABLED="0"
    ;;
  best)
    MODEL="${STRONG_MODEL}"
    ENGINE="${BEST_ENGINE:-rules}"
    DISABLED="0"
    ;;
  *)
    echo "Unknown config: ${CONFIG}" >&2
    exit 1
    ;;
esac

harbor run \
  --repo https://huggingface.co/datasets/ibragim-bad/SWE-rebench-V2.1-harbor \
  --dataset swe-rebench-v2.1 \
  --include-task-name "${TASK_ID}" \
  --agent "scripts.harbor_pi_routed:RoutedPi" \
  --ak "extension_dir=plugin/src" \
  --ak "extension_entry=index.ts" \
  --ak "routed_config=${CONFIG}" \
  --ak "routed_engine=${ENGINE}" \
  --ak "routed_disabled=${DISABLED}" \
  --model "${MODEL}" \
  --jobs-dir "${JOBS_DIR}" \
  --env-file ".env" \
  --n-concurrent 1
