import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { removeOldResults } from '../support/results.mjs';

// tests/support/results.mjs: Playwright runs going at once keep their results apart. The same in MyFiCDN and every site.
test('a run that starts removes the results of runs that are over, and leaves the ones still going', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'results-'));
    const over = spawn(process.execPath, ['-e', '']);
    await new Promise(done => over.once('exit', done));
    try {
        for (const name of [`run-${process.pid}`, `run-${over.pid}`, 'screenshots']) {
            mkdirSync(join(dir, name));
            writeFileSync(join(dir, name, 'trace.zip'), 'trace');
        }
        writeFileSync(join(dir, '.last-run.json'), '{}');
        removeOldResults(dir);
        expect(readdirSync(dir)).toEqual([`run-${process.pid}`]);
        expect(existsSync(join(dir, `run-${process.pid}`, 'trace.zip'))).toBe(true);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('a run with no results folder yet gets one', () => {
    const dir = mkdtempSync(join(tmpdir(), 'results-'));
    try {
        removeOldResults(join(dir, 'test-results'));
        expect(existsSync(join(dir, 'test-results'))).toBe(true);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
