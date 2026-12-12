"""Custom Harbor agent adapter extending Pi to load a local extension inside task containers."""

from __future__ import annotations

import os
import shlex
from pathlib import Path, PurePosixPath
from typing import override

from harbor.agents.installed.pi import Pi, PiOptions
from harbor.environments.base import BaseEnvironment
from harbor.models.agent.context import AgentContext
from pydantic import Field

PINNED_PI_VERSION = "1.8.0"


class RoutedPiOptions(PiOptions):
    extension_dir: str | None = Field(
        default=None,
        description="Local directory containing the Pi extension to upload into the task container.",
    )
    extension_entry: str = Field(
        default="index.ts",
        description="Entrypoint filename inside extension_dir.",
    )
    routed_config: str = Field(
        default="best",
        description="Config label for trace records (A, B, rules, llm, best).",
    )
    routed_engine: str = Field(
        default="rules",
        description="Routing engine name (rules or llm).",
    )
    routed_disabled: str = Field(
        default="0",
        description="Set to '1' to pin the initial model and disable routing.",
    )


class RoutedPi(Pi):
    """Pi adapter that pins Pi to 1.8.0, uploads a custom extension, and writes traces to /logs/agent."""

    options_model = RoutedPiOptions
    options: RoutedPiOptions

    _REMOTE_EXT_DIR = PurePosixPath("/tmp/harbor-routed-ext")
    _REMOTE_POLICY_DIR = PurePosixPath("/tmp/harbor-routed-policy")

    def __init__(self, *args, version: str | None = None, **kwargs):
        super().__init__(*args, version=version or PINNED_PI_VERSION, **kwargs)

    @override
    async def exec_as_agent(
        self,
        environment: BaseEnvironment,
        *,
        command: str,
        env: dict[str, str] | None = None,
        timeout_sec: int | None = None,
    ):
        # SWE-rebench images often set XDG_CONFIG_HOME=/workspace/.config, causing nvm's
        # installer to clone into $XDG_CONFIG_HOME/nvm instead of $HOME/.nvm.
        # Also normalize Harbor's "gemini" provider name to Pi's built-in "google" provider.
        merged_env = dict(env or {})
        merged_env.setdefault("ROUTED_CONFIG", str(self.options.routed_config))
        merged_env.setdefault("ROUTED_ENGINE", str(self.options.routed_engine))
        merged_env.setdefault("ROUTED_DISABLED", str(self.options.routed_disabled))
        merged_env.setdefault("ROUTED_TRACE_PATH", (self.environment_logs_dir / "routed-traces.jsonl").as_posix())
        # Ensure both GEMINI_API_KEY and OPENROUTER_API_KEY are available for mid-run switches
        for key_name in ("GEMINI_API_KEY", "OPENROUTER_API_KEY"):
            val = os.environ.get(key_name)
            if val and key_name not in merged_env:
                merged_env[key_name] = val

        if getattr(self, "_openrouter_pi_dir", None):
            merged_env.setdefault("PI_CODING_AGENT_DIR", self._openrouter_pi_dir)

        wrapped = f"unset XDG_CONFIG_HOME; export METHOD=script; {command.replace('--provider gemini ', '--provider google ')}"
        return await super().exec_as_agent(
            environment,
            command=wrapped,
            env=merged_env,
            timeout_sec=timeout_sec,
        )

    @override
    async def run(
        self,
        instruction: str,
        environment: BaseEnvironment,
        context: AgentContext,
    ) -> None:
        ext_dir = self.options.extension_dir or os.environ.get("PI_ROUTED_EXT_DIR")
        ext_entry = self.options.extension_entry or os.environ.get("PI_ROUTED_EXT_ENTRY", "index.ts")
        if ext_dir:
            local_dir = Path(ext_dir)
            if not local_dir.exists():
                raise FileNotFoundError(f"Extension directory not found: {local_dir}")
            await environment.exec(
                command=f"mkdir -p {shlex.quote(self._REMOTE_EXT_DIR.as_posix())}"
            )
            await environment.upload_dir(
                source_dir=local_dir,
                target_dir=self._REMOTE_EXT_DIR.as_posix(),
            )
            policy_dir = Path("policy")
            if policy_dir.exists():
                await environment.exec(
                    command=f"mkdir -p {shlex.quote(self._REMOTE_POLICY_DIR.as_posix())}"
                )
                await environment.upload_dir(
                    source_dir=policy_dir,
                    target_dir=self._REMOTE_POLICY_DIR.as_posix(),
                )
            self._extra_extension_arg = (self._REMOTE_EXT_DIR / ext_entry).as_posix()
        else:
            self._extra_extension_arg = None

        # Always configure both OpenRouter pool models (google/gemini-4-hydrogen and openai/gpt-5-nano)
        # with maxTokens=4096 and session-affinity caching headers so neither model triggers OpenRouter's
        # 943k/128k maxTokens credit-reservation HTTP 402 limit.
        openrouter_compat = {
            "thinkingFormat": "openrouter",
            "supportsStrictMode": True,
            "sendSessionAffinityHeaders": True,
        }
        models_list = [
            {
                "id": "google/gemini-4-hydrogen",
                "name": "Google: Gemini 4 Hydrogen",
                "reasoning": True,
                "input": ["text"],
                "cost": {"input": 1.5, "output": 7.5, "cacheRead": 0.075, "cacheWrite": 0.083333},
                "contextWindow": 1048576,
                "maxTokens": 4096,
                "compat": openrouter_compat,
            },
            {
                "id": "openai/gpt-5-nano",
                "name": "OpenAI: GPT-5 Nano",
                "reasoning": True,
                "input": ["text"],
                "cost": {"input": 0.05, "output": 0.4, "cacheRead": 0.005, "cacheWrite": 0},
                "contextWindow": 400000,
                "maxTokens": 4096,
                "compat": openrouter_compat,
            },
        ]
        if self.model_name and self.model_name.startswith("openrouter/"):
            req_id = self.model_name.split("/", 1)[1]
            if not any(m["id"] == req_id for m in models_list):
                models_list.append(
                    {
                        "id": req_id,
                        "name": req_id,
                        "reasoning": True,
                        "input": ["text"],
                        "cost": {"input": 0.05, "output": 0.4, "cacheRead": 0.005, "cacheWrite": 0},
                        "contextWindow": 400000,
                        "maxTokens": 4096,
                        "compat": openrouter_compat,
                    }
                )
        models_cfg = {
            "providers": {
                "openrouter": {
                    "baseUrl": "https://openrouter.ai/api/v1",
                    "apiKey": "$OPENROUTER_API_KEY",
                    "api": "openai-completions",
                    "models": models_list,
                }
            }
        }
        pi_dir = "/tmp/harbor-openrouter-pi"
        import json as _json
        await environment.exec(
            command=(
                f"mkdir -p {shlex.quote(pi_dir)} && "
                f"cat <<'EOF' > {shlex.quote(pi_dir + '/models.json')}\n"
                f"{_json.dumps(models_cfg, indent=2)}\nEOF"
            )
        )
        self._openrouter_pi_dir = pi_dir

        await super().run(instruction, environment, context)

    @override
    def build_cli_flags(self) -> str:
        flags = super().build_cli_flags()
        ext = getattr(self, "_extra_extension_arg", None)
        if ext:
            ext_flag = f"--extension {shlex.quote(ext)}"
            flags = f"{flags} {ext_flag}".strip() if flags else ext_flag
        return flags
