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

Jira fix version assigned to issues without fix version set. It can be a fixed version name, for example `10.23`, or one of these autodetection strategies:

| Value                   | Selected fix version                                                                                       |
|-------------------------|------------------------------------------------------------------------------------------------------------|
| `autodetect-lowest`     | The lowest unreleased version of the Jira project.                                                         |
| `autodetect-highest`    | The highest unreleased version of the Jira project.                                                        |
| `autodetect-build-file` | The unreleased version matching the `version` from the target branch build file. Requires a checkout, see [below](#autodetect-build-file). |

Only versions that are not released and not archived are used. Versions are compared numerically by each part, not alphabetically, so `1.5` is lower than `1.10`, and `2.38.2` is lower than `2.57`. A prerelease is lower than its release, for example `8.32-M1` is lower than `8.32`.

`autodetect-lowest` and `autodetect-highest` do not work well when a project has unreleased versions for several branches. For example, with `2.57` for `master` and `2.38.2` for an LTA backport branch, `autodetect-lowest` always selects `2.38.2` and `autodetect-highest` always selects `2.57`, whatever the target branch of the pull request. Use `autodetect-build-file` in this case.

This parameter is optional.

#### `autodetect-build-file`

The action reads the project version from the target branch:

1. `version` property from `gradle.properties`, for example `version=2.57-SNAPSHOT`.
2. When `gradle.properties` does not exist, the project `<version>` from `pom.xml`, for example `<version>5.36-SNAPSHOT</version>`. The `<version>` of `<parent>` and of dependencies is ignored.

Both files are read from the root of the workspace. The `-SNAPSHOT` suffix is removed. The action then selects the lowest unreleased Jira version that is equal to or higher than the build version and has the same major and minor version:

| Build version     | Unreleased Jira versions | Selected fix version | Reason                                            |
|-------------------|--------------------------|----------------------|---------------------------------------------------|
| `2.57-SNAPSHOT`   | `2.38.2`, `2.57`         | `2.57`               | Exact match on `master`                           |
| `2.38.2-SNAPSHOT` | `2.38.2`, `2.57`         | `2.38.2`             | Exact match on the LTA branch                     |
| `2.55-SNAPSHOT`   | `2.55.1`, `2.57`         | `2.55.1`             | `2.55` is already released, next bugfix of `2.55` |
| `2.56-SNAPSHOT`   | `2.38.2`, `2.57`         | none                 | No unreleased version for `2.56`                  |

When no version matches, the fix version is not set.

This strategy needs the target branch to be checked out before this action runs. The job also needs the `contents: read` permission. When none of the build files exists, the action fails and asks for the checkout step, but it still moves the Jira issues. When the build file has no numeric project version, for example `${revision}` in `pom.xml`, the action also fails and still moves the Jira issues. See the [example](#example-with-autodetect-build-file) below.

### `skip-in-validation`

Set to `true` to execute the `Close as Done` transition after the `Merge` transition. It would typically move a ticket from `IN VALIDATION` to `DONE`.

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
          jira-user:    ${{ fromJSON(steps.secrets.outputs.vault).JIRA_USER }}
          jira-token:   ${{ fromJSON(steps.secrets.outputs.vault).JIRA_TOKEN }}
          fix-version:  autodetect-lowest   # Optional

```

### Example with `autodetect-build-file`

The checkout step and the `contents: read` permission are required by `autodetect-build-file`.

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
      contents: read      # Required by the checkout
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
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          ref: ${{ github.event.pull_request.base.ref }}   # Target branch of the pull request
          sparse-checkout: |                              # Optional: check out only the build files
            /gradle.properties
            /pom.xml
          sparse-checkout-cone-mode: false
      - uses: sonarsource/gh-action-lt-backlog/PullRequestClosed@v2
        with:
          github-token: ${{secrets.GITHUB_TOKEN}}
          jira-user:    ${{ fromJSON(steps.secrets.outputs.vault).JIRA_USER }}
          jira-token:   ${{ fromJSON(steps.secrets.outputs.vault).JIRA_TOKEN }}
          fix-version:  autodetect-build-file
```
