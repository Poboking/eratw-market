// 外链条目专项测试：node --test scripts/market.test.mjs（零依赖，只跑 CLI 子进程）
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const SCRIPT = join(ROOT, 'scripts', 'market.mjs');
const REAL_EXT = join(ROOT, 'external-packs.json');
const DATE = '2026-12-04T02:00:00Z';
const truth = JSON.parse(readFileSync(REAL_EXT, 'utf8'));

const tmp = () => mkdtempSync(join(tmpdir(), 'market-ext-'));
const run = (args, cwd = ROOT) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8' });
const writeJson = (p, v) => writeFileSync(p, JSON.stringify(v, null, 2) + '\n');
const clone = (v) => JSON.parse(JSON.stringify(v));
const emptyPacks = (d) => { const p = join(d, 'packs'); mkdirSync(p); return p; };

function makePack(packs, kind, id, version, fileName, content) {
  const dir = join(packs, kind, id, version);
  mkdirSync(join(dir, 'files'), { recursive: true });
  const bytes = Buffer.from(content);
  writeFileSync(join(dir, 'files', fileName), bytes);
  const sha = createHash('sha256').update(bytes).digest('hex');
  writeJson(join(dir, 'pack.json'), {
    schema: 1, kind, id, version, name: `${id} name`, author: 'tester', license: 'mit',
    redistribute: true, minAppVersion: '0.2.489',
    files: [{ path: `files/${fileName}`, bytes: bytes.length, sha256: sha }],
  });
  return { id, version, sha, bytes: bytes.length };
}

test('validate packs 通过，并单独覆盖两条外链（不套逐文件 sha256）', () => {
  const r = run(['validate', 'packs']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /ok external resource-pack\/tw-background-pack@1\.0\.0 bytes=220262363/);
  assert.match(r.stdout, /ok external resource-pack\/tw-bgm-pack@1\.0\.0 bytes=895826624/);
  assert.match(r.stdout, /2 条外链条目通过（仅形状校验，无逐文件 sha256）/);
});

test('index 合并外链：按 (kind,id) 字典序、键序规范、bytes 保留大值', () => {
  const d = tmp(), facts = join(d, 'facts.jsonl'), out = join(d, 'index.json');
  writeFileSync(facts, '\n');
  const r = run(['index', emptyPacks(d), facts, out, REAL_EXT, '--commit-date', DATE]);
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(readFileSync(out, 'utf8'));
  assert.deepEqual(doc.packs.map((p) => `${p.kind}/${p.id}`), ['resource-pack/tw-background-pack', 'resource-pack/tw-bgm-pack']);
  assert.deepEqual(Object.keys(doc.packs[0]), ['kind', 'id', 'version', 'name', 'author', 'license', 'minAppVersion', 'zip', 'fileCount', 'unpackedBytes']);
  assert.equal(doc.packs[0].zip.bytes, 220262363);
  assert.equal(doc.packs[1].zip.bytes, 895826624);
  assert.ok(doc.packs[1].zip.bytes > 64 * 1024 * 1024);
  assert.equal(doc.packs[0].unpackedBytes, 219915846);
  assert.equal(doc.packs[1].unpackedBytes, 928441294);
  assert.equal(doc.generatedAt, new Date(DATE).toISOString());
});

test('三条幂等/字节稳定断言：同输入重跑全等 / 乱序事实全等 / generatedAt 锚定', () => {
  const d = tmp(), packs = emptyPacks(d);
  const a = makePack(packs, 'kojo-pack', 'demo-a', '1.0.0', 'a.txt', 'alpha');
  const b = makePack(packs, 'dict-pack', 'demo-b', '1.0.0', 'b.txt', 'beta');
  const line = (m) => JSON.stringify({ id: m.id, version: m.version, url: `https://example.com/${m.id}.zip`, sha256: m.sha, bytes: m.bytes });
  const facts = join(d, 'facts.jsonl');
  writeFileSync(facts, `${line(a)}\n${line(b)}\n`);
  const outs = ['index.json', 'rerun.json', 'rev.json'].map((f) => join(d, f));
  for (const o of outs) {
    const r = run(['index', packs, facts, o, REAL_EXT, '--commit-date', DATE]);
    assert.equal(r.status, 0, r.stderr);
  }
  writeFileSync(join(d, 'rev.jsonl'), `${line(b)}\n${line(a)}\n`);
  const rr = run(['index', packs, join(d, 'rev.jsonl'), outs[2], REAL_EXT, '--commit-date', DATE]);
  assert.equal(rr.status, 0, rr.stderr);
  assert.ok(readFileSync(outs[0]).equals(readFileSync(outs[1])), '断言1：同输入重跑应逐字节全等');
  assert.ok(readFileSync(outs[0]).equals(readFileSync(outs[2])), '断言2：事实乱序应逐字节全等');
  assert.match(readFileSync(outs[0], 'utf8'), new RegExp(`"generatedAt": "${new Date(DATE).toISOString()}"`));
});

test('外链清单条目乱序 -> index 字节不变', () => {
  const d = tmp(), facts = join(d, 'facts.jsonl'), packs = emptyPacks(d);
  writeFileSync(facts, '\n');
  const ext1 = join(d, 'e1.json'), ext2 = join(d, 'e2.json');
  writeJson(ext1, truth);
  writeJson(ext2, [...truth].reverse());
  const o1 = join(d, 'o1.json'), o2 = join(d, 'o2.json');
  for (const [ext, out] of [[ext1, o1], [ext2, o2]]) {
    const r = run(['index', packs, facts, out, ext, '--commit-date', DATE]);
    assert.equal(r.status, 0, r.stderr);
  }
  assert.ok(readFileSync(o1).equals(readFileSync(o2)));
});

test('外链大包不受 64 MiB 闸（远超本地包上限仍通过）', () => {
  const d = tmp(), ext = join(d, 'ext.json'), facts = join(d, 'facts.jsonl');
  const e = clone(truth[0]);
  e.zip.bytes = 2_000_000_000;
  writeJson(ext, [e]);
  writeFileSync(facts, '\n');
  const r = run(['index', emptyPacks(d), facts, join(d, 'o.json'), ext, '--commit-date', DATE]);
  assert.equal(r.status, 0, r.stderr);
});

const badCases = [
  ['kind 为本地包种类', (e) => { e.kind = 'mod-pack'; }],
  ['kind 未知', (e) => { e.kind = 'whatever'; }],
  ['http url', (e) => { e.zip.url = 'http://example.com/a.zip'; }],
  ['sha256 大写', (e) => { e.zip.sha256 = e.zip.sha256.toUpperCase(); }],
  ['sha256 长度错', (e) => { e.zip.sha256 = 'abc'; }],
  ['bytes 为 0', (e) => { e.zip.bytes = 0; }],
  ['bytes 为负', (e) => { e.zip.bytes = -1; }],
  ['bytes 非整数', (e) => { e.zip.bytes = 1.5; }],
  ['fileCount 为负', (e) => { e.fileCount = -1; }],
  ['unpackedBytes 为负', (e) => { e.unpackedBytes = -1; }],
  ['id 形态错', (e) => { e.id = 'Bad ID'; }],
  ['version 形态错', (e) => { e.version = 'v1'; }],
  ['缺 license', (e) => { delete e.license; }],
  ['未知字段', (e) => { e.evil = 1; }],
  ['zip 缺 url', (e) => { delete e.zip.url; }],
  ['zip 含未知字段', (e) => { e.zip.size = 1; }],
];
for (const [label, mutate] of badCases) {
  test(`外链非法形状被拒：${label}`, () => {
    const d = tmp(), packs = emptyPacks(d), ext = join(d, 'ext.json');
    const e = clone(truth[0]); mutate(e);
    writeJson(ext, [e]);
    const r = run(['validate', packs, ext]);
    assert.notEqual(r.status, 0, `${label} 应被拒`);
    assert.match(r.stderr, /FAIL/);
  });
}

test('外链清单顶层非数组被拒', () => {
  const d = tmp(), ext = join(d, 'ext.json');
  writeJson(ext, { kind: 'resource-pack' });
  const r = run(['validate', emptyPacks(d), ext]);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /顶层必须是数组/);
});

test('外链清单同 (kind,id) 重复被拒', () => {
  const d = tmp(), ext = join(d, 'ext.json');
  writeJson(ext, [truth[0], clone(truth[0])]);
  const r = run(['validate', emptyPacks(d), ext]);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /重复 \(kind,id\)/);
});

test('packs/** 下 resource-pack 仍被拒（CI 上传面堵死）', () => {
  const d = tmp(), packs = emptyPacks(d), ext = join(d, 'ext.json');
  makePack(packs, 'resource-pack', 'smuggle', '1.0.0', 'a.txt', 'x');
  writeJson(ext, []);
  const r = run(['validate', packs, ext]);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /未知 kind/);
});

test('manifest/stamp 保留 overrideFunctions（非空数组与显式空数组都不丢）', () => {
  const d = tmp(), packs = emptyPacks(d);
  makePack(packs, 'kojo-pack', 'demo-a', '1.0.0', 'a.txt', 'alpha');
  const mf = join(packs, 'kojo-pack', 'demo-a', '1.0.0', 'pack.json');

  for (const names of [['GET_MESSAGE', 'SHOW_STATUS'], []]) {
    const j = JSON.parse(readFileSync(mf, 'utf8'));
    j.overrideFunctions = names;
    writeJson(mf, j);

    const r = run(['manifest', packs, 'kojo-pack/demo-a/1.0.0']);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout).overrideFunctions, names);

    const s = run(['stamp', packs, 'kojo-pack/demo-a/1.0.0']);
    assert.equal(s.status, 0, s.stderr);
    assert.deepEqual(JSON.parse(readFileSync(mf, 'utf8')).overrideFunctions, names);

    const v = run(['validate', packs]);
    assert.equal(v.status, 0, v.stderr);
  }
});

test('validate 对非数组 files 走 FAIL 而不是未捕获 TypeError', () => {
  for (const bad of [42, 'files/a.txt', null, { length: 1 }]) {
    const d = tmp(), packs = emptyPacks(d);
    makePack(packs, 'kojo-pack', 'demo-a', '1.0.0', 'a.txt', 'alpha');
    const mf = join(packs, 'kojo-pack', 'demo-a', '1.0.0', 'pack.json');
    const j = JSON.parse(readFileSync(mf, 'utf8'));
    j.files = bad;
    writeJson(mf, j);
    const r = run(['validate', packs]);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /FAIL .*files 必须是数组/);
    assert.doesNotMatch(r.stderr, /TypeError/);
  }
});

test('zip 条目路径含冒号被拒（与 Worker 端 NTFS 备用数据流闸同口径）', () => {
  const d = tmp(), packs = emptyPacks(d);
  makePack(packs, 'kojo-pack', 'demo-a', '1.0.0', 'a.txt', 'alpha');
  const zipPath = join(d, 'demo.zip');
  const z = run(['zip', packs, 'kojo-pack/demo-a/1.0.0', zipPath]);
  assert.equal(z.status, 0, z.stderr);
  // 把本地头与中央目录里的同名条目改成等长冒号名（CRC/长度不变，只改路径字节）。
  const buf = readFileSync(zipPath);
  let n = 0;
  for (let i = buf.indexOf('files/a.txt'); i >= 0; i = buf.indexOf('files/a.txt', i + 1)) {
    buf.write('files/a:b.c', i, 'latin1');
    n += 1;
  }
  assert.equal(n, 2, '应同时在本地头与中央目录改名');
  writeFileSync(zipPath, buf);
  const r = run(['verify', packs, 'kojo-pack/demo-a/1.0.0', zipPath]);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /含冒号/);
});
