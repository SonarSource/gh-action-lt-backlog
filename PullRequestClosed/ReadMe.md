# PullRequestClosed

Move fixed Jira tickets using the "Merge" transition after merging the pull request. It would typically move a ticket from `APPROVED` to `DONE`.

If the PR is closed without being merged, then the action will try to use `Cancel issue` transition for issues created by `Jira Tech User GitHub` via `PullRequestCreated` automation. It will not close any other issues.

When a pull request is merged, the action can optionally assign a Jira fix version to linked issues that do not have one yet.

This action will attempt to move all tickets mentioned in the pull request title.

## Inputs

### `github-token`

Token to access the GitHub API. 

### `jira-user`

User to access the Jira API.

### `jira-token`

Token to access the Jira API.

### `is-eng-xp-squad`

Set to `true` only for repositories owned by Engineering Experience Squad. Do not use it anywhere else.

This parameter will resolve only issues created by automation, or bots.

### `fix-version`

Jira fix version name assigned to issues without fix version set. Example: `10.23`

Special value `autodetect-lowest` will use the lowest unreleased fix version for the given project.

This parameter is optional.

### `skip-in-validation`

Set to `true` to execute the `Close as Done` transition after the `Merge` transition (and fix version assignment) of a merged pull request. It would typically move a ticket from `IN VALIDATION` to `DONE`.

The value can be computed in the calling workflow, for example to skip validation only for pull requests with a specific label:

```yaml
skip-in-validation: ${{ contains(github.event.pull_request.labels.*.name, 'scheduled-remediation') }}
```

This parameter is optional. Default value is `false`.

## Outputs

None

## Prerequisites

Ask Engineering Experience Squad to "Add Jira GitHub tokens" to the Vault configuration of your repository. Example: [PREQ-92](https://sonarsource.atlassian.net/browse/PREQ-92)

## Example usage

File name: `.github/workflows/PullRequestClosed.yml`

```yaml
name: Pull Request Closed

on:
  pull_request:
    types: [closed]

jobs:
  PullRequestClosed_job:
    name: Pull Request Closed
    runs-on: sonar-xs
    permissions:
      id-token: write
      pull-requests: read
    # For external PR, ticket should be moved manually
    if: |
        github.event.pull_request.head.repo.full_name == github.repository
    steps:
      - id: secrets
        uses: SonarSource/vault-action-wrapper@v3
        with:
          secrets: |
            development/kv/data/jira user | JIRA_USER;
            development/kv/data/jira token | JIRA_TOKEN;
      - uses: sonarsource/gh-action-lt-backlog/PullRequestClosed@v2
        with:
          github-token: ${{secrets.GITHUB_TOKEN}}
          jira-user:    {{ fromJSON(steps.secrets.outputs.vault).JIRA_USER }}
          jira-token:   {{ fromJSON(steps.secrets.outputs.vault).JIRA_TOKEN }}
          fix-version:  autodetect-lowest   # Optional
          skip-in-validation: ${{ contains(github.event.pull_request.labels.*.name, 'scheduled-remediation') }}   # Optional

```
