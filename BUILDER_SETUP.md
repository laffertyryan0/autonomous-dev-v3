# Autonomous Builder

One OpenRouter key. One backlog. One hourly workflow.

## Set up

1. Copy .github/workflows/autonomous-builder.yml, TASKS.md and .aiderignore into your GitHub repository. Merge any existing backlog or ignore rules rather than replacing them. Use a private repository for private source code.
2. Create a key at https://openrouter.ai/keys and save it as the repository secret OPENROUTER_API_KEY in Settings → Secrets and variables → Actions. No repository variables are required.
3. In OpenRouter privacy settings (https://openrouter.ai/settings/privacy), disable content logging and training, and require ZDR only if available. The workflow requests zero data retention and denies data collection. Free-plan policy controls may be limited; confirm the selected endpoints satisfy your privacy policy before sending confidential code. If there are no eligible endpoints, the request should fail rather than knowingly relax the policy.
4. In GitHub Settings → Actions → General, allow GitHub Actions to create pull requests. Add an unindented unchecked task to TASKS.md and commit to the default branch.

Run Actions → Autonomous Builder → Run workflow once to test it. Review the proposed PR. The workflow never merges changes automatically.

## How it works

- Every hour at minute 7, check for a pending task and an existing builder PR.
- Use OpenRouter's automatic free-model router and Aider to implement one task.
- Detect and run npm test or pytest if recognized. Failed tests stop the PR. If neither is recognized, the PR explicitly says tests were not run and manual verification is required.
- Check off the proposed task in the PR (not directly on the default branch). Review code and task completion before merging.

For repositories with nonstandard dependencies or test runners, the automatic checks may be insufficient or fail. Passing tests does not prove that the task was completed correctly. Use your normal review and branch protections.

## Change the model later

Open .github/workflows/autonomous-builder.yml. Edit the single AI_MODEL line near the top. The current value, openrouter/openrouter/free, lets the free router choose a model automatically. To use a particular free model, copy its current model ID from https://openrouter.ai/collections/free-models, prefix it with openrouter/, and replace the value. Only the free router or named :free models are accepted. No external variables or extra API keys are needed.

## Operational limits

OpenRouter free quotas, available models and privacy policies can change. The router may choose different models on successive calls and may select a model unsuitable for Aider. The request-level privacy policy is configured in the workflow, but it must be supported and enforced by the provider; it is not verified by local tests. GitHub runner time can also incur charges: review your account's usage limits. Do not store sensitive data or credentials in the repository: .aiderignore is not a security sandbox.

Aider's output is not printed to Actions logs, but test output is. The coding step receives the API key; the test step does not. Generated code and dependency installs still execute on the runner, so use trusted repositories and do not expose production secrets. The starter uses major-version action tags and unpinned Aider installation for simplicity; pin reviewed versions for hardened deployment.

Disable the workflow in Actions to pause it. The starter is locally validated, not deployed or tested with a live API key.
