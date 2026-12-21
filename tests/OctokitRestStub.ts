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

import type { Api } from '@octokit/plugin-rest-endpoint-methods';
import type { SimpleUser, SimpleTeam } from '../lib/OctokitTypes.js';

export type StubReviewer = Pick<SimpleUser, 'login' | 'type'>;
export type StubTeam = Pick<SimpleTeam, 'name' | 'slug'>;

const campaignStepPullRequestNumber = 50;

export function createOctokitRestStub(title: string, body?: string | null, login: string = 'test-user', requestedReviewers: StubReviewer[] = [], requestedTeams: StubTeam[] = []): Api['rest'] {
  return {
    issues: {
      createComment(params: any): void {
        console.log(`Invoked rest.issues.createComment(${JSON.stringify(params)})`);
      },
      get(params: any): any {
        return {
          data: {
            number: 24,
            title: "Issue title"
          }
        }
      },
      listComments(params: any): any {
        console.log(`Invoked rest.issues.listComments(${JSON.stringify(params)})`);
        return {
          data: []
        }
      },
      update(params: any): void {
        console.log(`Invoked rest.issues.update(${JSON.stringify(params)})`);
      }
    },
    pulls: {
      get(params: any): any {
        switch (params.pull_number) {
          case 42:
            return {
              data: {
                number: 42,
                title,
                body,
                html_url: 'https://github.com/test-owner/test-repo/pull/42',
                base: {
                  repo: {
                    name: 'test-repo'
                  }
                },
                user: {
                  login,
                  type: login.includes("[bot]") ? 'Bot' : 'User'
                },
                requested_reviewers: requestedReviewers,
                requested_teams: requestedTeams
              }
            };
          case campaignStepPullRequestNumber:
            return {
              data: {
                number: 50,
                labels: [{ name: 'sonar-campaign-step' }]
              }
            };
          case 404:
            return null;
          default:
            throw new Error(`Scaffolding did not expect PR #${params.pull_number}`);
        }
      },
      update(params: any): void {
        console.log(`Invoked rest.pulls.update(${JSON.stringify(params)})`);
      }
    },
    teams: {
      listMembersInOrg(params: any): any {
        console.log(`Invoked rest.teams.listMembersInOrg(${JSON.stringify(params)})`);
        return {
          data: [
            { login: 'first-login', type: 'User' },
            { login: 'second-login', type: 'User' },
          ]
        };
      }
    }
  } as Api['rest'];
}
