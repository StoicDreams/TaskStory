import { expect } from '../tests/support/site.mjs';

export async function signIn(page) {
    await page.route('https://api.myfi.ws/**', route => route.fulfill({
        headers: { 'access-control-allow-origin': new URL(page.url() === 'about:blank' ? 'http://localhost' : page.url()).origin, 'access-control-allow-credentials': 'true' },
        contentType: 'text/plain',
        body: '1',
    }));
}

/**
 * Opens the dashboard signed in. On localhost the app runs on its simulated API, with the demo's sample data
 * (webapp/wc/demo-data.js): one team, Acme Web, with Alex signed in. Each page opened starts with that data again, and
 * nothing here reaches a real account.
 */
export async function openSampleTeam(page) {
    await signIn(page);
    await page.goto('/dashboard');
    // The first page of each test loads every component cold, and with several workers at once that can take
    // well over the default 5 seconds.
    await expect.poll(() => page.evaluate(() => window.taskStory?.workspace?.team?.name ?? null), { timeout: 30000 }).toBe('Acme Web');
}

/** Opens an item from a board's list, and waits until it shows. */
export async function openItem(board, name) {
    const entry = board.locator('app-sortable-list').first().getByRole('button', { name });
    await entry.click();
    await expect(entry).toHaveAttribute('aria-current', 'true');
    await expect(board.locator('app-item').getByRole('button', { name: 'Copy Markdown' })).toBeVisible();
}

/**
 * Waits for everything that changes a picture: fonts, icons, images, and fades. Nothing here waits for an amount of time.
 * The same steps as pictureReady in pages.shots.mjs, which does not export it. site.shots.mjs and pages.setup.mjs use this one.
 */
export async function pictureReady(page) {
    await page.evaluate(async () => {
        const all = (root, found = []) => {
            for (const el of root.querySelectorAll('*')) {
                found.push(el);
                if (el.shadowRoot) all(el.shadowRoot, found);
            }
            return found;
        };
        const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
        const elements = all(document);
        await document.fonts.ready;
        // Icons draw themselves once their definition has downloaded. This asks for the same cached download each
        // icon is waiting on, so when it answers, and a frame has passed, every icon has been given its drawing.
        const icons = new Set(elements.filter(el => el.localName === 'webui-icon' && el._iconRequest).map(el => el._iconRequest));
        await Promise.all([...icons].map(name => webui.fetchWithCache(`${webui.cdnRoot}icons/${name}.webui`).catch(() => { })));
        // An image that is out of view and loads lazily has not started, and will not until it is scrolled to.
        const images = elements.filter(el => el.localName === 'img' && el.currentSrc && !(el.loading === 'lazy' && !el.complete));
        await Promise.all(images.map(img => img.complete ? null : new Promise(resolve => {
            img.addEventListener('load', resolve, { once: true });
            img.addEventListener('error', resolve, { once: true });
        })));
        // A broken image rejects decode, and still shows the same every time.
        await Promise.all(images.map(img => img.decode().catch(() => { })));
        // Transitions start when the browser next works out styles, so let two frames pass before looking for them.
        await frame();
        await frame();
        // Fades, icon morphs, and other transitions that end. A looping animation never finishes, so it is left running.
        // document.getAnimations leaves out shadow roots, where the components keep theirs, so each root is asked.
        const roots = () => [document, ...all(document).map(el => el.shadowRoot).filter(Boolean)];
        const ending = () => roots().flatMap(root => root.getAnimations()).filter(animation => animation.playState === 'running'
            && Number.isFinite(animation.effect?.getComputedTiming().endTime));
        for (let running = ending(); running.length; running = ending()) {
            await Promise.all(running.map(animation => animation.finished.catch(() => { })));
        }
        await document.fonts.ready;
        // Two frames, so the browser has painted the finished page before the picture is taken.
        await frame();
        await frame();
    });
}

/**
 * A picture of a page or an element once it has stopped changing: it is taken again until two in a row are the same.
 * The browser redraws text more sharply a few frames after a fade ends, and nothing says when it has, so this is how
 * the picture comes out the same on every run without waiting for an amount of time.
 */
export async function stillPicture(target, options = {}) {
    let last = await target.screenshot(options);
    for (let tries = 0; tries < 30; tries++) {
        const next = await target.screenshot(options);
        if (next.equals(last)) return next;
        last = next;
    }
    throw new Error('The picture never stopped changing, so something on the page is still moving.');
}

/** Folds away how work moves, so a picture of the dashboard shows the work, and opens the problem with the most to see. */
export async function showWork(page) {
    const dashboard = page.locator('app-dashboard');
    // One title opens it and another closes it. Both show while one slides away, so each is found by what it says.
    const how = expanded => dashboard.getByRole('button', { name: 'How work moves through Task Story', expanded });
    await expect(how(false).or(how(true))).toBeVisible();
    if (await how(true).isVisible()) await how(true).click();
    await expect(how(true)).toBeHidden();
    await openItem(dashboard.locator('app-board').first(), /Checkout Timeouts/);
}

/**
 * Opens the sample team and returns a picture of the dashboard with a problem open beside the list.
 * The home page shows this picture, so both site.shots.mjs (which saves it) and the home page's screenshot take it here.
 */
export async function dashboardPicture(page) {
    await openSampleTeam(page);
    await showWork(page);
    // Keep hover tooltips out of the picture.
    await page.mouse.move(0, 0);
    await pictureReady(page);
    return stillPicture(page);
}
