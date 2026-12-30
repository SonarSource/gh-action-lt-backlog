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
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseGradlePropertiesVersion, parsePomVersion, readBuildFileVersion } from './BuildFileVersion.js';

const POM = `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 http://maven.apache.org/maven-v4_0_0.xsd">
  <modelVersion>4.0.0</modelVersion>

  <parent>
    <groupId>org.sonarsource.parent</groupId>
    <artifactId>parent</artifactId>
    <version>88.0.0.3367</version>
  </parent>

  <groupId>org.sonarsource.python</groupId>
  <artifactId>python</artifactId>
  <version>5.36-SNAPSHOT</version>
  <packaging>pom</packaging>

  <dependencies>
    <dependency>
      <groupId>org.example</groupId>
      <artifactId>example</artifactId>
      <version>1.2.3</version>
    </dependency>
  </dependencies>
</project>
`;

describe('BuildFileVersion', () => {
  describe('parseGradlePropertiesVersion', () => {
    it('simple', () => {
      expect(parseGradlePropertiesVersion('group=org.sonarsource.text\nversion=2.57-SNAPSHOT\ndescription=Analyzer for Text Files\n')).toBe('2.57-SNAPSHOT');
    });

    it('whitespace and colon separator', () => {
      expect(parseGradlePropertiesVersion('  version : 2.38.2-SNAPSHOT  ')).toBe('2.38.2-SNAPSHOT');
    });

    it('whitespace separator', () => {
      expect(parseGradlePropertiesVersion('version 2.57-SNAPSHOT')).toBe('2.57-SNAPSHOT');
    });

    it('missing value', () => {
      expect(parseGradlePropertiesVersion('version \nversion=\nversion =\nversion :\nversion = \n')).toBeNull();
    });

    it('missing value does not override previous version', () => {
      expect(parseGradlePropertiesVersion('version=1.0\nversion =\nversion :')).toBe('1.0');
    });

    it('CRLF line endings', () => {
      expect(parseGradlePropertiesVersion('group=org.sonarsource.iac\r\nversion=2.31-SNAPSHOT\r\n')).toBe('2.31-SNAPSHOT');
    });

    it('ignores comments and similar keys', () => {
      expect(parseGradlePropertiesVersion('# version=1.0\n! version=1.1\nkotlin.version=2.0.0\nversionCode=42\ngoVersion=1.27.3\nversion=3.0')).toBe('3.0');
    });

    it('last occurrence wins', () => {
      expect(parseGradlePropertiesVersion('version=1.0\nversion=2.0')).toBe('2.0');
    });

    it('missing version', () => {
      expect(parseGradlePropertiesVersion('group=org.sonarsource.text\n')).toBeNull();
    });
  });

  describe('parsePomVersion', () => {
    it('project version, not parent or dependency version', () => {
      expect(parsePomVersion(POM)).toBe('5.36-SNAPSHOT');
    });

    it('version without parent', () => {
      expect(parsePomVersion('<project><modelVersion>4.0.0</modelVersion><version>1.2</version></project>')).toBe('1.2');
    });

    it('ignores commented out version', () => {
      expect(parsePomVersion('<project><!-- <version>0.1</version> --><version> 1.2 </version></project>')).toBe('1.2');
    });

    it('ignores self-closing elements', () => {
      expect(parsePomVersion('<project><relativePath/><parent><relativePath /><version>9</version></parent><version>1.2</version></project>')).toBe('1.2');
    });

    it('version inherited from parent', () => {
      expect(parsePomVersion('<project><parent><version>9</version></parent><artifactId>child</artifactId></project>')).toBeNull();
    });

    it('unterminated version', () => {
      expect(parsePomVersion('<project><version>1.2')).toBeNull();
    });

    it('unterminated tag', () => {
      expect(parsePomVersion('<project><version')).toBeNull();
    });

    it('unterminated comment', () => {
      expect(parsePomVersion('<project><!-- <version>1.2</version>')).toBeNull();
    });

    it('ignores markup in CDATA section', () => {
      expect(parsePomVersion('<project><description><![CDATA[<p>Text</p> <version>0.1</version>]]></description><version>1.2</version></project>')).toBe('1.2');
    });

    it('unterminated CDATA section', () => {
      expect(parsePomVersion('<project><description><![CDATA[ <version>1.2</version>')).toBeNull();
    });
  });

  describe('readBuildFileVersion', () => {
    let directory: string;

    beforeEach(() => {
      directory = mkdtempSync(join(tmpdir(), 'build-file-version-'));
    });

    afterEach(() => {
      rmSync(directory, { recursive: true, force: true });
    });

    it('no build file', () => {
      expect(readBuildFileVersion(directory)).toBeNull();
    });

    it('gradle.properties', () => {
      writeFileSync(join(directory, 'gradle.properties'), 'version=2.57-SNAPSHOT\n');
      expect(readBuildFileVersion(directory)).toStrictEqual({ fileName: 'gradle.properties', version: '2.57-SNAPSHOT' });
    });

    it('pom.xml', () => {
      writeFileSync(join(directory, 'pom.xml'), POM);
      expect(readBuildFileVersion(directory)).toStrictEqual({ fileName: 'pom.xml', version: '5.36-SNAPSHOT' });
    });

    it('gradle.properties has priority over pom.xml', () => {
      writeFileSync(join(directory, 'gradle.properties'), 'version=2.57-SNAPSHOT\n');
      writeFileSync(join(directory, 'pom.xml'), POM);
      expect(readBuildFileVersion(directory)).toStrictEqual({ fileName: 'gradle.properties', version: '2.57-SNAPSHOT' });
    });

    it('gradle.properties without version', () => {
      writeFileSync(join(directory, 'gradle.properties'), 'org.gradle.parallel=true\n');
      expect(() => readBuildFileVersion(directory)).toThrow('Could not find the project version in gradle.properties');
    });

    it('pom.xml without version', () => {
      writeFileSync(join(directory, 'pom.xml'), '<project><parent><version>9</version></parent></project>');
      expect(() => readBuildFileVersion(directory)).toThrow('Could not find the project version in pom.xml');
    });

    it('unsupported version', () => {
      writeFileSync(join(directory, 'pom.xml'), '<project><version>${revision}</version></project>');
      expect(() => readBuildFileVersion(directory)).toThrow("Unsupported project version '${revision}' in pom.xml. Expected a numeric version like 1.2 or 1.2.3-SNAPSHOT");
    });

    it('unreadable build file', () => {
      mkdirSync(join(directory, 'pom.xml')); // A directory with that name can not be read as a file
      expect(() => readBuildFileVersion(directory)).toThrow('EISDIR');
    });
  });
});
