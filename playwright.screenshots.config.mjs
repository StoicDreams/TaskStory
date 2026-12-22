import { defineConfig } from '@playwright/test';
import base from './playwright.config.mjs';

// Captures screenshots instead of testing. Run it with PowerShell/screenshots.ps1, or npm run screenshots.
// Same browser and request handling as the tests, with the live CDN and no retries. Each script decides whether its
// pictures can be taken at the same time: pages.shots.mjs runs in parallel, and a script with one test runs in order.
// This file is the same in every site.
// The tests run one at a time, but pictures are not tests: they keep the machine's PW_WORKERS, as before.
const workersSetting = process.env.PW_WORKERS?.trim();
const workers = /^\d+$/.test(workersSetting || '') ? Number(workersSetting) : workersSetting || undefined;

export default defineConfig({
    ...base,
    workers,
    testDir: './screenshots',
    testMatch: '**/*.shots.mjs',
    fullyParallel: false,
    retries: 0,
    // Longer than the tests' limits: each page opens, waits for every download and fade, and is drawn, ten at a time.
    // Beside several large builds, that took over 3 minutes with nothing wrong (2026-12-15). A page that can never
    // finish still fails, just later.
    timeout: 900000,
    expect: { timeout: 300000 },
    // A click or read waits no longer than a check does. It otherwise waits for its page's whole limit, so a script looking
    // for something the page no longer has took 15 minutes to fail, and looked like it had hung (2026-12-21).
    use: { ...base.use, actionTimeout: 300000 },
    // One failure stops a publish, so the pictures still being taken stop too, rather than keep it waiting.
    maxFailures: 1,
    reporter: [['list']],
    projects: base.projects.filter(project => project.name === 'live-cdn'),
});
