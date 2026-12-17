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

import { JiraTeams } from "../Data/TeamConfiguration.js";
import { JiraClient, Issue, JiraVersion, RemoteLink } from '../lib/JiraClient.js';
import { JiraTeam } from '../lib/JiraTeam.js';

function serializeStrings(values: string[]): string {
  return '[' + values.map(x => `'${x}'`).join(', ') + ']';
}

export const jiraClientStub = {
  async loadIssue(issueId: string): Promise<any> {
    switch (issueId) {
      case 'MMF-1111': return { key: 'MMF-1111', fields: { project: { key: 'MMF' }, issuetype: { name: 'Initiative' } } };
      case 'EPIC-111': return { key: 'EPIC-111', fields: { project: { key: 'EPIC' }, issuetype: { name: 'Epic' } } };
      case 'KEY-1234': return { key: 'KEY-1234', fields: { project: { key: 'KEY' }, issuetype: { name: 'Maintenance' }, creator: { displayName: "Creator of KEY-1234" } } };
      case 'KEY-5678': return { key: 'KEY-5678', fields: { project: { key: 'KEY' }, issuetype: { name: 'Maintenance' }, creator: { displayName: "Jira Tech User GitHub" } } };
      case 'KEY-5555': return { key: 'KEY-5555', fields: { project: { key: 'KEY' }, issuetype: { name: 'Sub-task' } } };
      case 'GHA-42':
      case 'GHA-43':
      case 'KEY-4242':
      case 'NET-42': return { key: issueId, fields: { project: { key: issueId.split('-')[0] }, issuetype: { name: 'Maintenance' }, assignee: { accountId: '4242-4242', emailAddress: 'user@sonarsource.com', displayName: 'User' } } };
      case 'NET-43': return { key: 'NET-43', fields: { project: { key: 'NET' }, issuetype: { name: 'Maintenance' }, assignee: null } };
      case 'SUBMIT-1':return { key: 'SUBMIT-1', fields: { project: { key: 'SUBMIT' }, issuetype: { name: 'Maintenance' }, assignee: null } };
      case 'SUBMIT-2': return { key: 'SUBMIT-2', fields: { project: { key: 'SUBMIT' }, issuetype: { name: 'Maintenance' }, assignee: { accountId: '4242-4242', emailAddress: 'user@sonarsource.com', displayName: 'User' } } };
      case 'SUBMIT-3': return { key: 'SUBMIT-3', fields: { project: { key: 'SUBMIT' }, issuetype: { name: 'Maintenance' }, assignee: { accountId: '712020:9c105dc5-0493-4d71-83a6-ed21c4ba03c0', emailAddress: 'nigel@sonarsource.com', displayName: 'Jira False Positive Bot' } } };
      case 'THEME-42': return { key: 'THEME-42', fields: { project: { key: 'THEME' }, issuetype: { name: 'Theme' } } };
      case 'FIXVER-1': return { key: 'FIXVER-1', fields: { project: { key: 'FIXVER' }, issuetype: { name: 'Feature' }, fixVersions: [] } };
      case 'FIXVER-2': return { key: 'FIXVER-2', fields: { project: { key: 'FIXVER' }, issuetype: { name: 'Feature' }, fixVersions: [{ name: '1.42' }, { name: '1.41.1' }] } };
      case 'NOFIXV-1': return { key: 'NOFIXV-1', fields: { project: { key: 'NOFIXV' }, issuetype: { name: 'Feature' }, fixVersions: [] } };
      case 'RELLINKED-1': return { key: issueId, fields: { issuelinks: [{ inwardIssue: { key: 'REL-5256' } }] } };
      case 'OTHERLINKED-1': return { key: issueId, fields: { issuelinks: [{ outwardIssue: { key: 'GHA-42' } }] } };
      case 'CLOSEDCLOSED-1':
      case 'CLOSEDOPENED-1':
      case 'CLOSEDMERGED-1':
      case 'CLOSEDMISSED-1':
      case 'MERGEDMERGED-1':
      case 'MERGEDOPENED-1':
      case 'IRRELEVANT-1':
      case 'EMPTY-1':
      case 'FAILED-1': return { key: issueId, fields: {} };
      case 'FAKE-1234': return null;
      default: throw new Error(`Scaffolding did not expect ${issueId}`);
    }
  },
  async loadProject(projectKey: string): Promise<any> {
    return projectKey === 'KEY'
      ? { lead: { accountId: '1234-account', displayName: 'Project Lead' } }
      : { lead: { accountId: '2222-no-team', displayName: 'Project Lead Without team' } };
  },
  async findAccountId(emails: string[]): Promise<string | null> {
    return JiraClient.prototype.findAccountId.call(jiraClientStub, emails);
  },
  async findAccountIdFromEmail(email: string): Promise<string | null> {
    switch (email) {
      case 'user@sonarsource.com': return '1234-account';
      case 'eng.exp@sonarsource.com': return '3333-eng-exp-account';
      case 'team.without.evergreen.epics@sonarsource.com': return '4444-no-epics-account';
      case 'teamreview.triager@sonarsource.com': return '5000-teamreview-triager-account';
      case 'unknown@sonarsource.com': return null;
      case 'renovate@renovate.com': return null;
      case 'dependabot@dependabot.com': return null;
      default: throw new Error(`Scaffolding did not expect email ${email}`);
    }
  },
  async findTeamByUser(accountId: string): Promise<JiraTeam | null> {
    switch (accountId) {
      case '1234-account': return { name: '.NET Squad', id: 'dot-neeet-team' };
      case '2222-no-team': return null;
      case '3333-eng-exp-account': return JiraTeams.EngineeringExperience;
      case '4444-no-epics-account': return { name: 'No Epics Squad', id: 'no-epics-team' };
      case '5001-renovate-and-normal-evergreen-epics-account': return { name: 'Renovate and regular Evergreen Epics, no Remediation', id: 'renovate-and-normal-evergreen-epics-team' };
      case '5003-remediation-renovate-and-normal-evergreen-epics-account': return { name: 'More Evergreen Epics, first one is Remediation', id: 'remediation-renovate-and-normal-evergreen-epics-team' };
      default: throw new Error(`Scaffolding did not expect accountId ${accountId}`);
    };
  },
  async findTeamByName(accountId: string): Promise<JiraTeam | null> {
    switch (accountId) {
      case 'fallback-team': return { name: 'Analysis Processing Squad', id: 'fallback-team' };
      case 'nonexistent-fallback-team': return null;
      default: throw new Error(`Scaffolding did not expect team name ${accountId}`);
    }
  },
  async findTransition(issueId: string, transitionName: string): Promise<{ id: string, name: string } | null> {
    if(transitionName==='Merge') {
      return { id: '10002', name: transitionName };
    } else {
      throw new Error(`Scaffolding did not expect transition name ${transitionName}`);
    }
  },
  async findSprintId(boardId: number): Promise<number | null> {
    return 42;
  },
  async findIssues(jql: string): Promise<Issue[]> {
    switch (jql) {
      case 'issuetype = Epic AND statusCategory != Done AND (summary ~ "KTLO" OR summary ~ "Evergreen") and "Start date[Date]"<=startOfDay() and duedate>=startOfDay() and "Team[Team]"=dot-neeet-team ORDER BY key':
        return [
          { key: 'NET-1000', fields: { summary: '.NET KTLO Epic' } } as Issue,
          { key: 'NET-0000', fields: { summary: 'Duplicate epic from same period that should not be used' } } as Issue];
      case 'issuetype = Epic AND statusCategory != Done AND (summary ~ "KTLO" OR summary ~ "Evergreen") and "Start date[Date]"<=startOfDay() and duedate>=startOfDay() and "Team[Team]"=fallback-team ORDER BY key':
        return [];
      case 'issuetype = Epic AND statusCategory != Done AND (summary ~ "KTLO" OR summary ~ "Evergreen") and "Start date[Date]"<=startOfDay() and duedate>=startOfDay() and "Team[Team]"=no-epics-team ORDER BY key':
        return [];
      case 'issuetype = Epic AND statusCategory != Done AND (summary ~ "KTLO" OR summary ~ "Evergreen") and "Start date[Date]"<=startOfDay() and duedate>=startOfDay() and "Team[Team]"=renovate-and-normal-evergreen-epics-team ORDER BY key':
        return [
          { key: 'NET-2000', fields: { summary: 'KTLO Epic for Renovate' } } as Issue,
          { key: 'NET-1000', fields: { summary: 'KTLO Epic' } } as Issue];
      case 'issuetype = Epic AND statusCategory != Done AND (summary ~ "KTLO" OR summary ~ "Evergreen") and "Start date[Date]"<=startOfDay() and duedate>=startOfDay() and "Team[Team]"=remediation-renovate-and-normal-evergreen-epics-team ORDER BY key':
        return [
          { key: 'NET-3000', fields: { summary: 'KTLO Epic for Remediation' } } as Issue,
          { key: 'NET-2000', fields: { summary: 'KTLO Epic for Renovate' } } as Issue,
          { key: 'NET-1000', fields: { summary: 'KTLO Epic' } } as Issue];
      case 'issuetype = Epic AND statusCategory != Done AND (summary ~ "KTLO" OR summary ~ "Evergreen") and "Start date[Date]"<=startOfDay() and duedate>=startOfDay() and "Team[Team]"=eb40f25e-3596-4541-b661-cf83e7bc4fa6 ORDER BY key':
        return [{ key: 'BUILD-1000', fields: { summary: 'Eng Exp KTLO Epic' } } as Issue];
      case 'issuetype = Epic AND statusCategory != Done AND (summary ~ "KTLO" OR summary ~ "Evergreen") and "Start date[Date]"<=startOfDay() and duedate>=startOfDay() and "Team[Team]"=772ea1dc-3574-42bc-a378-7a898d910ebd ORDER BY key':
        return [{ key: 'SC-3333', fields: { summary: 'SC KTLO Epic platform-cloud-engineering-squad' } } as Issue];
      case 'issuetype = Epic AND statusCategory != Done AND (summary ~ "PREQ") and "Start date[Date]"<=startOfDay() and duedate>=startOfDay() and "Team[Team]"=772ea1dc-3574-42bc-a378-7a898d910ebd ORDER BY key':
        return [{ key: 'SC-1000', fields: { summary: 'Current SC Review Epic platform-cloud-engineering-squad' } } as Issue];
      case 'issuetype = Epic AND statusCategory != Done AND (summary ~ "PREQ") and "Start date[Date]"<=startOfDay() and duedate>=startOfDay() and "Team[Team]"=6f2e744b-9f09-4c3a-852e-e2f138d1c14f ORDER BY key':
        return [{ key: 'SC-2222', fields: { summary: 'Current SC Review Epic platform-cloud-production-engineering-squad' } } as Issue];
      default:
        throw new Error(`Scaffolding did not expect JQL: ${jql}`);
    }
  },
  async createIssue(projectKey: string, summary: string, additionalFields: any): Promise<string> {
    console.log(`Invoked jira.createIssue('${projectKey}', '${summary}', ${JSON.stringify(additionalFields)})`);
    return `${projectKey}-4242`;
  },
  async findProjectVersions(projectKey: string): Promise<JiraVersion[]> {
    switch (projectKey) {
      case 'FIXVER': return [{ id: '1', name: '10.23', released: false, archived: false }];
      case 'NOFIXV': return [];
      default: throw new Error(`Scaffolding did not expect projectKey ${projectKey}`);
    }
  },
  async addFixVersion(issueKey: string, versionName: string): Promise<void> {
    console.log(`Invoked jira.addFixVersion('${issueKey}', '${versionName}')`);
  },
  async addIssueRemoteLink(issueId: string, url: string, title: string | null = null): Promise<void> {
    title = title ? `'${title}'` : 'null';
    console.log(`Invoked jira.addIssueRemoteLink('${issueId}'', '${url}', ${title})`);
  },
  async loadIssueRemoteLinks(issueId: string): Promise<RemoteLink[] | null> {
    function create(url: string): RemoteLink {
      return { id: '42', object: { url, title: url } };
    }

    switch (issueId) {
      case 'CLOSEDCLOSED-1': return [create('https://github.com/test-owner/test-repo/pull/100'), create('https://github.com/test-owner/test-repo/pull/101')];
      case 'CLOSEDOPENED-1': return [create('https://github.com/test-owner/test-repo/pull/100'), create('https://github.com/test-owner/test-repo/pull/201')];
      case 'CLOSEDMERGED-1': return [create('https://github.com/test-owner/test-repo/pull/100'), create('https://github.com/test-owner/test-repo/pull/301')];
      case 'CLOSEDMISSED-1': return [create('https://github.com/test-owner/test-repo/pull/100'), create('https://github.com/test-owner/test-repo/pull/0')];
      case 'MERGEDMERGED-1': return [create('https://github.com/test-owner/test-repo/pull/301'), create('https://github.com/test-owner/test-repo/pull/302')];
      case 'MERGEDOPENED-1': return [create('https://github.com/test-owner/test-repo/pull/301'), create('https://github.com/test-owner/test-repo/pull/201')];
      case 'OTHERLINKED-1':
      case 'EMPTY-1': return [];
      case 'FAILED-1': return null; // Jira request failed
      case 'IRRELEVANT-1':
        return [
          create('https://github.com/another-owner/test-repo/pull/100'),
          create('https://github.com/test-owner/another-repo/pull/100'),
          create('https://another-domain.com/test-owner/test-repo/pull/100'),
          create('https://sonarsource.com'),
        ];
      default:
        throw new Error(`Scaffolding did not expect issueId: ${issueId}`);
    }
  },
  async moveIssue(issueId: string, transitionName: string, fields: any = null): Promise<void> {
    fields = fields ? JSON.stringify(fields) : 'null';
    console.log(`Invoked jira.moveIssue('${issueId}', '${transitionName}', ${fields})`);
  },
  async transitionIssue(issueId: string, transition: any, fields: any = null): Promise<void> {
    console.log(`Invoked jira.transitionIssue('${issueId}', ${JSON.stringify(transition)}, ${JSON.stringify(fields)})`);
  },
  async assignIssueToAccount(issueId: string, accountId: string): Promise<void> {
    console.log(`Invoked jira.assignIssueToAccount('${issueId}', '${accountId}')`);
  },
  async assignIssueToEmail(issueId: string, userEmails: string[]): Promise<void> {
    console.log(`Invoked jira.assignIssueToEmail('${issueId}', ${serializeStrings(userEmails)})`);
  },
  async createComponent(projectKey: string, name: string, description: string): Promise<boolean> {
    console.log(`Invoked jira.createComponent('${projectKey}', '${name}', '${description}')`);
    return true;
  },
  async addIssueComponent(issueId: string, name: string): Promise<boolean> {
    console.log(`Invoked jira.addIssueComponent('${issueId}', '${name}')`);
    return true;
  },
  async findIssueFixVersions(issueKey: string): Promise<{ id: string; name: string }[] | null> {
    switch (issueKey){
      case 'KEY-9001':
        return [{ id: '99', name: '9.8' }];
      case 'KEY-9002':
        return null;
      default:
        return [];
    }
  },
  async addReviewer(issueId: string, userEmails: string[]): Promise<void> {
    console.log(`Invoked jira.addReviewer('${issueId}', ${serializeStrings(userEmails)})`);
  },
  async addReviewedBy(issueId: string, userEmails: string[]): Promise<void> {
    console.log(`Invoked jira.addReviewedBy('${issueId}', ${serializeStrings(userEmails)})`);
  },
  async linkIssues(issueId: string, linkedIssueId: string, linkType: string): Promise<void> {
    console.log(`Invoked jira.linkIssues('${issueId}', '${linkedIssueId}', '${linkType}')`);
  }
} as unknown as JiraClient;
