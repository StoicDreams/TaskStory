import { test, expect, openPage, pageFiles, readText, ROOT_FILES } from './support/site.mjs';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

test.describe('app-hero', () => {

    test('without an image, only the content shows', async ({ page }) => {
        await openPage(page, '/help/workflow');
        await page.evaluate(() => {
            const hero = webui.create('app-hero');
            hero.appendChild(webui.create('h1', { text: 'Plain' }));
            document.querySelector('webui-app').appendChild(hero);
        });
        const hero = page.locator('app-hero');
        await expect(hero).toContainText('Plain');
        await expect(hero.locator('img')).toBeHidden();
    });

    test('on a phone the hero shows its image, and the page does not scroll sideways', async ({ page }) => {
        await page.setViewportSize({ width: 375, height: 812 });
        await openPage(page, '/');
        const hero = page.locator('app-hero');
        await expect(hero.locator('img')).toBeVisible();
        await expect(hero.getByRole('heading', { level: 1 })).toBeVisible();
        // Trying to scroll sideways leaves the page where it is. Polled, since the framework's styles are still loading.
        await expect.poll(() => page.evaluate(() => { window.scrollTo(400, window.scrollY); return window.scrollX; })).toBe(0);
    });
});

test.describe('marketing pages', () => {
    test('every image a page uses from /img exists', () => {
        const missing = [];
        for (const file of pageFiles()) {
            for (const [, path] of readText(file).matchAll(/(?:src|image)="(\/img\/[^"]+)"/g)) {
                if (!existsSync(join(ROOT_FILES, path))) missing.push(`${file}: ${path}`);
            }
        }
        expect(missing).toEqual([]);
        expect(existsSync(join(ROOT_FILES, 'img', 'share.png'))).toBe(true);
    });

    test('/continuous-agile-software-engineering is its own guide and links back to the app', async ({ page }) => {
        await openPage(page, '/continuous-agile-software-engineering');
        await expect(page.locator('webui-app')).toContainText('Start with the problem');
        await expect(page.locator('app-hero')).toHaveCount(0);
        await expect(page.getByRole('link', { name: 'Try It Free' })).toBeVisible();
    });

    test('the old /agile-project-management address redirects to the CASE guide', () => {
        const config = readText(join(ROOT_FILES, 'web.config'));
        const redirect = config.indexOf('<match url="^agile-project-management/?$"');
        expect(redirect, 'web.config needs a redirect rule for the old address').toBeGreaterThan(-1);
        expect(config.slice(redirect, config.indexOf('</rule>', redirect))).toContain('url="/continuous-agile-software-engineering" redirectType="Permanent"');
        // IIS stops at the first matching rule, so the redirect has to come before the rewrite to the app.
        expect(redirect).toBeLessThan(config.indexOf('<rule name="Rewrite To SPA"'));
    });

    test('the old features pages redirect to problems', () => {
        const config = readText(join(ROOT_FILES, 'web.config'));
        const redirect = config.indexOf('<match url="^(help/)?features/?$"');
        expect(redirect, 'web.config needs a redirect rule for the old addresses').toBeGreaterThan(-1);
        expect(config.slice(redirect, config.indexOf('</rule>', redirect))).toContain('url="/{R:1}problems" redirectType="Permanent"');
        expect(redirect).toBeLessThan(config.indexOf('<rule name="Rewrite To SPA"'));
    });

    test('the home page offers the demo', async ({ page }) => {
        await openPage(page, '/');
        await page.locator('app-hero').getByRole('link', { name: 'Try the Demo' }).click();
        await expect(page.locator('app-workspace')).toContainText('Demo: you are Alex');
    });

    test('the home page says Task Story is made by the author of CASE, with the book and where to get it', async ({ page }) => {
        await openPage(page, '/');
        const heading = page.getByRole('heading', { name: 'Made by the author of CASE' });
        await expect(heading).toBeVisible();
        const section = page.locator('webui-sideimage.app-book');
        await expect(section).toContainText('Erik Gassler, the author of CASE: Continuous Agile Software Engineering');
        await expect(section.locator('img')).toHaveAttribute('src', 'https://cdn.myfi.ws/img/case/CASE_Digital_Cover.webp');
        await expect(section.getByRole('link', { name: 'Get the Book' })).toHaveAttribute('href', 'https://www.amazon.com/dp/B0C47LV1Y8');
    });

    test('/feature-requests shows the Task Story board from My Fidelity, and every address under it opens the page', async ({ page }) => {
        const config = JSON.parse(readText(join(ROOT_FILES, 'appConfig.json')));
        expect(config.dynNavRoutes).toContain('/feature-requests');
        await openPage(page, '/feature-requests');
        const board = page.locator('webui-feature-requests');
        await expect(board).toHaveAttribute('key', '84508e67-79a3-4867-9907-71b52ba037dc');
        await expect(board).toHaveAttribute('base', '/feature-requests');
    });

    test('Read about CASE opens the CASE page on softwarestandards.dev', async ({ page }) => {
        await page.route('https://www.softwarestandards.dev/**', route => route.fulfill({ contentType: 'text/html', body: '<p>CASE</p>' }));
        await openPage(page, '/');
        await page.getByRole('link', { name: 'Read about CASE' }).click();
        await expect(page).toHaveURL('https://www.softwarestandards.dev/continuous-agile-software-engineering', { timeout: 5000 });
    });
});
