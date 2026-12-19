# Autonomous Builder — setup

One GitHub Actions workflow, Aider, a repository-backed backlog, and a model selector. No server, new database or automatic merging.

## Install

Copy .github/workflows/autonomous-builder.yml, TASKS.md, and .aiderignore into the root of your GitHub repository. Keep your existing backlog and merge ignore rules if those files already exist. Use a private repository if your source code is private. Make sure real credentials are not committed, and configure your normal .gitignore too.

In GitHub, open Settings → Secrets and variables → Actions.

Add the repository secret OPENROUTER_API_KEY using a key from https://openrouter.ai/keys. Add GROQ_API_KEY (https://console.groq.com/keys) only if you want to try Groq. Do not put secrets into the workflow or tasks.

Under Variables, configure:

| Name | Value |
| --- | --- |
| AI_MODEL | openrouter/nvidia/nemotron-3-ultra-550b-a55b:free |
| BUILDER_TEST_COMMAND | Your actual installation and verification command |

Example verification commands: npm ci && npm test (Node.js), or python -m pip install -r requirements.txt && python -m pytest (Python, if pytest is in project dependencies). Use a meaningful command; a placeholder that always succeeds does not verify your code. Tests and dependencies execute code, so use a trusted project and do not inject production secrets into this job.

In Settings → Actions → General → Workflow permissions, allow GitHub Actions to create pull requests. The workflow itself requests only contents and pull-request write access and never approves or merges a PR. Use default-branch protection and require review.

## Privacy before running

OpenRouter:
- Disable optional input/output logging in https://openrouter.ai/settings/privacy.
- Disable providers that train on prompts and choose strict zero data retention if accessible to your plan.
- The workflow also sends an explicit request-level policy: no endpoint data collection, ZDR required, and no provider fallback. Current free-plan routing controls may be limited. Confirm in your account that the policy is supported and enforced before submitting confidential source code. If a model has no eligible free endpoint, stop or switch to another eligible model/Groq instead of weakening privacy.
- Providers still process code remotely; zero retention does not mean local processing.

Groq:
- Enable Global Zero Data Retention in Groq's Data Controls first (see https://console.groq.com/docs/your-data).
- Switch AI_MODEL to groq/openai/gpt-oss-120b; no workflow edit needed.
- Use the free plan and check your account's current rate limits.

The ignore file reduces what Aider includes in its repository context but is not a filesystem or security sandbox. The API keys are exposed only to the coding step and the unused provider key is unset. Credentials are not persisted by checkout. Aider output and chat history are kept in temporary runner files instead of printed or uploaded. The test command still logs normally. Use additional isolation if you cannot trust your repository or generated code. These precautions do not guarantee confidentiality from GitHub, the model provider, or third-party tooling.

## Models

Change the repository variable AI_MODEL, not the workflow. The starter accepts named OpenRouter models ending in :free, OpenRouter's automatic free router, and three currently free-plan Groq model IDs.

| Example AI_MODEL | Purpose |
| --- | --- |
| openrouter/nvidia/nemotron-3-ultra-550b-a55b:free | Suggested first experiment; fixed model |
| openrouter/openrouter/free | Automatic free model selection; may vary between calls |
| groq/openai/gpt-oss-120b | Alternative for small iterative coding tasks |
| groq/openai/gpt-oss-20b | Lighter alternative |
| groq/qwen/qwen3.8-27b | Another Groq alternative |

Browse current models at https://openrouter.ai/collections/free-models and https://console.groq.com/docs/rate-limits. Models, quotas, and endpoint policies change. The named OpenRouter model is a candidate verified in the published catalog on 2026-12-19, not a benchmarked model or verified eligible ZDR endpoint. The full Aider model identifier includes the openrouter/ prefix. Strict policies can make some or all free endpoints unavailable.

For now the workflow intentionally refuses paid OpenRouter model IDs and unlisted Groq models to reduce accidental charges. Use a free-only provider account/key and no automatic paid upgrades. GitHub-hosted runner minutes and network resources can still cost money. Review your GitHub usage allowance and spending limits. No auto-failover to other providers is configured.

## First run

1. Add an easy, concrete task under Tasks with a top-level unchecked checkbox, such as adding a unit test for a known function. Use an unindented checkbox line; the indented examples are not active tasks. Use a single line per task.
2. Commit the files to the default branch.
3. Go to Actions → Autonomous Builder → Run workflow, on the default branch.
4. Review the proposed pull request. The task is checked off in the PR only, after a nonempty diff and passing configured verification. This does not prove that the task is fully implemented.
5. Merge only if correct. The subsequent hourly run proceeds to the next task.

If no tasks exist, no API calls or Aider installation occur. If the builder's ai-builder PR is open, the next run waits for review. A failed test or API error does not create a PR; the task remains unchecked and will be retried on the next schedule. If you close a PR without merging, stop or rewrite the task if you do not want a retry. Avoid naming your other branches ai-builder.

The schedule is at minute 7 of each hour (UTC, approximate). To pause, disable the workflow in GitHub Actions. There is no guarantee of exact scheduling or nonstop development. The 15-minute timeout and private repository runner allowance may limit the work. GitHub may require approval for workflows triggered by bot-created PRs.

## Validation and maintenance

The starter workflow is statically validated, not connected to a live GitHub repository, API key, or project test suite. Aider is installed from PyPI at runtime, and action dependencies use major version tags to keep this starter simple. Before production use, pin verified dependency versions/action commit SHAs, review the dependency supply chain and strengthen job isolation. No production deploy or auto-merge is included.

Docs: https://aider.chat/docs/llms/openrouter.html · https://aider.chat/docs/llms/groq.html · https://openrouter.ai/pricing · https://console.groq.com/docs/your-data
