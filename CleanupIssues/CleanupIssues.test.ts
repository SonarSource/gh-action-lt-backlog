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
import { CleanupIssues } from './CleanupIssues.js';
import { LogTester } from '../tests/LogTester.js';
import { OctokitActionStub } from '../tests/OctokitActionStub.js';
import type { Api } from '@octokit/plugin-rest-endpoint-methods';
import * as github from '@actions/github';
import type { Issue } from '../lib/JiraClient.js';
import { jiraClientStub } from '../tests/JiraClientStub.js';

async function runAction(issueId: string | string[], links: Issue['fields']['issuelinks'] | null | 'missing' = [], onLoad: (key: string) => void = () => {}): Promise<void> {
  const action = new CleanupIssues() as unknown as OctokitActionStub & { run(): Promise<void> };
  action.jira = Object.assign(Object.create(jiraClientStub), {
    async loadIssue(key: string) {
      onLoad(key);
      if (key === 'NULL-1') {
        return null;
      }
      return links === null ? null : { fields: links === 'missing' ? {} : { issuelinks: links } };
    },
  });
  action.jira.findIssues = async (query: string) => {
    console.log(`Invoked jira.findIssues(...), returning ${issueId}`);
    return (Array.isArray(issueId) ? issueId : [issueId]).map(key => ({ key, fields: { summary: `Summary of ${key}` } }));
  };
  action.rest = {
    pulls: {
      async get({ pull_number }: { pull_number: number }) {
        function create(state: string, merged: boolean): any {
          return { data: { number: pull_number, state, merged } };
        }

        switch (pull_number) {
          case 0: throw new Error('PR #0 does not exist');
          case 100: return create('closed', false);
          case 101: return create('closed', false);
          case 201: return create('open', false);
          case 301: return create('closed', true);  // Merged
          case 302: return create('closed', true);  // Merged
          default:
            throw new Error(`Scaffolding did not expect pull_number: ${pull_number}`);
        }
      }
    }
  } as unknown as Api['rest'];
  await action.run();
}

describe('CleanupIssues', () => {
  let logTester: LogTester;

  beforeEach(() => {
    logTester = new LogTester();
    process.env['GITHUB_REPOSITORY'] = 'test-owner/test-repo';
    process.env['INPUT_GITHUB-TOKEN'] = 'fake';
    process.env['INPUT_JIRA-USER'] = 'fake';
    process.env['INPUT_JIRA-TOKEN'] = 'fake';
    process.env['INPUT_JIRA-PROJECT'] = 'KEY';
    github.context.payload = {};
  });

  afterEach(() => {
    logTester?.afterEach(); // When beforeAll fails, beforeEach is not called, but afterEach is.
  });

  it.each(['EMPTY-1', 'CLOSEDCLOSED-1', 'MERGEDMERGED-1'])(
    'Preserves %s with an inward release link',
    async issueId => {
      await runAction(issueId, [
        {
          type: { name: 'Related', inward: 'relates to', outward: 'relates to' },
          inwardIssue: { key: 'REL-5256' },
        },
      ]);
      expect(logTester.logsParams).toContain(`${issueId}: Linked release ticket, skipping`);
      expect(logTester.logsParams).not.toEqual(
        expect.arrayContaining([expect.stringContaining('Invoked jira.moveIssue')]),
      );
      expect(logTester.logsParams).toContain('Checked 1 issue(s): 0 Canceled, 0 marked as Done');
    },
  );

  it('Preserves an issue with an outward release link of another type', async () => {
    await runAction('EMPTY-1', [
      {
        type: { name: 'Blocks', inward: 'blocked by', outward: 'blocks' },
        outwardIssue: { key: 'REL-5255' },
      },
    ]);
    expect(logTester.logsParams).toContain('EMPTY-1: Linked release ticket, skipping');
    expect(logTester.logsParams).toContain('Checked 1 issue(s): 0 Canceled, 0 marked as Done');
  });

  it('Still cancels an issue linked to other projects', async () => {
    await runAction('EMPTY-1', [
      {
        type: { name: 'Related', inward: 'relates to', outward: 'relates to' },
        inwardIssue: { key: 'RELEASE-1' },
        outwardIssue: { key: 'GHA-42' },
      },
    ]);
    expect(logTester.logsParams).toContain('Checked 1 issue(s): 1 Canceled, 0 marked as Done');
  });

  it('Skips an issue when it cannot be loaded', async () => {
    await runAction('EMPTY-1', null);
    expect(logTester.logsParams).toContain('EMPTY-1: Issue could not be loaded, skipping');
    expect(logTester.logsParams).toContain('Checked 1 issue(s): 0 Canceled, 0 marked as Done');
  });

  it('Treats a missing issue-link field as no release links', async () => {
    await runAction('EMPTY-1', 'missing');
    expect(logTester.logsParams).toContain('Checked 1 issue(s): 1 Canceled, 0 marked as Done');
  });

  it('Continues with later candidates after a null issue read', async () => {
    await runAction(['NULL-1', 'EMPTY-1']);
    expect(logTester.logsParams).toContain('NULL-1: Issue could not be loaded, skipping');
    expect(logTester.logsParams).toContain('Checked 2 issue(s): 1 Canceled, 0 marked as Done');
  });

  it('Loads the next issue only after processing the previous issue', async () => {
    let firstIssueProcessed = false;
    await runAction(['EMPTY-1', 'CLOSEDCLOSED-1'], [], key => {
      if (key === 'CLOSEDCLOSED-1') {
        firstIssueProcessed = logTester.logsParams.some(x => String(x) === "Invoked jira.moveIssue('EMPTY-1', 'Cancel Issue', {\"resolution\":{\"id\":\"10001\"}})");
      }
    });
    expect(firstIssueProcessed).toBe(true);
    expect(logTester.logsParams).toContain('Checked 2 issue(s): 2 Canceled, 0 marked as Done');
  });

  it('Only closed PRs', async () => {
    await runAction('CLOSEDCLOSED-1');
    expect(logTester.logsParams).toStrictEqual([
      "Invoked jira.findIssues(...), returning CLOSEDCLOSED-1",
      "Found 1 issue(s) to check",
      "Loading PR #100",
      "https://github.com/test-owner/test-repo/pull/100 Closed",
      "Loading PR #101",
      "https://github.com/test-owner/test-repo/pull/101 Closed",
      "Invoked jira.moveIssue('CLOSEDCLOSED-1', 'Cancel Issue', {\"resolution\":{\"id\":\"10001\"}})",
      "Checked 1 issue(s): 1 Canceled, 0 marked as Done",
      "Done",
    ]);
  });

  it('Open and Closed PR', async () => {
    await runAction('CLOSEDOPENED-1');
    expect(logTester.logsParams).toStrictEqual([
      "Invoked jira.findIssues(...), returning CLOSEDOPENED-1",
      "Found 1 issue(s) to check",
      "Loading PR #100",
      "https://github.com/test-owner/test-repo/pull/100 Closed",
      "Loading PR #201",
      "https://github.com/test-owner/test-repo/pull/201 Open",
      "Checked 1 issue(s): 0 Canceled, 0 marked as Done",
      "Done",
    ]);
  });

  it('Closed and Merged PR', async () => {
    await runAction('CLOSEDMERGED-1');
    expect(logTester.logsParams).toStrictEqual([
      "Invoked jira.findIssues(...), returning CLOSEDMERGED-1",
      "Found 1 issue(s) to check",
      "Loading PR #100",
      "https://github.com/test-owner/test-repo/pull/100 Closed",
      "Loading PR #301",
      "https://github.com/test-owner/test-repo/pull/301 Merged",
      "Invoked jira.moveIssue('CLOSEDMERGED-1', 'Merge', null)",
      "Checked 1 issue(s): 0 Canceled, 1 marked as Done",
      "Done",
    ]);
  });

  it('Nonexistent PR', async () => {
    await runAction('CLOSEDMISSED-1');
    expect(logTester.logsParams).toStrictEqual([
      "Invoked jira.findIssues(...), returning CLOSEDMISSED-1",
      "Found 1 issue(s) to check",
      "Loading PR #100",
      "https://github.com/test-owner/test-repo/pull/100 Closed",
      "Loading PR #0",
      "Pull Request #0 not found: Error: PR #0 does not exist",
      "https://github.com/test-owner/test-repo/pull/0 Unknown",
      "Checked 1 issue(s): 0 Canceled, 0 marked as Done",
      "Done",
    ]);
  });

  it('Only merged PRs', async () => {
    await runAction('MERGEDMERGED-1');
    expect(logTester.logsParams).toStrictEqual([
      "Invoked jira.findIssues(...), returning MERGEDMERGED-1",
      "Found 1 issue(s) to check",
      "Loading PR #301",
      "https://github.com/test-owner/test-repo/pull/301 Merged",
      "Loading PR #302",
      "https://github.com/test-owner/test-repo/pull/302 Merged",
      "Invoked jira.moveIssue('MERGEDMERGED-1', 'Merge', null)",
      "Checked 1 issue(s): 0 Canceled, 1 marked as Done",
      "Done",
    ]);
  });

  it('Open and Merged PR', async () => {
    await runAction('MERGEDOPENED-1');
    expect(logTester.logsParams).toStrictEqual([
      "Invoked jira.findIssues(...), returning MERGEDOPENED-1",
      "Found 1 issue(s) to check",
      "Loading PR #301",
      "https://github.com/test-owner/test-repo/pull/301 Merged",
      "Loading PR #201",
      "https://github.com/test-owner/test-repo/pull/201 Open",
      "Checked 1 issue(s): 0 Canceled, 0 marked as Done",
      "Done",
    ]);
  });

  it('Ignore irrelevant links', async () => {
    await runAction('IRRELEVANT-1');
    expect(logTester.logsParams).toStrictEqual([
      "Invoked jira.findIssues(...), returning IRRELEVANT-1",
      "Found 1 issue(s) to check",
      "https://github.com/another-owner/test-repo/pull/100 From another repo",
      "https://github.com/test-owner/another-repo/pull/100 From another repo",
      "https://another-domain.com/test-owner/test-repo/pull/100 From another repo",
      "https://sonarsource.com From another repo",
      "Checked 1 issue(s): 0 Canceled, 0 marked as Done",
      "Done",
    ]);
  });

  it('No PRs', async () => {
    await runAction('EMPTY-1');
    expect(logTester.logsParams).toStrictEqual([
      "Invoked jira.findIssues(...), returning EMPTY-1",
      "Found 1 issue(s) to check",
      "EMPTY-1: No pull request is linked, closing",
      "Invoked jira.moveIssue('EMPTY-1', 'Cancel Issue', {\"resolution\":{\"id\":\"10001\"}})",
      "Checked 1 issue(s): 1 Canceled, 0 marked as Done",
      "Done",
    ]);
  });

  it('Remote links failed to load', async () => {
    await runAction('FAILED-1');
    expect(logTester.logsParams).toStrictEqual([
      "Invoked jira.findIssues(...), returning FAILED-1",
      "Found 1 issue(s) to check",
      "FAILED-1: Remote links could not be loaded, skipping",
      "Checked 1 issue(s): 0 Canceled, 0 marked as Done",
      "Done",
    ]);
  });
});
