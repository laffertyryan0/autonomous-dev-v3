# Autonomous Builder

One backlog, one hourly workflow, automatic model selection, approval and merge.

## Set up

1. Copy .github/workflows/autonomous-builder.yml, TASKS.md and .aiderignore into your GitHub repository. Merge existing backlog or ignore rules. Use a private repository for private source code.
2. Add the repository secret OPENROUTER_API_KEY from https://openrouter.ai/keys (Settings → Secrets and variables → Actions).
3. Add the repository secret PR_REVIEW_TOKEN. Create a fine-grained personal access token at https://github.com/settings/personal-access-tokens/new, restricted to this repository, with Pull requests: Read and write. Use a GitHub identity with write access that is not the PR author (the builder PR author is github-actions[bot]). An approval using your personal token is attributed to your account, even though it is automated. A dedicated authorized reviewer identity is preferable. Rotate the secret when it expires. GitHub does not allow a PR author to approve its own PR, so this separate credential is necessary for actual automatic approvals.
4. In OpenRouter privacy settings (https://openrouter.ai/settings/privacy), disable prompt/output logging and training, and require ZDR only when available. The workflow requests no data collection, zero data retention and no provider fallback. Free-plan policy controls may be limited: verify that the selected endpoints satisfy your policy before sending confidential code.
5. In GitHub Settings → Actions → General, allow GitHub Actions to create and approve pull requests. In repository Settings → General, allow squash merging. The workflow will not bypass branch protection or required reviews/checks. Configure GitHub's normal merge requirements to match your intended setup.
6. Add an unindented unchecked task to TASKS.md and commit to the default branch. Run Actions → Autonomous Builder → Run workflow once.

## Two editable defaults

Both are near the top of the workflow. No repository variables are required.

    env:
      AI_MODEL: openrouter/openrouter/free
      AUTO_APPROVE_AND_MERGE: 'true'

The model selector defaults to OpenRouter's automatic free-model router. To use a particular free model, copy its model ID from https://openrouter.ai/collections/free-models and add the openrouter/ prefix. Only the free router or a named :free model is accepted.

Automatic approval and merge are enabled by default. Change the value to 'false' to disable both and require manual intervention. In that mode only the OpenRouter key is necessary.

## How it works

- Every hour at minute 7, check for a pending task and an existing builder PR.
- Use Aider to implement one task, then run a detected npm test or pytest suite. No manual test command or model configuration is required.
- If tests fail, no PR is opened. If no recognized suite is found, the PR explicitly requires manual verification and is not automatically approved or merged.
- If tests pass, create a PR. With automatic mode enabled, a separate job on a fresh runner confirms the PR's exact head commit, uses the reviewer token to submit a clearly labeled automated approval, then uses the repository's built-in token to attempt a squash merge of that same commit. The default branch is never directly pushed by the agent.
- If approval or merge fails, the PR stays open for manual resolution; subsequent scheduled runs wait. A successful merge updates the backlog and the next scheduled run advances.

This workflow performs immediate merging after its own tests, not GitHub's delayed auto-merge service. It does not override independent checks, code owner reviews, or repository rules. If required checks have not passed, the merge can be blocked. GitHub may require confirmation to start CI workflows for bot-created PRs. A token that cannot approve or a protected branch that cannot merge leaves a PR open instead of bypassing the requirement.

## Operational limits

Automatic approval is not a human or independent code review; it records that a detected test suite passed, not that the code is safe, secure, or complete. The automatic test detector only covers common npm and pytest projects. Passing tests (especially tests written by the agent itself) cannot guarantee correctness. Disable automatic merging for production-critical repositories, or enforce independent checks, protected paths and review rules. Do not grant the automation bypass permissions.

OpenRouter quotas, available models and privacy policies can change. Automatic free routing may choose different models on successive calls, including models unsuitable for Aider. The endpoint policy must be supported and enforced by the provider; it is not verified by local tests. GitHub-hosted runner use may incur charges. Review usage limits. Do not store sensitive data or credentials in the repository: .aiderignore is not a security sandbox.

Aider output is suppressed in Actions logs, but test output is not. The API key is only provided to the coding step; the reviewer token is only supplied to the review step on a separate runner that never executes proposed code. Tests and dependency installs execute generated code in the build job, which has repository write permissions for PR creation. This is not complete isolation. Use trusted repositories and no production secrets. Major-version action tags and unpinned Aider installation keep the starter simple; pin reviewed versions and strengthen isolation for production.

Disable the workflow in Actions to pause it. The starter is locally validated, not connected to a live GitHub repository or tested with real keys.
