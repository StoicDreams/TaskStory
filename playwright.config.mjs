import { defineConfig } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { RUN_RESULTS } from './tests/support/results.mjs';

// Playwright does not provide browser builds for every Linux distribution, so prefer a
// system Chromium there. On other systems run: npx playwright install chromium
// Not on GitHub's runners: their /usr/bin/chromium is an open-source Chromium snapshot that can't decode H.264, so
// runs there use Playwright's own build, which the deploy workflow installs.
const systemChromium = process.platform === 'linux' && !process.env.GITHUB_ACTIONS && existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined;
const executablePath = process.env.PW_CHROMIUM_PATH || systemChromium;

// PW_NICE, a machine setting, lowers the priority of the test run and the browsers it starts: 1 to 19, or idle for
// only spare CPU. Chromium sets its own threads' priorities, so on Linux idle uses the idle scheduling class, which it
// keeps.
const nice = process.env.PW_NICE?.trim();
if (nice === 'idle' && process.platform === 'linux') {
    try { execFileSync('chrt', ['--all-tasks', '--idle', '-p', '0', `${process.pid}`], { stdio: 'ignore' }); } catch { try { os.setPriority(19); } catch { } }
} else if (nice) {
    try { os.setPriority(nice === 'idle' ? 19 : Math.min(19, Math.max(0, Number(nice) || 0))); } catch { }
}

// PW_WORKERS, a machine setting: how many tests run at once, such as 4 or 25%.
const workersSetting = process.env.PW_WORKERS?.trim();
const workers = /^\d+$/.test(workersSetting || '') ? Number(workersSetting) : workersSetting || undefined;

// The browser tier: what needs a real browser (tests/browser), and the Node check shared by every repo
// (tests/service-worker.spec.mjs). Everything else is in tests/unit, run by Vitest, and the PowerShell scripts' tests are
// in tests/powershell, run by Pester (PowerShell/TestScripts.ps1).
export default defineConfig({
    testDir: './tests',
    testMatch: ['browser/**/*.spec.mjs', '*.spec.mjs'],
    // Tests run side by side, as many at once as PW_WORKERS says (a count, or a share such as 50%); --workers on the
    // command line still wins.
    fullyParallel: true,
    workers,
    // A results folder for this run alone, so runs going at once keep theirs (tests/support/results.mjs).
    outputDir: RUN_RESULTS,
    // Removes the results of runs that are over, then downloads the framework from the live CDN once
    // (tests/support/live-cdn.setup.mjs).
    globalSetup: ['./tests/support/results.mjs', './tests/support/live-cdn.setup.mjs'],
    forbidOnly: !!process.env.CI,
    // A failure is a failure, here and on CI: a test that only sometimes passes is a bug to fix, not to retry.
    retries: 0,
    // A check stops waiting as soon as it passes, so these limits cost nothing when tests pass. They are long enough
    // that a machine busy with other work only slows a run down, and never fails it; a check that can never pass still
    // fails, just later.
    timeout: 180000,
    expect: { timeout: 60000 },
    reporter: [['list'], ['html', { open: 'never' }]],
    use: {
        // Nothing listens here. Tests answer every request from webapp/ (see tests/support/site.mjs).
        baseURL: 'http://localhost:8110',
        serviceWorkers: 'block',
        screenshot: 'only-on-failure',
        trace: 'retain-on-failure',
        launchOptions: executablePath ? { executablePath } : {},
    },
    projects: [
        // The framework from the live CDN, which is what the deployed site uses.
        { name: 'live-cdn', use: { cdnDir: null } },
        // The framework from a MyFiCDN checkout next to this repo, to try unreleased framework changes.
        { name: 'local-cdn', use: { cdnDir: fileURLToPath(new URL('../MyFiCDN/cdn', import.meta.url)) } },
    ],
});
