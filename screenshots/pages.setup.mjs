import { expect, routeToFile, readText } from '../tests/support/site.mjs';
import { dashboardPicture, openItem, showWork, signIn } from './sample-data.mjs';

// Task Story's setup for screenshots/pages.shots.mjs. App pages show the sample team with Alex signed in,
// and each list page opens one of its items, so the pictures show the app in use rather than empty forms.

const isDemo = route => / demo>/.test(readText(routeToFile(route)));
const isAppPage = route => readText(routeToFile(route)).includes('<app-workspace') && !isDemo(route);

const shownItem = {
    '/problems': 'Checkout Timeouts',
    '/solutions': 'Cache Cart Totals',
    '/tasks': 'Load test checkout',
    '/projects': 'Customer Portal',
    '/stories': 'Login Emails Arrive Late',
};

const DASHBOARD = '/img/screenshots/dashboard.png';

/**
 * The home page shows the dashboard picture that site.shots.mjs saves in the same run, so its screenshot used to
 * depend on which was taken first. The page's screenshot takes that picture itself and shows it in place of the
 * file, so the result is the same in any order. It is taken at double resolution, as site.shots.mjs takes it.
 */
async function useFreshDashboardPicture(page) {
    const { width, height } = page.viewportSize();
    const session = await page.context().newCDPSession(page);
    await session.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: false });
    const picture = await dashboardPicture(page);
    // Leave the page as a visitor's: normal resolution, signed out, and none of its saved choices.
    await session.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await session.send('Storage.clearDataForOrigin', { origin: new URL(page.url()).origin, storageTypes: 'all' });
    await session.detach();
    await page.unroute('https://api.myfi.ws/**');
    await page.route(`**${DASHBOARD}`, route => route.fulfill({ contentType: 'image/png', body: picture }));
}

export async function setup(page, route) {
    if (isAppPage(route)) await signIn(page);
    else if (readText(routeToFile(route)).includes(DASHBOARD)) await useFreshDashboardPicture(page);
}

export async function prepare(page, route) {
    // The demo brings its own sample data, and is shown to guests.
    if (isDemo(route)) {
        await expect(page.locator('app-workspace')).toContainText('Demo: you are Alex', { timeout: 30000 });
        await showWork(page);
        return;
    }
    if (!isAppPage(route)) return;
    await expect.poll(() => page.evaluate(() => window.taskStory?.workspace?.profile?.name ?? null)).toBe('Alex');
    if (route === '/dashboard') await showWork(page);
    const name = shownItem[route];
    if (name) {
        await openItem(page.locator('app-board'), new RegExp(name));
        await page.evaluate(() => window.scrollTo(0, 0));
    }
}
