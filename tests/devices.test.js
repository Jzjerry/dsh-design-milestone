import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  DEVICE_PROFILES,
  globToRegExp,
  injectDeviceBinds,
  normalizeDeviceDeclarations,
  resolveDevices,
} from '../src/host/devices.js';
import { makeExec } from '../src/host/index.js';
import { buildSchema, loadPreset, schemaHash, validateSchema } from '../src/host/schema.js';
import { MilestoneService } from '../src/host/service.js';
import { silentLogger } from './helpers.js';

/** A `node:fs/promises` stand-in with a fixed /dev inventory. */
function fakeFs(tree) {
  return {
    async readdir(dir) {
      if (!Object.hasOwn(tree, dir)) {
        throw Object.assign(new Error(`ENOENT: ${dir}`), { code: 'ENOENT' });
      }
      return tree[dir].map(({ name, symlink = false, directory = false }) => ({
        name,
        isSymbolicLink: () => symlink,
        isCharacterDevice: () => !symlink && !directory,
        isBlockDevice: () => false,
      }));
    },
  };
}

const NVIDIA_TREE = {
  '/dev': [
    { name: 'nvidia0' }, { name: 'nvidia1' }, { name: 'nvidiactl' },
    { name: 'nvidia-uvm' }, { name: 'nvidia-uvm-tools' }, { name: 'nvidia-modeset' },
    { name: 'nvidia-link', symlink: true }, { name: 'null' }, { name: 'sda', directory: true },
  ],
  '/dev/nvidia-caps': [{ name: 'nvidia-cap1' }, { name: 'nvidia-cap2' }, { name: 'evil', symlink: true }],
  '/dev/dri': [{ name: 'renderD128' }, { name: 'card0' }],
};

const EXPECTED_NVIDIA = [
  '/dev/nvidia-caps/nvidia-cap1',
  '/dev/nvidia-caps/nvidia-cap2',
  '/dev/nvidia-modeset',
  '/dev/nvidia-uvm',
  '/dev/nvidia-uvm-tools',
  '/dev/nvidia0',
  '/dev/nvidia1',
  '/dev/nvidiactl',
];

function minimalSchema(overrides = {}) {
  return {
    schema_version: 1,
    preset: 'gpu_kernel',
    project_name: 'demo',
    eval_pipeline: {
      executable: 'python3',
      args: ['bench/eval.py'],
      cwd: '.',
      timeout_sec: 900,
      use_worktree: true,
      protected_files: ['bench/**'],
      clean: [],
      ...overrides,
    },
    raw_metrics: {},
    derived_metrics: {},
    constraints: [],
  };
}

test('device declarations accept capability tokens and /dev paths only', () => {
  assert.deepEqual(normalizeDeviceDeclarations('nvidia'), ['nvidia']);
  assert.deepEqual(normalizeDeviceDeclarations(['nvidia', '/dev/nvidia0', 'nvidia']), ['nvidia', '/dev/nvidia0']);
  assert.deepEqual(normalizeDeviceDeclarations(['rocm', '/dev/dri/renderD*']), ['rocm', '/dev/dri/renderD*']);
  assert.throws(() => normalizeDeviceDeclarations([]), /non-empty/);
  assert.throws(() => normalizeDeviceDeclarations([123]), /valid device token/);
  assert.throws(() => normalizeDeviceDeclarations(['']), /valid device token/);
  assert.throws(() => normalizeDeviceDeclarations(['/etc/passwd']), /absolute \/dev path/);
  assert.throws(() => normalizeDeviceDeclarations(['/dev/../etc']), /absolute \/dev path/);
  assert.throws(() => normalizeDeviceDeclarations(['/dev/nvidia 0']), /valid device token/);
});

test('globToRegExp matches one path segment and never crosses a slash', () => {
  assert.equal(globToRegExp('nvidia[0-9]*').test('nvidia0'), true);
  assert.equal(globToRegExp('nvidia[0-9]*').test('nvidiactl'), false);
  assert.equal(globToRegExp('renderD*').test('renderD128'), true);
  assert.equal(globToRegExp('card?').test('card0'), true);
  assert.equal(globToRegExp('card?').test('card10'), false);
  assert.equal(globToRegExp('nvidiactl').test('nvidiactl'), true);
  assert.equal(globToRegExp('*').test('a/b'), false);
});

test('resolveDevices expands builtin tokens, skips symlinks/directories/absent families', async () => {
  const resolved = await resolveDevices(fakeFs(NVIDIA_TREE), ['nvidia']);
  assert.deepEqual(resolved, EXPECTED_NVIDIA);
  assert.deepEqual(await resolveDevices(fakeFs(NVIDIA_TREE), ['/dev/nvidia0']), ['/dev/nvidia0']);
  assert.deepEqual(await resolveDevices(fakeFs(NVIDIA_TREE), ['rocm']), ['/dev/dri/card0', '/dev/dri/renderD128']);
  assert.deepEqual(await resolveDevices(fakeFs(NVIDIA_TREE), ['nvidia', 'rocm']).then((r) => r.length), 10);
  assert.deepEqual(await resolveDevices(fakeFs({}), ['nvidia']), []);
});

test('injectDeviceBinds inserts binds before -- and preserves the original argv', () => {
  const argv = ['bwrap', '--ro-bind', '/', '/', '--dev', '/dev', '--', 'python3', 'bench/eval.py'];
  const out = injectDeviceBinds(argv, ['/dev/nvidia0', '/dev/nvidiactl']);
  const sep = out.indexOf('--');
  assert.deepEqual(out.slice(sep - 6, sep), [
    '--dev-bind', '/dev/nvidia0', '/dev/nvidia0',
    '--dev-bind', '/dev/nvidiactl', '/dev/nvidiactl',
  ]);
  assert.deepEqual(out.slice(sep + 1), ['python3', 'bench/eval.py']);
  assert.deepEqual(argv, ['bwrap', '--ro-bind', '/', '/', '--dev', '/dev', '--', 'python3', 'bench/eval.py']);
});

test('injectDeviceBinds fails loudly for non-bwrap backends and missing separators', () => {
  assert.throws(
    () => injectDeviceBinds(['landlock-run', '--', 'python3'], ['/dev/nvidia0']),
    /bwrap sandbox backend/,
  );
  assert.throws(() => injectDeviceBinds(['bwrap', '--dev', '/dev'], ['/dev/nvidia0']), /command separator/);
});

test('makeExec keeps the official confinement and injects only the granted nodes', async () => {
  const spawned = [];
  const subprocess = {
    async resolveExecutable(name) { return name; },
    spawn({ argv }) {
      spawned.push(argv);
      return {
        done: Promise.resolve({ exitCode: 0 }),
        collected: {
          stdout: { readFrom: () => ({ text: '' }) },
          stderr: { readFrom: () => ({ text: '' }) },
        },
        terminate() {},
      };
    },
  };
  const sandbox = {
    async confine(argv) {
      return {
        argv: ['bwrap', '--ro-bind', '/', '/', '--dev', '/dev', '--', ...argv],
        enforcement: 'full',
        denialSignatures: [],
        runnerFailureRules: [],
      };
    },
  };
  const exec = makeExec({ subprocess, sandbox, fs: fakeFs(NVIDIA_TREE) });
  const result = await exec(['python3', 'bench/eval.py'], {
    cwd: '/tmp', confine: true, devices: ['nvidia'],
  });
  assert.equal(result.enforcement, 'full');
  assert.deepEqual(result.devicesRequested, ['nvidia']);
  assert.deepEqual(result.devices, EXPECTED_NVIDIA);

  const argv = spawned[0];
  const sep = argv.indexOf('--');
  assert.equal(path.basename(argv[0]), 'bwrap');
  assert.equal(argv[argv.indexOf('--dev') + 1], '/dev');
  const binds = argv.slice(argv.indexOf('--dev-bind'), sep);
  assert.equal(binds.filter((part) => part === '--dev-bind').length, EXPECTED_NVIDIA.length);
  assert.ok(!binds.some((part) => part.includes('nvidia-link') || part.includes('evil')));

  // Without devices, the confined argv is passed through untouched.
  const plain = await exec(['python3', 'bench/eval.py'], { cwd: '/tmp', confine: true });
  assert.deepEqual(plain.devices, []);
  assert.ok(!spawned[1].includes('--dev-bind'));
});

test('makeExec refuses device passthrough without confinement or with no matching nodes', async () => {
  const subprocess = {
    async resolveExecutable(name) { return name; },
    spawn() { throw new Error('should not spawn'); },
  };
  const sandbox = {
    async confine(argv) {
      return { argv: ['bwrap', '--dev', '/dev', '--', ...argv], enforcement: 'full' };
    },
  };
  const exec = makeExec({ subprocess, sandbox, fs: fakeFs(NVIDIA_TREE) });
  await assert.rejects(
    () => exec(['python3'], { cwd: '/tmp', confine: false, devices: ['nvidia'] }),
    /requires OS confinement/,
  );
  const empty = makeExec({ subprocess, sandbox, fs: fakeFs({}) });
  await assert.rejects(
    () => empty(['python3'], { cwd: '/tmp', confine: true, devices: ['nvidia'] }),
    /No accelerator device nodes found/,
  );
});

test('devices/confine are optional and do not perturb existing schema hashes', () => {
  const legacy = validateSchema(structuredClone(minimalSchema()));
  assert.equal(Object.hasOwn(legacy.eval_pipeline, 'devices'), false);
  assert.equal(Object.hasOwn(legacy.eval_pipeline, 'confine'), false);
  const legacyHash = schemaHash(legacy);
  assert.equal(schemaHash(validateSchema(structuredClone(minimalSchema()))), legacyHash);

  const withDevices = validateSchema(structuredClone(minimalSchema({ devices: ['nvidia'] })));
  assert.deepEqual(withDevices.eval_pipeline.devices, ['nvidia']);
  assert.notEqual(schemaHash(withDevices), legacyHash);
  const withConfine = validateSchema(structuredClone(minimalSchema({ confine: false })));
  assert.equal(withConfine.eval_pipeline.confine, false);

  assert.throws(() => validateSchema(minimalSchema({ devices: ['/etc/passwd'] })), /eval_pipeline.devices/);
  assert.throws(() => validateSchema(minimalSchema({ confine: 'no' })), /confine must be a boolean/);
});

test('the gpu_kernel preset declares nvidia passthrough out of the box', async () => {
  const { definition } = await loadPreset(fs, 'gpu_kernel');
  assert.deepEqual(definition.eval_pipeline.devices, ['nvidia']);
  const schema = buildSchema({ preset: 'gpu_kernel', projectName: 'gpu', definition });
  assert.deepEqual(schema.eval_pipeline.devices, ['nvidia']);
  assert.ok(Object.hasOwn(DEVICE_PROFILES, 'nvidia'));
});

test('runPipeline forwards confine/devices and surfaces granted nodes', async () => {
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'milestone-devices-'));
  try {
    const seen = [];
    const exec = async (argv, options) => {
      seen.push({ argv, options });
      return {
        code: 0, stdout: '', stderr: '', timedOut: false, enforcement: 'full',
        devices: ['/dev/nvidia0'], devicesRequested: ['nvidia'],
      };
    };
    const service = new MilestoneService({ fs, exec, config: {}, logger: silentLogger });
    const schema = validateSchema(minimalSchema({ devices: ['nvidia'], cwd: '.' }));
    const result = await service.runPipeline(workspace, schema, undefined, undefined);
    assert.deepEqual(seen[0].options.devices, ['nvidia']);
    assert.equal(seen[0].options.confine, true);
    assert.deepEqual(result.devices, ['/dev/nvidia0']);
    assert.deepEqual(result.devicesRequested, ['nvidia']);
    assert.equal(result.enforcement, 'full');

    const off = validateSchema(minimalSchema({ confine: false }));
    await service.runPipeline(workspace, off, undefined, undefined);
    assert.equal(seen[1].options.confine, false);
    assert.deepEqual(seen[1].options.devices, []);
  } finally {
    await fs.rm(workspace, { recursive: true, force: true });
  }
});
