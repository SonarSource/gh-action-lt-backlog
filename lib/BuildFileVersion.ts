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

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const GRADLE_PROPERTIES = 'gradle.properties';
export const POM_XML = 'pom.xml';

export type BuildFileVersion = {
  fileName: string;
  version: string;
};

// Properties format accepts '=', ':' or whitespace as the separator. The value must not start with a separator, so 'version =' without a value does not capture '='.
const GRADLE_VERSION_PATTERN = /^\s*version(?:\s*[=:]\s*|\s+)([^\s=:]\S*)\s*$/;
const POM_PROJECT_CHILD_DEPTH = 2; // <project> is depth 1, its direct children are depth 2. <parent><version> is deeper and must be ignored.
const VERSION_PATTERN = /^\d+(?:\.\d+)*(?:-\S+)?$/;
// Sections whose content is not markup. They are skipped up to their own terminator, not up to the next '>'.
const SKIPPED_SECTIONS = [
  { open: '<!--', close: '-->' },
  { open: '<![CDATA[', close: ']]>' },
];

/**
 * Reads the project version from gradle.properties, or from pom.xml when gradle.properties does not exist.
 * Returns null when none of these files exists in the directory, typically because the repository was not checked out.
 * Throws when the build file exists, but does not contain a supported version.
 */
export function readBuildFileVersion(directory: string): BuildFileVersion | null {
  const gradleProperties = readOptionalFile(join(directory, GRADLE_PROPERTIES));
  if (gradleProperties !== null) {
    return validateVersion(GRADLE_PROPERTIES, parseGradlePropertiesVersion(gradleProperties));
  }
  const pom = readOptionalFile(join(directory, POM_XML));
  if (pom !== null) {
    return validateVersion(POM_XML, parsePomVersion(pom));
  }
  return null;
}

export function parseGradlePropertiesVersion(content: string): string | null {
  let version: string | null = null;
  for (const line of content.split(/\r?\n/)) {
    const match = GRADLE_VERSION_PATTERN.exec(line);
    if (match) {
      version = match[1]; // The last occurrence wins, like in java.util.Properties
    }
  }
  return version;
}

export function parsePomVersion(content: string): string | null {
  let depth = 0;
  for (const { tag, end } of xmlTags(content)) {
    if (tag.startsWith('/')) {
      depth--;
    } else if (isOpeningTag(tag)) {
      depth++;
      if (depth === POM_PROJECT_CHILD_DEPTH && tag.trim() === 'version') {
        return readElementText(content, end);
      }
    }
  }
  return null;
}

// Minimal XML tag scanner, enough to find direct children of <project>. It skips comments, CDATA sections, processing instructions and declarations.
function* xmlTags(xml: string): Generator<{ tag: string, end: number }> {
  let start = xml.indexOf('<');
  while (start >= 0) {
    const skipped = SKIPPED_SECTIONS.find(x => xml.startsWith(x.open, start));
    const end = xml.indexOf(skipped?.close ?? '>', start);
    if (end < 0) {
      return;
    }
    if (!skipped) {
      yield { tag: xml.substring(start + 1, end), end: end + 1 };
    }
    start = xml.indexOf('<', end);
  }
}

function isOpeningTag(tag: string): boolean {
  return !tag.startsWith('?') && !tag.startsWith('!') && !tag.endsWith('/');
}

function readElementText(xml: string, start: number): string | null {
  const end = xml.indexOf('<', start);
  return end < 0 ? null : xml.substring(start, end).trim();
}

function validateVersion(fileName: string, version: string | null): BuildFileVersion {
  if (version === null) {
    throw new Error(`Could not find the project version in ${fileName}`);
  }
  if (!VERSION_PATTERN.test(version)) {
    throw new Error(`Unsupported project version '${version}' in ${fileName}. Expected a numeric version like 1.2 or 1.2.3-SNAPSHOT`);
  }
  return { fileName, version };
}

function readOptionalFile(path: string): string | null {
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return null;
    }
    throw error;
  }
}
