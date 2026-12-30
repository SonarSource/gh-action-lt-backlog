/*
 * Backlog Automation
 * Copyright (C) SonarSource Sàrl
 * mailto: info AT sonarsource DOT com
 *
 * This program is free software; you can redistribute it and/or
 * modify it under the terms of the GNU Lesser General Public
 * License as published by the Free Software Foundation; either
 * version 3 of the License, or (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the GNU
 * Lesser General Public License for more details.
 *
 * You should have received a copy of the GNU Lesser General Public License
 * along with this program; if not, write to the Free Software Foundation,
 * Inc., 51 Franklin Street, Fifth Floor, Boston, MA  02110-1301, USA.
 */

import { PullRequestAction } from '../lib/PullRequestAction.js';
import { PullRequest } from '../lib/OctokitTypes.js';
import { findBuildVersionFixVersion, findHighestUnreleasedFixVersion, findLowestUnreleasedFixVersion } from '../lib/FixVersionResolver.js';
import { GRADLE_PROPERTIES, POM_XML, readBuildFileVersion } from '../lib/BuildFileVersion.js';
import { Resolution } from '../lib/JiraClient.js';

const AUTODETECT_LOWEST = 'autodetect-lowest';
const AUTODETECT_HIGHEST = 'autodetect-highest';
const AUTODETECT_BUILD_FILE = 'autodetect-build-file';

export class PullRequestClosed extends PullRequestAction {
  private buildVersion: string | null = null;

  protected async execute(): Promise<void> {
    // Validate the build file before processing any issue, so a missing checkout is reported on every merged PR, not only for issues without a fix version.
    if (this.payload.pull_request?.merged && !this.isEngXpSquad && this.fixVersionInput() === AUTODETECT_BUILD_FILE) {
      this.buildVersion = this.loadBuildVersion();
    }
    await super.execute();
  }

  protected async processJiraIssue(pr: PullRequest, issueId: string): Promise<void> {
    if (this.isEngXpSquad) { // Can't auto-close auto-created issues, the reporter is set to the actual user
      if (pr.isBot()) {
        await this.jira.moveIssue(issueId, 'Resolve issue', { resolution: { id: this.resolutionId() } });
      } else {
        this.log(`Skipping issue resolution for non-Bot PR`);
      }
    } else if (this.payload.pull_request?.merged) {
      await this.processMerge(issueId);
    }
    else {
      await this.processClose(issueId);
    }
  }

  private async processMerge(issueId: string): Promise<void> {
    await this.jira.moveIssue(issueId, 'Merge');
    await this.addFixVersion(issueId);
    if (this.inputBoolean('skip-in-validation')) {
      await this.jira.moveIssue(issueId, 'Close as Done');
    }
  }

  private async addFixVersion(issueId: string): Promise<void> {
    const fixVersion = this.fixVersionInput();
    if (fixVersion === '') {
      return;
    }

    const issue = await this.jira.loadIssue(issueId);
    if (!issue) {
      this.log(`${issueId}: Could not load issue`);
    } else if (issue.fields.fixVersions.length > 0) {
      this.log(`${issueId}: Fix version is already set ${issue.fields.fixVersions.map(x => x.name).join(', ')}, skipping`);
    } else {
      const newFixVersion = await this.resolveFixVersion(fixVersion, this.projectKeyFromIssueId(issueId));
      if (newFixVersion) {
        await this.jira.addFixVersion(issueId, newFixVersion);
      }
    }
  }

  private resolveFixVersion(fixVersion: string, projectKey: string): Promise<string | null> {
    switch (fixVersion) {
      case AUTODETECT_LOWEST:
        return findLowestUnreleasedFixVersion(this.jira, projectKey);
      case AUTODETECT_HIGHEST:
        return findHighestUnreleasedFixVersion(this.jira, projectKey);
      case AUTODETECT_BUILD_FILE:
        // Null when the build file could not be read. The action was already marked as failed in that case.
        return this.buildVersion ? findBuildVersionFixVersion(this.jira, projectKey, this.buildVersion) : Promise.resolve(null);
      default:
        return Promise.resolve(fixVersion);
    }
  }

  private loadBuildVersion(): string | null {
    const directory = process.env['GITHUB_WORKSPACE'] || process.cwd();
    try {
      const buildFile = readBuildFileVersion(directory);
      if (buildFile) {
        this.log(`Using build version ${buildFile.version} from ${buildFile.fileName}`);
        return buildFile.version;
      }
      this.setFailed(`fix-version ${AUTODETECT_BUILD_FILE} requires the target branch to be checked out, but neither ${GRADLE_PROPERTIES} nor ${POM_XML} was found in ${directory}. `
        + 'Add an actions/checkout step with "ref: ${{ github.event.pull_request.base.ref }}" before this action, and grant "contents: read" permission to the job. '
        + 'See https://github.com/SonarSource/gh-action-lt-backlog/blob/master/PullRequestClosed/ReadMe.md');
    } catch (error) {
      this.setFailed(`fix-version ${AUTODETECT_BUILD_FILE} could not read the build version: ${(error as Error).message}`);
    }
    return null;
  }

  private fixVersionInput(): string {
    return this.inputString('fix-version').trim();
  }

  private async processClose(issueId: string): Promise<void> {
    const issue = await this.jira.loadIssue(issueId);
    const creator = issue?.fields.creator.displayName || null;
    if (creator === "Jira Tech User GitHub") {
      await this.jira.moveIssue(issueId, 'Cancel Issue', { resolution: { id: this.resolutionId() } });
    } else {
      this.log(`Skipping issue cancellation for creator ${creator}`);
    }
  }

  private resolutionId(): string {
    return this.payload.pull_request!.merged
      ? Resolution.DONE
      : Resolution.WONT_DO;
  }
}
