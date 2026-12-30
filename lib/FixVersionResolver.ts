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

import { JiraClient } from './JiraClient.js';

const SNAPSHOT_SUFFIX = /-SNAPSHOT$/i;
const RELEASE_LINE_LENGTH = 2; // major.minor

export function findLowestUnreleasedFixVersion(jira: JiraClient, projectKey: string): Promise<string | null> {
  return selectUnreleasedVersion(jira, projectKey, unreleased => unreleased[0]);
}

export function findHighestUnreleasedFixVersion(jira: JiraClient, projectKey: string): Promise<string | null> {
  return selectUnreleasedVersion(jira, projectKey, unreleased => unreleased.at(-1));
}

/**
 * Finds the lowest unreleased version that is not lower than the build version and belongs to the same major.minor release line.
 * Build version 2.57-SNAPSHOT matches 2.57. Build version 2.55-SNAPSHOT matches 2.55.1 when 2.55 is already released.
 */
export function findBuildVersionFixVersion(jira: JiraClient, projectKey: string, buildVersion: string): Promise<string | null> {
  const target = buildVersion.replace(SNAPSHOT_SUFFIX, '');
  return selectUnreleasedVersion(
    jira,
    projectKey,
    unreleased => unreleased.find(x => isSameReleaseLine(x, target) && compareVersionNames(x, target) >= 0),
    `build version ${buildVersion}`);
}

async function selectUnreleasedVersion(jira: JiraClient, projectKey: string, select: (sortedUnreleased: string[]) => string | undefined, criteria: string = ''): Promise<string | null> {
  const allVersions = await jira.findProjectVersions(projectKey);
  const unreleased = allVersions.filter(x => !x.released && !x.archived).map(x => x.name).toSorted(compareVersionNames);
  if (unreleased.length === 0) {
    console.log(`${projectKey}: No unreleased versions found`);
    return null;
  }
  const found = `${projectKey}: Found ${unreleased.length} unreleased versions ${unreleased.join(', ')}`;
  const selected = select(unreleased);
  if (selected === undefined) {
    console.log(`${found}, none of them matches ${criteria}`);
    return null;
  }
  console.log(`${found}, using ${selected}`);
  return selected;
}

function isSameReleaseLine(leftName: string, rightName: string): boolean {
  const left = parseVersion(leftName).numbers;
  const right = parseVersion(rightName).numbers;
  for (let i = 0; i < RELEASE_LINE_LENGTH; i++) {
    if ((left[i] ?? 0) !== (right[i] ?? 0)) {
      return false;
    }
  }
  return true;
}

function compareVersionNames(leftName: string, rightName: string): number {
  const left = parseVersion(leftName);
  const right = parseVersion(rightName);
  for (let i = 0; i < Math.max(left.numbers.length, right.numbers.length); i++) {
    const sign = Math.sign((left.numbers[i] ?? 0) - (right.numbers[i] ?? 0));
    if (sign !== 0) {
      return sign;
    }
  }
  return left.suffix.localeCompare(right.suffix, 'en', { numeric: true });
}

function parseVersion(name: string): { numbers: number[], suffix: string } {
  const index = name.indexOf('-');
  const numbers = index < 0 ? name : name.substring(0, index);
  const suffix = index < 0 ? 'ZZZ' : name.substring(index + 1); // ZZZ: Push normal release 1.0 after milestone 1.0-M1
  return { numbers: numbers.split('.').map(x => Number.parseInt(x, 10) || 0), suffix };
}
