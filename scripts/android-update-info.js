#!/usr/bin/env node
'use strict';

const { createHash } = require('crypto');
const { readFileSync, writeFileSync } = require('fs');
const path = require('path');
const { parseArgs } = require('util');

// 안드로이드 릴리즈에 APK와 함께 올리는 버전 정보(turink-toys-android.json)를 만든다.
// 앱이 이 파일을 읽어 새 버전을 알리고, 적힌 크기와 SHA-256이 맞는 APK만 설치한다.
//
//   cd android && ./gradlew assembleRelease && cd ..
//   node scripts/android-update-info.js --ko "달라진 점" --ko "다른 점" --en "What changed" --en "Another change"

const android = path.join(__dirname, '..', 'android');
const output = path.join(android, 'app', 'build', 'outputs', 'apk', 'release');

const { values: notes } = parseArgs({
  options: { ko: { type: 'string', multiple: true }, en: { type: 'string', multiple: true } },
});
if (!notes.ko || !notes.en) {
  console.error('달라진 점을 두 언어로 적어 주세요: --ko "…" --en "…"');
  process.exit(1);
}

const [built] = JSON.parse(readFileSync(path.join(output, 'output-metadata.json'), 'utf8')).elements;
const apk = readFileSync(path.join(output, built.outputFile));
const minSdk = Number(/minSdk = (\d+)/.exec(readFileSync(path.join(android, 'app', 'build.gradle.kts'), 'utf8'))[1]);

const info = {
  versionCode: built.versionCode,
  versionName: built.versionName,
  minSdk,
  url: `https://github.com/reinlainer/turink-toys/releases/download/android-v${built.versionName}/turink-toys-android-${built.versionName}.apk`,
  size: apk.length,
  sha256: createHash('sha256').update(apk).digest('hex'),
  notes: { ko: notes.ko, en: notes.en },
};
const file = path.join(output, 'turink-toys-android.json');
writeFileSync(file, `${JSON.stringify(info, null, 2)}\n`);
console.log(file);
