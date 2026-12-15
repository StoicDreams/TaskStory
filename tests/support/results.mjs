import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Each Playwright run keeps its results (traces, pictures of failures) in a folder of its own, test-results/run-{its
// process id}. Playwright empties a run's folder when the run starts, so when every run used test-results, one that Task
// Proxy started while Publish was taking screenshots deleted the files the screenshots were still writing (2026-12-15).
// This file is the same in MyFiCDN and every site. playwright.config.mjs gives RUN_RESULTS as outputDir, and runs the
// default export as globalSetup, which removes the results of runs that are over.

const RESULTS = fileURLToPath(new URL('../../test-results', import.meta.url));
// Test workers read the config too. They get the run's environment, so they use the folder the run chose.
process.env.PW_RUN ??= `run-${process.pid}`;
export const RUN_RESULTS = join(RESULTS, process.env.PW_RUN);

function running(name) {
    const id = /^run-(\d+)$/.exec(name)?.[1];
    if (!id) return false;
    // Signal 0 only asks whether the process is there. EPERM means it is, and belongs to someone else.
    try { process.kill(Number(id), 0); return true; } catch (error) { return error.code === 'EPERM'; }
}

/** Removes what earlier runs left in a results folder, leaving the runs still going alone. */
export function removeOldResults(dir) {
    mkdirSync(dir, { recursive: true });
    for (const name of readdirSync(dir)) {
        if (!running(name)) rmSync(join(dir, name), { recursive: true, force: true });
    }
}

export default function globalSetup() {
    removeOldResults(RESULTS);
}
