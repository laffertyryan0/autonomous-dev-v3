# Autonomous Builder

A repository that improves itself every hour using GitHub Actions, Aider, and OpenRouter. The AI implements tasks, maintains its own backlog, and automatically merges its pull requests by default. No local installation, server, or manually configured test commands are needed.

## Initial setup

### 1. Create the repository

Create a GitHub repository and copy these files into its default branch:

```text
.github/workflows/autonomous-builder.yml
.aiderignore
TASKS.md
README.md
```

Use a private repository if the source code is confidential. If copying this builder into an existing project, retain that project's code and merge any existing ignore rules.

### 2. Add an OpenRouter API key

1. Create an API key at [OpenRouter](https://openrouter.ai/keys).
2. In the GitHub repository, open **Settings → Secrets and variables → Actions → New repository secret**.
3. Name the secret `OPENROUTER_API_KEY` and paste the key as its value.

For paid models, add credits to OpenRouter and set a spending limit on the key. A $10 initial budget is a reasonable starting point. Keep automatic credit refill disabled if you want to control spending manually.

### 3. Enable automatic merging

In GitHub:

- Go to **Settings → Actions → General → Workflow permissions** and enable **Allow GitHub Actions to create and approve pull requests**. Save the setting. This allows the workflow to create pull requests; it does not record approvals.
- Go to **Settings → General → Pull Requests** and enable **Allow squash merging**. Enabling **Automatically delete head branches** is also recommended.
- Ensure the default branch's protection rules or rulesets do not require approving reviews if you want unattended merging. Other repository merge requirements still apply.

The workflow uses the built-in `GITHUB_TOKEN` for creating and merging pull requests. GitHub supplies this token automatically; no personal access token or `PR_REVIEW_TOKEN` secret is required. If upgrading from an older version, delete the old `PR_REVIEW_TOKEN` secret and revoke its personal access token if it is not used elsewhere.

### 4. Define the project

Edit `TASKS.md` to describe what the repository should become. For a new project, replace the existing example game backlog with your own goal.

```markdown
# Project backlog

## Goal

Describe the application or project you want to build.

## Working rules

- Keep changes focused and maintainable.
- Add or update tests when useful.
- Never commit secrets or credentials.

## Tasks

- [ ] Plan the initial implementation.
- [ ] Build the first working version.
- [ ] Identify and implement further improvements.
```

The builder can add, edit, and complete tasks itself. If the backlog is empty, it can identify another useful improvement.

### 5. Start the builder

Commit the files to the default branch. Open **Actions → Autonomous Builder → Run workflow**, select the default branch, and run it once.

Check the run log and the resulting pull request or merge. After that, GitHub schedules the workflow hourly at minute 7 (UTC). Scheduled runs may be delayed.

## Configuration

The only two settings you normally edit are at the top of `.github/workflows/autonomous-builder.yml`:

```yaml
env:
  AI_MODEL: openrouter/z-ai/glm-5.3:free
  AUTO_MERGE: 'true'
```

- **AI_MODEL:** Choose any compatible model from [OpenRouter](https://openrouter.ai/models). Prefix the OpenRouter model ID with `openrouter/`. Use a `:free` endpoint for free inference, or a paid model ID for more reliable capacity and potentially stronger coding performance. The same API key and workflow work with either, subject to model availability and privacy requirements.
- **AUTO_MERGE:** Leave `'true'` for autonomous operation. Set `'false'` to leave pull requests open for manual review and merging.

To change how often it runs, edit the cron schedule in the same file. No separate configuration service is required.

## How it works

Each run first attempts to finish an outstanding builder PR when automatic merging is enabled. Otherwise, Aider reads the backlog, implements an improvement, updates the backlog as appropriate, and proposes the resulting changes in a pull request. The workflow detects common npm and pytest suites and reports the results if available. A separate job attempts automatic squash merging.

Tests are advisory: missing, failed, or timed-out tests do not prevent automatic merging. Automatically merged changes receive no independent code review. The builder may introduce bugs; use a separate deployment process for production systems. The built-in GitHub token cannot publish workflow-file changes, so edit the workflow yourself. Merges made with this token do not normally trigger other push-based workflows or GitHub Pages builds.

## Cost and privacy

The workflow requests no provider data collection, zero data retention, and provider fallback through OpenRouter. Confirm that the selected endpoint honors these settings before sending confidential code. Keep prompt logging and training opt-ins disabled in [OpenRouter privacy settings](https://openrouter.ai/settings/privacy). Aider output is visible in GitHub Actions logs, and `.aiderignore` is not a security boundary. Never commit secrets or sensitive datasets.

Free models may be rate-limited. Paid models require credits and can also encounter capacity limits. Monitor [OpenRouter activity](https://openrouter.ai/activity) and GitHub Actions usage; private repositories may incur runner charges. Use a separate budget-limited API key for each project if desired.

## Troubleshooting

| Problem | What to check |
| --- | --- |
| Workflow is not listed | The YAML file is under `.github/workflows/` on the default branch, and Actions are enabled. |
| API error 429 | Free quota or provider capacity. Try again on the next run, or select another compatible model. |
| API error 402 | OpenRouter credits or the API key's spending limit. |
| No files changed | Inspect the Aider output for API or model errors. |
| No eligible endpoints | Check whether the model has a provider that meets the configured privacy restrictions. |
| PR stays open | Check the merge job, squash-merge setting, and repository merge requirements. |
| Workflow push rejected | Check whether the agent attempted to modify a protected workflow file. |

To stop the automation, open **Actions → Autonomous Builder → … → Disable workflow**.
