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

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PullRequestClosed } from './PullRequestClosed.js';
import { LogTester } from '../tests/LogTester.js';
import { jiraClientStub } from '../tests/JiraClientStub.js';
import { createOctokitRestStub } from '../tests/OctokitRestStub.js';
import { OctokitActionStub } from '../tests/OctokitActionStub.js';

async function runAction(title: string, merged: boolean, user: string = 'test-user'): Promise<ReturnType<typeof vi.fn>> {
  process.env['INPUT_JIRA-PROJECT'] = 'KEY';
  const action = new PullRequestClosed() as PullRequestClosed & OctokitActionStub;
  const setFailedCore = vi.fn();
  (action as unknown as { setFailedCore: (message: string) => void }).setFailedCore = setFailedCore;
  action.jira = jiraClientStub;
  action.rest = createOctokitRestStub(title, null, user);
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
  return setFailedCore;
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

  describe('skip-in-validation', () => {
    it('merged PR is closed as done', async () => {
      process.env['INPUT_SKIP-IN-VALIDATION'] = 'true';
      await runAction('KEY-1111 Title', true);
      expect(logTester.logsParams).toStrictEqual([
        "Loading PR #42",
        "Invoked jira.moveIssue('KEY-1111', 'Merge', null)",
        "Invoked jira.moveIssue('KEY-1111', 'Close as Done', null)",
        "Done",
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

    it('autodetect-lowest with master and LTA versions', async () => {
      process.env['INPUT_FIX-VERSION'] = 'autodetect-lowest';
      await runAction('LTA-1 Title', true);
      expect(logTester.logsParams).toStrictEqual([
        "Loading PR #42",
        "Invoked jira.moveIssue('LTA-1', 'Merge', null)",
        "LTA: Found 2 unreleased versions 2.38.2, 2.57, using 2.38.2",
        "Invoked jira.addFixVersion('LTA-1', '2.38.2')",
        "Done",
      ]);
    });

    it('autodetect-highest with master and LTA versions', async () => {
      process.env['INPUT_FIX-VERSION'] = 'autodetect-highest';
      await runAction('LTA-1 Title', true);
      expect(logTester.logsParams).toStrictEqual([
        "Loading PR #42",
        "Invoked jira.moveIssue('LTA-1', 'Merge', null)",
        "LTA: Found 2 unreleased versions 2.38.2, 2.57, using 2.57",
        "Invoked jira.addFixVersion('LTA-1', '2.57')",
        "Done",
      ]);
    });

    it('autodetect-highest project without fix version', async () => {
      process.env['INPUT_FIX-VERSION'] = 'autodetect-highest';
      await runAction('NOFIXV-1 Title', true);
      expect(logTester.logsParams).toStrictEqual([
        "Loading PR #42",
        "Invoked jira.moveIssue('NOFIXV-1', 'Merge', null)",
        "NOFIXV: No unreleased versions found",
        "Done",
      ]);
    });

    describe('autodetect-build-file', () => {
      const originalWorkspace = process.env['GITHUB_WORKSPACE'];
      let workspace: string;

      function missingCheckoutMessage(): string {
        return `Action failed: fix-version autodetect-build-file requires the target branch to be checked out, but neither gradle.properties nor pom.xml was found in ${workspace}. `
          + 'Add an actions/checkout step with "ref: ${{ github.event.pull_request.base.ref }}" before this action, and grant "contents: read" permission to the job. '
          + 'See https://github.com/SonarSource/gh-action-lt-backlog/blob/master/PullRequestClosed/ReadMe.md';
      }

      beforeEach(() => {
        workspace = mkdtempSync(join(tmpdir(), 'pull-request-closed-'));
        process.env['GITHUB_WORKSPACE'] = workspace;  // Set explicitly, the original value points to a real checkout when running in GitHub Actions
        process.env['INPUT_FIX-VERSION'] = 'autodetect-build-file';
      });

      afterEach(() => {
        rmSync(workspace, { recursive: true, force: true });
        if (originalWorkspace === undefined) {
          delete process.env['GITHUB_WORKSPACE'];
        } else {
          process.env['GITHUB_WORKSPACE'] = originalWorkspace;
        }
      });

      it('gradle.properties on master', async () => {
        writeFileSync(join(workspace, 'gradle.properties'), 'group=org.sonarsource.text\nversion=2.57-SNAPSHOT\n');
        const setFailedCore = await runAction('LTA-1 Title', true);
        expect(setFailedCore).not.toHaveBeenCalled();
        expect(logTester.logsParams).toStrictEqual([
          "Using build version 2.57-SNAPSHOT from gradle.properties",
          "Loading PR #42",
          "Invoked jira.moveIssue('LTA-1', 'Merge', null)",
          "LTA: Found 2 unreleased versions 2.38.2, 2.57, using 2.57",
          "Invoked jira.addFixVersion('LTA-1', '2.57')",
          "Done",
        ]);
      });

      it('pom.xml on LTA branch', async () => {
        writeFileSync(join(workspace, 'pom.xml'), '<project><parent><version>88.0.0.3367</version></parent><version>2.38.2-SNAPSHOT</version></project>');
        const setFailedCore = await runAction('LTA-1 Title', true);
        expect(setFailedCore).not.toHaveBeenCalled();
        expect(logTester.logsParams).toStrictEqual([
          "Using build version 2.38.2-SNAPSHOT from pom.xml",
          "Loading PR #42",
          "Invoked jira.moveIssue('LTA-1', 'Merge', null)",
          "LTA: Found 2 unreleased versions 2.38.2, 2.57, using 2.38.2",
          "Invoked jira.addFixVersion('LTA-1', '2.38.2')",
          "Done",
        ]);
      });

      it('no matching Jira version', async () => {
        writeFileSync(join(workspace, 'gradle.properties'), 'version=2.56-SNAPSHOT\n');
        const setFailedCore = await runAction('LTA-1 Title', true);
        expect(setFailedCore).not.toHaveBeenCalled();
        expect(logTester.logsParams).toStrictEqual([
          "Using build version 2.56-SNAPSHOT from gradle.properties",
          "Loading PR #42",
          "Invoked jira.moveIssue('LTA-1', 'Merge', null)",
          "LTA: Found 2 unreleased versions 2.38.2, 2.57, none of them matches build version 2.56-SNAPSHOT",
          "Done",
        ]);
      });

      it('missing checkout fails, but still moves the issue', async () => {
        const setFailedCore = await runAction('LTA-1 Title', true);
        expect(setFailedCore).toHaveBeenCalledExactlyOnceWith(missingCheckoutMessage());
        expect(logTester.logsParams).toStrictEqual([
          "Loading PR #42",
          "Invoked jira.moveIssue('LTA-1', 'Merge', null)",
          "Done",
        ]);
      });

      it('missing checkout fails, but still closes the issue with skip-in-validation', async () => {
        process.env['INPUT_SKIP-IN-VALIDATION'] = 'true';
        const setFailedCore = await runAction('LTA-1 Title', true);
        expect(setFailedCore).toHaveBeenCalledExactlyOnceWith(missingCheckoutMessage());
        expect(logTester.logsParams).toStrictEqual([
          "Loading PR #42",
          "Invoked jira.moveIssue('LTA-1', 'Merge', null)",
          "Invoked jira.moveIssue('LTA-1', 'Close as Done', null)",
          "Done",
        ]);
      });

      it('missing checkout fails even when the issue already has a fix version', async () => {
        const setFailedCore = await runAction('FIXVER-2 Title', true);
        expect(setFailedCore).toHaveBeenCalledExactlyOnceWith(missingCheckoutMessage());
        expect(logTester.logsParams).toStrictEqual([
          "Loading PR #42",
          "Invoked jira.moveIssue('FIXVER-2', 'Merge', null)",
          "FIXVER-2: Fix version is already set 1.42, 1.41.1, skipping",
          "Done",
        ]);
      });

      it('build file without version fails', async () => {
        writeFileSync(join(workspace, 'gradle.properties'), 'org.gradle.parallel=true\n');
        const setFailedCore = await runAction('LTA-1 Title', true);
        expect(setFailedCore).toHaveBeenCalledExactlyOnceWith('Action failed: fix-version autodetect-build-file could not read the build version: Could not find the project version in gradle.properties');
        expect(logTester.logsParams).toStrictEqual([
          "Loading PR #42",
          "Invoked jira.moveIssue('LTA-1', 'Merge', null)",
          "Done",
        ]);
      });

      it('unmerged PR does not need checkout', async () => {
        const setFailedCore = await runAction('KEY-1234 Title', false);
        expect(setFailedCore).not.toHaveBeenCalled();
        expect(logTester.logsParams).toStrictEqual([
          "Loading PR #42",
          "Skipping issue cancellation for creator Creator of KEY-1234",
          "Done",
        ]);
      });

      it('is-eng-xp-squad does not need checkout', async () => {
        process.env['INPUT_IS-ENG-XP-SQUAD'] = 'true';
        const setFailedCore = await runAction('KEY-1234 Title', true, 'dependabot[bot]');
        expect(setFailedCore).not.toHaveBeenCalled();
        expect(logTester.logsParams).toStrictEqual([
          "Loading PR #42",
          "Invoked jira.moveIssue('KEY-1234', 'Resolve issue', {\"resolution\":{\"id\":\"10000\"}})",
          "Done",
        ]);
      });
    });
  });
});
