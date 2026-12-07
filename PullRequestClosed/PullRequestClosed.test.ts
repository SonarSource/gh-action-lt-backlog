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
import { PullRequestClosed } from './PullRequestClosed.js';
import { LogTester } from '../tests/LogTester.js';
import { jiraClientStub } from '../tests/JiraClientStub.js';
import { createOctokitRestStub } from '../tests/OctokitRestStub.js';
import { OctokitActionStub } from '../tests/OctokitActionStub.js';

async function runAction(title: string, merged: boolean, user: string = 'test-user', labels: string[] = []) {
  process.env['INPUT_JIRA-PROJECT'] = 'KEY';
  const action = new PullRequestClosed() as PullRequestClosed & OctokitActionStub;
  action.jira = jiraClientStub;
  action.rest = createOctokitRestStub(title, null, user);
  const pullsGet = action.rest.pulls.get;
  (action as any).rest.pulls.get = async function (params: any) {
    const response: any = await pullsGet(params);
    return { data: { ...response.data, labels: labels.map(name => ({ name })) } };
  };
  action.payload.pull_request = {
    ...(await action.rest.pulls.get({ pull_number: 42 } as any)).data,
    created_at: '2024-12-24T11:00:00Z',
    updated_at: '2024-12-24T22:33:44Z',  // Closing action can not be triggered at the same time as PR creation
    merged
  } as typeof action.payload.pull_request;  // Reuse scaffolding
  if (user === "renovate[bot]") {
    (action as any).rest.issues.listComments = function () {
      return {
        data: [
          { body: "Renovate Jira issue ID: KEY-1234" }
        ]
      };
    };
  }
  await action.run();
}

describe('PullRequestClosed', () => {
  const originalKeys = Object.keys(process.env);
  let logTester: LogTester;

  beforeEach(() => {
    logTester = new LogTester();
    for (const key of Object.keys(process.env)) {
      if (!originalKeys.includes(key)) {
        // Otherwise, changes form previous UT are propagated to the next one
        delete process.env[key];
      }
    }
    process.env['GITHUB_REPOSITORY'] = 'test-owner/test-repo';
    process.env['INPUT_GITHUB-TOKEN'] = 'fake';
  });

  afterEach(() => {
    logTester?.afterEach(); // When beforeAll fails, beforeEach is not called, but afterEach is.
  });

  it('is-eng-xp-squad non-Bot PR skips issue resolution', async () => {
    process.env['INPUT_IS-ENG-XP-SQUAD'] = 'true';
    await runAction('KEY-1234 Title', true);
    expect(logTester.logsParams).toStrictEqual([
      "Loading PR #42",
      "Skipping issue resolution for non-Bot PR",
      "Done"
    ]);
  });

  it('is-eng-xp-squad PR moves issue to Done - renovate', async () => {
    process.env['INPUT_IS-ENG-XP-SQUAD'] = 'true';
    await runAction('Title', true, "renovate[bot]");
    expect(logTester.logsParams).toStrictEqual([
      "Loading PR #42",
      "Invoked jira.moveIssue('KEY-1234', 'Resolve issue', {\"resolution\":{\"id\":\"10000\"}})",
      "Done",
    ]);
  });

  it('is-eng-xp-squad PR moves issue to Done - dependabot', async () => {
    process.env['INPUT_IS-ENG-XP-SQUAD'] = 'true';
    await runAction('KEY-1234 Title', true, "dependabot[bot]");
    expect(logTester.logsParams).toStrictEqual([
      "Loading PR #42",
      "Invoked jira.moveIssue('KEY-1234', 'Resolve issue', {\"resolution\":{\"id\":\"10000\"}})",
      "Done",
    ]);
  });


  it('is-eng-xp-squad Bot PR unmerged PR cancels issue', async () => {
    process.env['INPUT_IS-ENG-XP-SQUAD'] = 'true';
    await runAction('Title', false, "renovate[bot]");
    expect(logTester.logsParams).toStrictEqual([
      "Loading PR #42",
      "Invoked jira.moveIssue('KEY-1234', 'Resolve issue', {\"resolution\":{\"id\":\"10001\"}})",
      "Done",
    ]);
  });

  it('Unmerged PR for ticket created by automation is closed', async () => {
    await runAction('KEY-5678 Title', false);
    expect(logTester.logsParams).toStrictEqual([
      "Loading PR #42",
      "Invoked jira.moveIssue('KEY-5678', 'Cancel Issue', {\"resolution\":{\"id\":\"10001\"}})",
      "Done"
    ]);
  });

  it('Unmerged PR for pre-existing issue is closed', async () => {
    await runAction('KEY-1234 Title', false);
    expect(logTester.logsParams).toStrictEqual([
      "Loading PR #42",
      "Skipping issue cancellation for creator Creator of KEY-1234",
      "Done"
    ]);
  });

  it('Jira issue does not exist', async () => {
    await runAction('FAKE-1234 Title', false);
    expect(logTester.logsParams).toStrictEqual([
      "Loading PR #42",
      "Skipping issue cancellation for creator null",
      "Done"
    ]);
  });

  it('Merge PR', async () => {
    await runAction('KEY-1111 Title', true);
    expect(logTester.logsParams).toStrictEqual([
      "Loading PR #42",
      "Invoked jira.moveIssue('KEY-1111', 'Merge', null)",
      "Done",
    ]);
  });

  describe('done-for-remediation-pr', () => {
    it('remediation PR is closed as done', async () => {
      process.env['INPUT_DONE-FOR-REMEDIATION-PR'] = 'true';
      await runAction('KEY-1111 Title', true, 'test-user', ['scheduled-remediation']);
      expect(logTester.logsParams).toStrictEqual([
        "Loading PR #42",
        "Invoked jira.transitionIssue('KEY-1111', {\"id\":\"10003\",\"name\":\"Close as Done\"}, null)",
        "Done",
      ]);
    });

    it('remediation PR is closed as done with fix version', async () => {
      process.env['INPUT_DONE-FOR-REMEDIATION-PR'] = 'true';
      process.env['INPUT_FIX-VERSION'] = '10.23';
      await runAction('FIXVER-1 Title', true, 'test-user', ['other', 'scheduled-remediation']);
      expect(logTester.logsParams).toStrictEqual([
        "Loading PR #42",
        "Invoked jira.transitionIssue('FIXVER-1', {\"id\":\"10003\",\"name\":\"Close as Done\"}, null)",
        "Invoked jira.addFixVersion('FIXVER-1', '10.23')",
        "Done",
      ]);
    });

    it('remediation PR falls back to Merge when Close as Done is not available', async () => {
      process.env['INPUT_DONE-FOR-REMEDIATION-PR'] = 'true';
      await runAction('NODONE-1 Title', true, 'test-user', ['scheduled-remediation']);
      expect(logTester.logsParams).toStrictEqual([
        "Loading PR #42",
        "NODONE-1: Could not find the transition 'Close as Done', using 'Merge' instead",
        "Invoked jira.moveIssue('NODONE-1', 'Merge', null)",
        "Done",
      ]);
    });

    it('PR without remediation label is merged', async () => {
      process.env['INPUT_DONE-FOR-REMEDIATION-PR'] = 'true';
      await runAction('KEY-1111 Title', true, 'test-user', ['other']);
      expect(logTester.logsParams).toStrictEqual([
        "Loading PR #42",
        "Invoked jira.moveIssue('KEY-1111', 'Merge', null)",
        "Done",
      ]);
    });

    it('remediation PR is merged when flag is not set', async () => {
      await runAction('KEY-1111 Title', true, 'test-user', ['scheduled-remediation']);
      expect(logTester.logsParams).toStrictEqual([
        "Loading PR #42",
        "Invoked jira.moveIssue('KEY-1111', 'Merge', null)",
        "Done",
      ]);
    });

    it('unmerged remediation PR is not closed as done', async () => {
      process.env['INPUT_DONE-FOR-REMEDIATION-PR'] = 'true';
      await runAction('KEY-5678 Title', false, 'test-user', ['scheduled-remediation']);
      expect(logTester.logsParams).toStrictEqual([
        "Loading PR #42",
        "Invoked jira.moveIssue('KEY-5678', 'Cancel Issue', {\"resolution\":{\"id\":\"10001\"}})",
        "Done"
      ]);
    });
  });

  describe('fix-version', () => {
    it('empty value', async () => {
      process.env['INPUT_FIX-VERSION'] = '';
      await runAction('FIXVER-1 Title', true);
      expect(logTester.logsParams).toStrictEqual([
        "Loading PR #42",
        "Invoked jira.moveIssue('FIXVER-1', 'Merge', null)",
        "Done",
      ]);
    });

    it('hardcoded value', async () => {
      process.env['INPUT_FIX-VERSION'] = '10.23';
      await runAction('FIXVER-1 Title', true);
      expect(logTester.logsParams).toStrictEqual([
        "Loading PR #42",
        "Invoked jira.moveIssue('FIXVER-1', 'Merge', null)",
        "Invoked jira.addFixVersion('FIXVER-1', '10.23')",
        "Done",
      ]);
    });

    it('already set', async () => {
      process.env['INPUT_FIX-VERSION'] = '10.23';
      await runAction('FIXVER-2 Title', true);
      expect(logTester.logsParams).toStrictEqual([
        "Loading PR #42",
        "Invoked jira.moveIssue('FIXVER-2', 'Merge', null)",
        "FIXVER-2: Fix version is already set 1.42, 1.41.1, skipping",
        "Done",
      ]);
    });

    it('can not load issue', async () => {
      process.env['INPUT_FIX-VERSION'] = '10.23';
      await runAction('FAKE-1234 Title', true);
      expect(logTester.logsParams).toStrictEqual([
        "Loading PR #42",
        "Invoked jira.moveIssue('FAKE-1234', 'Merge', null)",
        "FAKE-1234: Could not load issue",
        "Done",
      ]);
    });

    it('autodetect-lowest valid', async () => {
      process.env['INPUT_FIX-VERSION'] = 'autodetect-lowest';
      await runAction('FIXVER-1 Title', true);
      expect(logTester.logsParams).toStrictEqual([
        "Loading PR #42",
        "Invoked jira.moveIssue('FIXVER-1', 'Merge', null)",
        "FIXVER: Found 1 unreleased versions 10.23, using 10.23",
        "Invoked jira.addFixVersion('FIXVER-1', '10.23')",
        "Done",
      ]);
    });

    it('autodetect-lowest project without fix version', async () => {
      process.env['INPUT_FIX-VERSION'] = 'autodetect-lowest';
      await runAction('NOFIXV-1 Title', true, 'test-user');
      expect(logTester.logsParams).toStrictEqual([
        "Loading PR #42",
        "Invoked jira.moveIssue('NOFIXV-1', 'Merge', null)",
        "NOFIXV: No unreleased versions found",
        "Done",
      ]);
    });
  });
});
