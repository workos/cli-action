const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const actionPath = process.env.ACTION_UNDER_TEST || path.join(__dirname, '..', 'index.js');
const actionSource = fs.readFileSync(actionPath, 'utf8');

async function runAction(version) {
    const downloads = [];
    const failures = [];
    const core = {
        getInput: () => version,
        setFailed: error => failures.push(error),
        addPath: () => {},
    };
    const toolCache = {
        downloadTool: async url => {
            downloads.push(url);
            return '/tmp/workos-cli.tar.gz';
        },
        extractTar: async () => '/tmp/workos-cli',
        extractZip: async () => '/tmp/workos-cli',
    };

    vm.runInNewContext(actionSource, {
        require: moduleName => {
            if (moduleName === '@actions/core') return core;
            if (moduleName === '@actions/tool-cache') return toolCache;
            throw new Error(`Unexpected module: ${moduleName}`);
        },
        process: { platform: 'linux', arch: 'x64' },
    }, { filename: actionPath });
    await new Promise(resolve => setImmediate(resolve));

    return { downloads, failures };
}

test('rejects unsafe versions before downloading and preserves supported tags', async () => {
    for (const version of [
        '../v1.2.3',
        'v1.2.3/../../other-release',
        'v1.2.3\nhttps://example.invalid/release',
        'v1.2.3?redirect=https://example.invalid',
        'v1.2.3#fragment',
    ]) {
        const { downloads, failures } = await runAction(version);
        assert.deepEqual(downloads, [], `download attempted for ${JSON.stringify(version)}`);
        assert.match(failures[0], /^Invalid version /);
    }

    for (const [version, expectedUrl] of [
        ['latest', 'https://github.com/workos/workos-cli/releases/latest/download/workos_cli_linux_x86_64.tar.gz'],
        ['v1.2.3+build.4', 'https://github.com/workos/workos-cli/releases/download/v1.2.3+build.4/workos_cli_linux_x86_64.tar.gz'],
        ['1.2.3-rc.1+build.4', 'https://github.com/workos/workos-cli/releases/download/1.2.3-rc.1+build.4/workos_cli_linux_x86_64.tar.gz'],
    ]) {
        const { downloads, failures } = await runAction(version);
        assert.deepEqual(failures, []);
        assert.deepEqual(downloads, [expectedUrl]);
    }
});
