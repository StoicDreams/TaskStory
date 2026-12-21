import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import vm from 'node:vm';
import { expect, test } from 'vitest';

// webui.worker (webapp/src-js), which calls the site's Rust functions in a Web Worker by name. Both scripts run here as
// they're written, joined as a page and its worker are, with functions of the test's own in place of the WebAssembly.
// This file is the same in every site with these scripts.

const source = name => readFileSync(new URL(`../../webapp/src-js/${name}`, import.meta.url), 'utf8');

function start(functions) {
    let messages = 0;
    const quiet = { log() { }, error() { } };
    let worker;
    const page = {};
    const self = {};
    vm.runInNewContext(source('worker.js').replace("import wasmInit, * as procs from '/webapp.js';", ''), {
        self, console: quiet, procs: functions, wasmInit() { }, setTimeout() { },
        postMessage: data => worker.onmessage({ isTrusted: true, data }),
    });
    const webui = {
        uuid: () => `call-${++messages}`,
        toSnake: name => name.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`),
        wait: ms => sleep(ms / 10),
    };
    const window = { Worker: true, addEventListener: (_event, ready) => { page.ready = ready; } };
    vm.runInNewContext(source('main.js').replace('import.meta.url', "'https://site.test/main.js'"), {
        window, webui, URL, console: quiet,
        Worker: class {
            constructor() { worker = this; }
            postMessage(data) { self.onmessage({ isTrusted: true, data }); }
        },
    });
    page.ready();
    return webui.worker;
}

test('a call runs the function of its name, and gives what it returns', async () => {
    const worker = start({ add_up: (a, b) => a + b, later: async text => `${text} later` });
    expect(await worker.addUp(2, 3)).toBe(5);
    expect(await worker.later('done')).toBe('done later');
});

test('a call whose function fails is refused with its reason', async () => {
    const worker = start({ broken: () => { throw 'It broke'; } });
    await expect(worker.broken()).rejects.toBe('It broke');
});

test('a call to a function the worker does not have is refused at once, rather than waiting for an answer', async () => {
    const worker = start({});
    const answer = await Promise.race([worker.missing().catch(reason => reason), sleep(5000, 'no answer')]);
    expect(answer).toBe('The worker has no function named missing');
});
