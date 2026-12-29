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
import { findBuildVersionFixVersion, findHighestUnreleasedFixVersion, findLowestUnreleasedFixVersion } from './FixVersionResolver.js';
import { JiraClient } from './JiraClient.js';
import { LogTester } from '../tests/LogTester.js';

function createJiraClient(versions: { name: string; released: boolean; archived: boolean }[]): JiraClient {
  return {
    findProjectVersions: async () => versions,
  } as unknown as JiraClient
}

function createJiraClientSimple(versions: string[]): JiraClient {
  return createJiraClient(versions.map(x => ({ name: x, released: false, archived: false })));
}

describe('FixVersionResolver', () => {
  let logTester: LogTester;

  beforeEach(() => {
    logTester = new LogTester();
  });

  afterEach(() => {
    logTester?.afterEach(); // When beforeAll fails, beforeEach is not called, but afterEach is.
  });

  it('no unreleased versions', async () => {
    const jira = createJiraClient([
      { name: '1.0', released: true, archived: false },
      { name: '2.0', released: false, archived: true }]);
    await expect(findLowestUnreleasedFixVersion(jira, 'KEY')).resolves.toBeNull();
    expect(logTester.logsParams).toStrictEqual(["KEY: No unreleased versions found"]);
  });

  it('mixed states returns only unreleased', async () => {
    const jira = createJiraClient([
      { name: '0.9', released: true, archived: true },
      { name: '1.0', released: true, archived: false },
      { name: '2.0', released: false, archived: false },
      { name: '3.0', released: false, archived: false },
      { name: '4.0', released: false, archived: true }]);

    await expect(findLowestUnreleasedFixVersion(jira, 'KEY')).resolves.toBe('2.0');
    expect(logTester.logsParams).toStrictEqual(["KEY: Found 2 unreleased versions 2.0, 3.0, using 2.0"]);
  });

  it('multiple versions return lowest - with major', async () => {
    const jira = createJiraClientSimple([
      '8',
      '8.31',
      '8.31.1',
      '8.32',
      '9.0']);
    await expect(findLowestUnreleasedFixVersion(jira, 'KEY')).resolves.toBe('8');
  });

  it('multiple versions return lowest - with minor', async () => {
    const jira = createJiraClientSimple([
      '8.31',
      '8.31.1',
      '8.32',
      '9.0']);
    await expect(findLowestUnreleasedFixVersion(jira, 'KEY')).resolves.toBe('8.31');
  });

  it('multiple versions return lowest - with bugfix', async () => {
    const jira = createJiraClientSimple([
      '8.31.2',
      '8.31.3',
      '8.32',
      '9']);
    await expect(findLowestUnreleasedFixVersion(jira, 'KEY')).resolves.toBe('8.31.2');
  });

  it('prerelease version is lowest', async () => {
    const jira = createJiraClientSimple([
      '8.32-M1',
      '8.32-M2',
      '8.32']);
    await expect(findLowestUnreleasedFixVersion(jira, 'KEY')).resolves.toBe('8.32-M1');
  });

  it('prerelease versions alphabetically', async () => {
    const jira = createJiraClientSimple([
      '8.32-B',
      '8.32-A',
      '8.32-C']);
    await expect(findLowestUnreleasedFixVersion(jira, 'KEY')).resolves.toBe('8.32-A');
  });

  it('prerelease and bugfix', async () => {
    const jira = createJiraClientSimple([
      '8.32-B',
      '8.32.1-A']);
    await expect(findLowestUnreleasedFixVersion(jira, 'KEY')).resolves.toBe('8.32-B');
  });

  it('versions are compared numerically, not alphabetically', async () => {
    const jira = createJiraClientSimple([
      '1.10',
      '1.5',
      '1.9']);
    await expect(findLowestUnreleasedFixVersion(jira, 'KEY')).resolves.toBe('1.5');
    await expect(findHighestUnreleasedFixVersion(jira, 'KEY')).resolves.toBe('1.10');
  });

  describe('highest', () => {
    it('no unreleased versions', async () => {
      const jira = createJiraClient([
        { name: '1.0', released: true, archived: false },
        { name: '2.0', released: false, archived: true }]);
      await expect(findHighestUnreleasedFixVersion(jira, 'KEY')).resolves.toBeNull();
      expect(logTester.logsParams).toStrictEqual(["KEY: No unreleased versions found"]);
    });

    it('master and LTA versions return master', async () => {
      const jira = createJiraClient([
        { name: '2.57', released: false, archived: false },
        { name: '2.56', released: true, archived: false },
        { name: '2.38.2', released: false, archived: false },  // Created last, backport to LTA branch
        { name: '3.0', released: false, archived: true }]);
      await expect(findHighestUnreleasedFixVersion(jira, 'KEY')).resolves.toBe('2.57');
      expect(logTester.logsParams).toStrictEqual(["KEY: Found 2 unreleased versions 2.38.2, 2.57, using 2.57"]);
    });

    it('release is higher than its prerelease', async () => {
      const jira = createJiraClientSimple([
        '8.32',
        '8.32-M2',
        '8.32-M1']);
      await expect(findHighestUnreleasedFixVersion(jira, 'KEY')).resolves.toBe('8.32');
    });
  });

  describe('build version', () => {
    const ltaVersions = createJiraClient([
      { name: '2.57', released: false, archived: false },
      { name: '2.56', released: true, archived: false },
      { name: '2.55', released: true, archived: false },
      { name: '2.55.1', released: false, archived: false },
      { name: '2.38.1', released: true, archived: false },
      { name: '2.38.2', released: false, archived: false },
      { name: '2.38.3', released: false, archived: false }]);

    it('no unreleased versions', async () => {
      const jira = createJiraClient([{ name: '2.57', released: true, archived: false }]);
      await expect(findBuildVersionFixVersion(jira, 'KEY', '2.57-SNAPSHOT')).resolves.toBeNull();
      expect(logTester.logsParams).toStrictEqual(["KEY: No unreleased versions found"]);
    });

    it('master snapshot matches exact version', async () => {
      await expect(findBuildVersionFixVersion(ltaVersions, 'KEY', '2.57-SNAPSHOT')).resolves.toBe('2.57');
      expect(logTester.logsParams).toStrictEqual(["KEY: Found 4 unreleased versions 2.38.2, 2.38.3, 2.55.1, 2.57, using 2.57"]);
    });

    it('LTA snapshot matches exact bugfix version', async () => {
      await expect(findBuildVersionFixVersion(ltaVersions, 'KEY', '2.38.2-SNAPSHOT')).resolves.toBe('2.38.2');
    });

    it('version without SNAPSHOT suffix', async () => {
      await expect(findBuildVersionFixVersion(ltaVersions, 'KEY', '2.38.2')).resolves.toBe('2.38.2');
    });

    it('lowercase SNAPSHOT suffix', async () => {
      await expect(findBuildVersionFixVersion(ltaVersions, 'KEY', '2.38.2-snapshot')).resolves.toBe('2.38.2');
    });

    it('trailing zero matches', async () => {
      await expect(findBuildVersionFixVersion(ltaVersions, 'KEY', '2.57.0-SNAPSHOT')).resolves.toBe('2.57');
    });

    it('released version falls back to the next bugfix in the same release line', async () => {
      await expect(findBuildVersionFixVersion(ltaVersions, 'KEY', '2.55-SNAPSHOT')).resolves.toBe('2.55.1');
    });

    it('released bugfix falls back to the next bugfix in the same release line', async () => {
      await expect(findBuildVersionFixVersion(ltaVersions, 'KEY', '2.38.1-SNAPSHOT')).resolves.toBe('2.38.2');
    });

    it('lower version in the same release line is not used', async () => {
      const jira = createJiraClientSimple(['2.38.1']);
      await expect(findBuildVersionFixVersion(jira, 'KEY', '2.38.2-SNAPSHOT')).resolves.toBeNull();
      expect(logTester.logsParams).toStrictEqual(["KEY: Found 1 unreleased versions 2.38.1, none of them matches build version 2.38.2-SNAPSHOT"]);
    });

    it('version from another release line is not used', async () => {
      await expect(findBuildVersionFixVersion(ltaVersions, 'KEY', '2.56-SNAPSHOT')).resolves.toBeNull();
      expect(logTester.logsParams).toStrictEqual(["KEY: Found 4 unreleased versions 2.38.2, 2.38.3, 2.55.1, 2.57, none of them matches build version 2.56-SNAPSHOT"]);
    });

    it('prerelease of the same version is not used', async () => {
      const jira = createJiraClientSimple(['8.32-M1']);
      await expect(findBuildVersionFixVersion(jira, 'KEY', '8.32-SNAPSHOT')).resolves.toBeNull();
    });

    it('release is preferred over a lower prerelease', async () => {
      const jira = createJiraClientSimple(['8.32-M1', '8.32']);
      await expect(findBuildVersionFixVersion(jira, 'KEY', '8.32-SNAPSHOT')).resolves.toBe('8.32');
    });

    it('prerelease snapshot matches its prerelease', async () => {
      const jira = createJiraClientSimple(['8.32-M1', '8.32']);
      await expect(findBuildVersionFixVersion(jira, 'KEY', '8.32-M1-SNAPSHOT')).resolves.toBe('8.32-M1');
    });

    it('major-only Jira version', async () => {
      const jira = createJiraClientSimple(['8', '9']);
      await expect(findBuildVersionFixVersion(jira, 'KEY', '8.0-SNAPSHOT')).resolves.toBe('8');
    });
  });
});
