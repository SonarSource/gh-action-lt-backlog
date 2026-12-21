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

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { JiraTeams } from '../Data/TeamConfiguration.js';
import { TeamReviewData } from '../lib/TeamReviewData.js';
import { PullRequest, SimpleTeam, SimpleUser } from './OctokitTypes.js';
import { LogTester } from '../tests/LogTester.js';
import { OctokitAction } from './OctokitAction.js';
import { context } from '@actions/github';
import { Issue } from './JiraClient.js';

function createPullRequest(title: string): PullRequest {
  return {
    number: 42,
    title,
    isRenovate(): boolean { return false },
    isDependabot(): boolean { return false },
    isRemediation(): boolean { return false },
    isBot(): boolean { return title === 'Bot PR' }
  } as unknown as PullRequest;
}

function createSimpleTeam(name: string): SimpleTeam {
  return { name, slug: name } as SimpleTeam;
}

function createAction(senderLogin: string | null, senderAccountId: string | null | undefined): OctokitAction {
  const sender = senderLogin ? { login: senderLogin, type: 'User' } : undefined;
  return {
    payload: { sender } as typeof context.payload,
    jira: {
      async findAccountId(emails: string[]): Promise<string | null> {
        for (const email of emails) {
          switch (email) {
            case 'cloud.engineering@sonarsource.com':
              return 'cloud-engineering-triager';
            case 'cloud.production.engineering@sonarsource.com':
              return 'cloud-production-engineering-triager';
            case 'eng.xp@sonarsource.com':
              return 'eng-xp-triager';
            case 'front-end.engineering@sonarsource.com':
              return 'front-end-engineering-triager';
            default:
              throw new Error(`Scaffolding did not expect email: ${email}`);
          }
        }
        return null;
      },
      async loadIssue(issueKey: string): Promise<Issue> {
        switch (issueKey) {
          case 'PREQ-4242':
            return { fields: { assignee: { accountId: 'c343a59e-64b2-4ebe-a1a7-fcb4a0995196', displayName: 'FirstName LastName' } } } as Issue;
          case 'PREQ-1000': 
            return { fields: { assignee: { accountId: '712020:9dcffe4d-55ee-4d69-b5d1-535c6dbd9cc4', displayName: 'Jira Tech User GitHub' } } } as Issue;
          default:
            throw new Error('Scaffolding did not expect issue: ' + issueKey);
        }
      }
    },
    async loadSenderAccountId(): Promise<string | null> {
      if (senderAccountId === undefined) {
        throw new Error('This method was not expected to be called')
      } else {
        return senderAccountId;
      }
    },
    async listTeamMembers(teamSlug: string): Promise<SimpleUser[]> {
      switch (teamSlug) {
        case 'platform-cloud-engineering-squad':
          return [
            { login: 'cloud-user-1', type: 'User' } as SimpleUser,
            { login: 'cloud-user-2', type: 'User' } as SimpleUser
          ];
        case 'platform-cloud-production-engineering-squad':
          return [
            { login: 'cloud-prod-user-1', type: 'User' } as SimpleUser,
            { login: 'cloud-prod-user-2', type: 'User' } as SimpleUser
          ];
        case 'platform-front-end-eng-squad':
          return [
            { login: 'front-end-user-1', type: 'User' } as SimpleUser,
            { login: 'front-end-user-2', type: 'User' } as SimpleUser
          ];
        default:
          throw new Error(`Scaffolding did not expect teamSlug: ${teamSlug}`);
      }
    },
    async findRootlyOnCallEmails(scheduleId: string): Promise<string[]> {
      switch (scheduleId) {
        case 'c461f921-6c62-4039-8c5e-59500682ccb0':
          return ['cloud.engineering@sonarsource.com']
        case '340d3bc8-9b6c-43fc-856a-e44bec97ebc8':
          return ['eng.xp@sonarsource.com']
        case '2091132b-a81b-4c6c-80ea-8d4ea74227af':
          return ['front-end.engineering@sonarsource.com']
        default:
          if (scheduleId === null) {
            return [];
          } else {
            throw new Error(`Scaffolding did not expect scheduleId: ${scheduleId}`);
          }
      }
    },
  } as OctokitAction;
}

describe('TeamReviewData', () => {
  let logTester: LogTester;
  const normalPR = createPullRequest('Normal PR');

  beforeEach(() => {
    logTester = new LogTester();
  });

  afterEach(() => {
    logTester?.afterEach();
  });

  describe('create', () => {
    it('platform-cloud-engineering-squad, user found in Jira', async () => {
      const gitHubTeam = createSimpleTeam('platform-cloud-engineering-squad');
      expect(await TeamReviewData.create(createAction('some-login', '1234-account'), normalPR, 'SC-1234', gitHubTeam))
        .toEqual({ createReviewTicket: true, senderAccountId: '1234-account', assigneeAccountId: 'cloud-engineering-triager', jiraTeam: JiraTeams.CloudEngineering, gitHubTeam });
    });

    it('platform-cloud-engineering-squad, user not found in Jira', async () => {
      const action = createAction('some-login', null);
      action.jira.findAccountId = async () => null;
      const gitHubTeam = createSimpleTeam('platform-cloud-engineering-squad');
      expect(await TeamReviewData.create(action, normalPR, 'SC-1234', gitHubTeam))
        .toEqual({ createReviewTicket: true, senderAccountId: null, assigneeAccountId: null, jiraTeam: JiraTeams.CloudEngineering, gitHubTeam });
    });

    it('platform-cloud-production-engineering-squad', async () => {
      const gitHubTeam = createSimpleTeam('platform-cloud-production-engineering-squad');
      expect(await TeamReviewData.create(createAction('some-login', '1234-account'), normalPR, 'SC-1234', gitHubTeam))
        .toEqual({ createReviewTicket: true, senderAccountId: '1234-account', assigneeAccountId: 'cloud-engineering-triager', jiraTeam: JiraTeams.CloudProductionEngineering, gitHubTeam });
    });

    it.each([
      { slug: 'platform-cloud-engineering-squad', jiraTeam: JiraTeams.CloudEngineering },
      { slug: 'platform-cloud-production-engineering-squad', jiraTeam: JiraTeams.CloudProductionEngineering }
    ])('non-bot PRs with a BUILD ticket create a review ticket for $slug', async ({ slug, jiraTeam }) => {
      const gitHubTeam = createSimpleTeam(slug);
      expect(await TeamReviewData.create(createAction('some-login', '1234-account'), normalPR, 'BUILD-1234', gitHubTeam))
        .toEqual({ createReviewTicket: true, senderAccountId: '1234-account', assigneeAccountId: 'cloud-engineering-triager', jiraTeam, gitHubTeam });
    });

    it('eng-xp-squad PREQ with human assignee', async () => {
      const gitHubTeam = createSimpleTeam('platform-eng-xp-squad');
      expect(await TeamReviewData.create(createAction('some-login', '1234-account'), normalPR, 'PREQ-4242', gitHubTeam))
        .toEqual({ createReviewTicket: false, senderAccountId: '1234-account', assigneeAccountId: null, jiraTeam: JiraTeams.EngineeringExperience, gitHubTeam });
    });

    it('eng-xp-squad PREQ with Tech User assignee', async () => {
      const gitHubTeam = createSimpleTeam('platform-eng-xp-squad');
      expect(await TeamReviewData.create(createAction('some-login', '1234-account'), normalPR, 'PREQ-1000', gitHubTeam))
        .toEqual({ createReviewTicket: false, senderAccountId: '1234-account', assigneeAccountId: 'eng-xp-triager', jiraTeam: JiraTeams.EngineeringExperience, gitHubTeam });
    });

    it('eng-xp-squad BUILD', async () => {
      const gitHubTeam = createSimpleTeam('platform-eng-xp-squad');
      expect(await TeamReviewData.create(createAction('some-login', '1234-account'), normalPR, 'BUILD-1234', gitHubTeam))
        .toEqual({ createReviewTicket: false, senderAccountId: '1234-account', assigneeAccountId: null, jiraTeam: JiraTeams.EngineeringExperience, gitHubTeam });
    });

    it('another team', async () => {
      expect(await TeamReviewData.create(createAction('some-login', undefined), normalPR, 'SC-1234', createSimpleTeam('another-team'))).toBeNull();
    });

    it('null team', async () => {
      expect(await TeamReviewData.create(createAction('some-login', undefined), normalPR, 'SC-1234', null)).toBeNull();
    });

    it.each([
      { team: 'platform-cloud-engineering-squad', user: 'cloud-user-2' },
      { team: 'platform-cloud-engineering-squad', user: 'cloud-prod-user-2' },
      { team: 'platform-cloud-production-engineering-squad', user: 'cloud-user-2' },
      { team: 'platform-cloud-production-engineering-squad', user: 'cloud-prod-user-2' },
      { team: 'platform-front-end-eng-squad', user: 'front-end-user-2' },
    ])('null for $user from the same team $team', async ({ team, user }) => {
      expect(await TeamReviewData.create(createAction(user, undefined), normalPR, 'SC-1234', createSimpleTeam(team))).toBeNull();
    });

    it.each([
      'platform-cloud-engineering-squad',
      'platform-cloud-production-engineering-squad'
    ])('bot PRs do not create review PRs', async (team) => {
      const result = await TeamReviewData.create(createAction('any-bot[bot]', null), createPullRequest('Bot PR'), 'SC-1234', createSimpleTeam(team));
      expect(result).not.toBeNull();
      expect(result!.createReviewTicket).toBe(false);
      expect(result!.assigneeAccountId).toBeOneOf(['cloud-engineering-triager', 'cloud-production-engineering-triager', 'front-end-engineering-triager']);
    });

    it.each([
      { slug: 'platform-cloud-engineering-squad', jiraTeam: JiraTeams.CloudEngineering },
      { slug: 'platform-cloud-production-engineering-squad', jiraTeam: JiraTeams.CloudProductionEngineering }
    ])('bot PRs on Eng XP repos create a review ticket for $slug instead of assigning their BUILD ticket', async ({ slug, jiraTeam }) => {
      const gitHubTeam = createSimpleTeam(slug);
      expect(await TeamReviewData.create(createAction('any-bot[bot]', null), createPullRequest('Bot PR'), 'BUILD-1234', gitHubTeam))
        .toEqual({ createReviewTicket: true, senderAccountId: null, assigneeAccountId: 'cloud-engineering-triager', jiraTeam, gitHubTeam });
    });
  });
});
