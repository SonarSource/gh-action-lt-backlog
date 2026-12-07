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
import { findLowestUnreleasedFixVersion } from '../lib/FixVersionResolver.js';
import { Resolution } from '../lib/JiraClient.js';

export class PullRequestClosed extends PullRequestAction {
  protected async processJiraIssue(pr: PullRequest, issueId: string): Promise<void> {
    if (this.isEngXpSquad) { // Can't auto-close auto-created issues, the reporter is set to the actual user
      if (pr.isBot()) {
        await this.jira.moveIssue(issueId, 'Resolve issue', { resolution: { id: this.resolutionId() } });
      } else {
        this.log(`Skipping issue resolution for non-Bot PR`);
      }
    } else if (this.payload.pull_request?.merged) {
      if (this.inputBoolean('done-for-remediation-pr') && this.isRemediationPr(pr)) {
        await this.processRemediationMerge(issueId);
      } else {
        await this.processMerge(issueId);
      }
    }
    else {
      await this.processClose(issueId);
    }
  }

  private async processMerge(issueId: string): Promise<void> {
    await this.jira.moveIssue(issueId, 'Merge');
    await this.addFixVersion(issueId);
  }

  private async processRemediationMerge(issueId: string): Promise<void> {
    const transition = await this.jira.findTransition(issueId, 'Close as Done');
    if (transition) {
      await this.jira.transitionIssue(issueId, transition);
      await this.addFixVersion(issueId);
    } else {
      this.log(`${issueId}: Could not find the transition 'Close as Done', using 'Merge' instead`);
      await this.processMerge(issueId);
    }
  }

  private isRemediationPr(pr: PullRequest): boolean {
    return pr.labels.some(x => x.name === 'scheduled-remediation');
  }

  private async addFixVersion(issueId: string): Promise<void> {
    const fixVersion = this.inputString('fix-version').trim();
    if (fixVersion === '') {
      return;
    }

    const issue = await this.jira.loadIssue(issueId);
    if (!issue) {
      this.log(`${issueId}: Could not load issue`);
    } else if (issue.fields.fixVersions.length > 0) {
      this.log(`${issueId}: Fix version is already set ${issue.fields.fixVersions.map(x => x.name).join(', ')}, skipping`);
    } else {
      const newFixVersion = fixVersion === 'autodetect-lowest'
        ? await findLowestUnreleasedFixVersion(this.jira, this.projectKeyFromIssueId(issueId))
        : fixVersion;
      if (newFixVersion) {
        await this.jira.addFixVersion(issueId, newFixVersion);
      }
    }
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
