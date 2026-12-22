import { test, expect, ROOT_FILES } from '../tests/support/site.mjs';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { dashboardPicture, openItem, pictureReady, stillPicture } from './sample-data.mjs';

// Captures the screenshots used on the public pages. Run it with PowerShell/screenshots.ps1 (Publish.ps1 does).
// The app runs against the simulated API with sample data for one team, at a fixed date, so the images only change
// when the UI does. The images go to webapp/root_files/img, which the site serves at /img.
const OUT = join(ROOT_FILES, 'img', 'screenshots');
const SHARE = join(ROOT_FILES, 'img', 'share.png');

// The Help bubble floats over the board's corner, and a picture of only the board would cut it in half.
const NO_HELP = { style: 'webui-page-help { display: none !important; }' };

async function open(page, route) {
    await page.goto(route);
    await expect.poll(() => page.evaluate(() => window.taskStory?.workspace?.profile?.name ?? null)).toBe('Alex');
}

async function settle(page) {
    // Keep hover tooltips out of the pictures.
    await page.mouse.move(0, 0);
    await pictureReady(page);
}

// Double resolution, so the text in the pictures stays sharp when a page shows them smaller than the app.
test.use({ deviceScaleFactor: 2 });

test('screenshots for the public pages', async ({ page }) => {
    test.setTimeout(180000);
    mkdirSync(OUT, { recursive: true });
    await page.clock.setFixedTime(new Date('2026-11-02T15:00:00Z'));
    await page.setViewportSize({ width: 1280, height: 800 });
    // The home page's own screenshot takes this picture again for itself (pages.setup.mjs),
    // so it never depends on whether this file has been written yet.
    await test.step('dashboard', async () => {
        writeFileSync(join(OUT, 'dashboard.png'), await dashboardPicture(page));
    });

    const board = page.locator('app-board');

    await test.step('problem', async () => {
        await open(page, '/problems');
        await openItem(board, /Checkout Timeouts/);
        // The home page shows this beside what a problem describes, so start at what is written.
        await expect(board.locator('app-item')).toContainText('mostly business accounts');
        await board.locator('app-item webui-tabs').evaluate(el => {
            // Only the pane scrolls, so the page's header stays off the picture.
            const pane = el.closest('app-item').assignedSlot.parentElement;
            pane.scrollTop += el.getBoundingClientRect().top - pane.getBoundingClientRect().top;
        });
        await settle(page);
        writeFileSync(join(OUT, 'problem.png'), await stillPicture(board, NO_HELP));
    });

    await test.step('solutions', async () => {
        await open(page, '/solutions');
        await openItem(board, /Cache Cart Totals/);
        await settle(page);
        writeFileSync(join(OUT, 'solutions.png'), await stillPicture(board, NO_HELP));
    });

    await test.step('publish', async () => {
        await open(page, '/problems');
        await openItem(board, /Order Status Is Hard To Find/);
        // The dialog sizes its content when it opens, so have the fonts in before it does.
        await pictureReady(page);
        await board.getByRole('button', { name: 'Publish Story' }).click();
        await expect(page.locator('app-story-publisher')).toContainText('Show Status On The Home Screen');
        await settle(page);
        writeFileSync(join(OUT, 'publish.png'), await stillPicture(page));
        await page.keyboard.press('Escape');
    });

    await test.step('story', async () => {
        await open(page, '/stories');
        await openItem(board, /Login Emails Arrive Late/);
        await expect(board).toContainText('Send From Background Job');
        await settle(page);
        writeFileSync(join(OUT, 'story.png'), await stillPicture(board, NO_HELP));
    });

    await test.step('share image', async () => {
        // A standalone 1200x630 card for link previews: the pitch beside the dashboard screenshot, in the brand colors.
        const dashboard = readFileSync(join(OUT, 'dashboard.png')).toString('base64');
        await page.setViewportSize({ width: 1200, height: 630 });
        await page.setContent(`<!doctype html><html><head><style>
            html, body { margin:0; width:1200px; height:630px; overflow:hidden; background:#333333; color:#ffffff; font-family:system-ui, 'Segoe UI', sans-serif; }
            main { box-sizing:border-box; width:100%; height:100%; display:grid; grid-template-columns:470px 1fr; gap:40px; align-items:center; padding:56px; border-top:12px solid #c1570b; }
            .brand { font-size:30px; font-weight:800; color:#cd4c06; letter-spacing:0.02em; margin:0 0 24px 0; }
            h1 { font-size:54px; line-height:1.08; margin:0 0 24px 0; }
            p { font-size:24px; line-height:1.4; margin:0; color:#e6e6e6; }
            img { width:100%; border-radius:8px; box-shadow:0 12px 40px rgba(0, 0, 0, 0.6); border:1px solid #555555; }
        </style></head><body><main><div><div class="brand">Task Story</div><h1>Track the problem, not just the ticket.</h1>
            <p>Project management for software teams that ship in short, continuous iterations.</p></div>
            <img alt="" src="data:image/png;base64,${dashboard}"></main></body></html>`);
        await page.evaluate(() => document.fonts.ready);
        // Link previews need exactly 1200x630, so this one is taken at page size.
        await page.screenshot({ path: SHARE, scale: 'css' });
    });
});
