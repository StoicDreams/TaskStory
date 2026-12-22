import { test, expect, openPage } from '../support/site.mjs';

// What a visitor can see and reach on large and small screens, on pages that need no sign-in.
const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1600, height: 1000 };

const demoNames = page => page.locator('app-board app-sortable-list').first().locator('.name').allInnerTexts();
const START = ['Checkout Timeouts', 'Carts Are Lost Between Visits', 'Order Status Is Hard To Find', 'Slow Search Results', 'Notifications Are Ignored'];
const REORDERED = ['Checkout Timeouts', 'Order Status Is Hard To Find', 'Carts Are Lost Between Visits', 'Slow Search Results', 'Notifications Are Ignored'];

test.describe('app-sortable-list on a board', () => {
    test('an entry that was clicked moves with Alt+Arrow keys', async ({ page }) => {
        await page.setViewportSize(DESKTOP);
        await openPage(page, '/demo');
        await expect.poll(() => demoNames(page)).toEqual(START);
        await page.locator('app-board').getByRole('button', { name: /Order Status/ }).click();
        await expect(page.locator('app-item').getByLabel('Problem name')).toHaveValue('Order Status Is Hard To Find');
        await page.keyboard.press('Alt+ArrowUp');
        await expect.poll(() => demoNames(page)).toEqual(REORDERED);
    });

    test('an entry is dragged with the mouse without opening it, and Escape puts it back', async ({ page }) => {
        await page.setViewportSize(DESKTOP);
        await openPage(page, '/demo');
        await expect(page.locator('app-item').getByLabel('Problem name')).toHaveValue('Checkout Timeouts');
        const entry = name => page.locator('app-board').getByRole('button', { name });
        const dragUp = async () => {
            const from = await entry(/Order Status/).boundingBox();
            const to = await entry(/Carts Are Lost/).boundingBox();
            await page.mouse.move(from.x + 40, from.y + from.height / 2);
            await page.mouse.down();
            await page.mouse.move(to.x + 40, to.y + 4, { steps: 10 });
            await expect.poll(() => demoNames(page)).toEqual(REORDERED);
        };
        await dragUp();
        await page.keyboard.press('Escape');
        await expect.poll(() => demoNames(page)).toEqual(START);
        await page.mouse.up();
        await dragUp();
        await page.mouse.up();
        await expect(page.locator('app-sortable-list .dragging')).toHaveCount(0);
        await expect.poll(() => demoNames(page)).toEqual(REORDERED);
        await expect(page.locator('app-item').getByLabel('Problem name')).toHaveValue('Checkout Timeouts');
    });
});

for (const [name, size] of [['phone', PHONE], ['desktop', DESKTOP]]) {
    test(`app-dashboard opens and closes how work moves on a ${name}, from the keyboard too, and keeps it as it was left`, async ({ page }) => {
        await page.setViewportSize(size);
        await openPage(page, '/demo');
        // The title at the end of the tabs opens it, and the one on the panel closes it. Both show while one slides away, so
        // each is found by whether it says the panel is open.
        const how = expanded => page.locator('app-dashboard').getByRole('button', { name: 'How work moves through Task Story', expanded });
        const step = page.locator('app-dashboard').getByText('Define the problem.');
        await expect(how(false)).toBeVisible();
        await expect(step).toBeHidden();
        await how(false).click();
        await expect(step).toBeVisible();
        await expect(how(true)).toBeFocused();
        await expect(how(true)).toBeInViewport();
        await expect(how(false)).toBeHidden();
        await page.keyboard.press('Enter');
        await expect(step).toBeHidden();
        await expect(how(false)).toBeFocused();
        await expect(how(false)).toBeInViewport();
        await expect(how(true)).toBeHidden();
        await page.keyboard.press('Enter');
        await expect(step).toBeVisible();
        await page.getByRole('radio', { name: 'Projects' }).click();
        await expect(step).toBeVisible();
    });
}

test.describe('app-board', () => {
    test('opens its first item beside the list when there is room', async ({ page }) => {
        await page.setViewportSize(DESKTOP);
        await openPage(page, '/demo');
        await expect(page.locator('app-item').getByLabel('Problem name')).toHaveValue('Checkout Timeouts');
        await expect(page.locator('app-board').getByRole('button', { name: 'Quick Tags' })).toBeVisible();
        await expect(page.locator('app-board').getByRole('button', { name: 'Filters' })).toBeHidden();
    });

    test('on a phone it starts with the list, and its filters fold behind a button', async ({ page }) => {
        await page.setViewportSize(PHONE);
        await openPage(page, '/demo');
        const board = page.locator('app-board');
        await expect(board.getByRole('button', { name: /Checkout Timeouts/ })).toBeVisible();
        await expect(page.locator('app-item')).toContainText('Choose an item to see it here.');
        const quickTags = board.getByRole('button', { name: 'Quick Tags' });
        await expect(quickTags).toBeHidden();
        await board.getByRole('button', { name: 'Filters' }).click();
        await expect(quickTags).toBeVisible();
        await board.getByRole('button', { name: 'Filters' }).click();
        await expect(quickTags).toBeHidden();
    });

    test('every tab of an item can be seen at once where they are wider than the screen', async ({ page }) => {
        await page.setViewportSize(PHONE);
        await openPage(page, '/demo');
        await page.locator('app-board').getByRole('button', { name: /Checkout Timeouts/ }).click();
        const tabs = page.locator('app-item webui-tabs > webui-button[slot="tabs"]');
        const how = tabs.last();
        await expect(how).toHaveText('How');
        await how.click();
        await expect(how).toHaveAttribute('aria-current', 'true');
        // Nearly all of it, since the edge of a scrolled pane can fall inside a pixel.
        for (const tab of await tabs.all()) await expect(tab).toBeInViewport({ ratio: 0.9 });
    });
});

test('app-faq shows the pricing questions with their answers', async ({ page }) => {
    await openPage(page, '/pricing');
    const faq = page.locator('app-faq');
    await expect(faq.getByRole('heading', { name: 'What counts as a seat?' })).toBeVisible();
    await expect(faq.getByText('A seat is one person on your team besides you.')).toBeVisible();
});

test('app-panel names what it holds with a heading', async ({ page }) => {
    await openPage(page, '/account');
    await expect(page.locator('app-panel').getByRole('heading', { level: 2 })).toHaveText('Sign in with your Stoic Dreams account to use Task Story.');
});

for (const [name, size] of [['phone', PHONE], ['desktop', DESKTOP]]) {
    test(`app-form-row keeps its field and button in reach on a ${name}`, async ({ page }) => {
        await page.setViewportSize(size);
        await openPage(page, '/help/markdown');
        await page.evaluate(() => {
            const row = document.createElement('app-form-row');
            row.innerHTML = '<webui-input-text compact label="Name"></webui-input-text><webui-button>Save it</webui-button>';
            row.querySelector('webui-button').addEventListener('click', () => { row.dataset.saved = row.querySelector('webui-input-text').value; });
            document.querySelector('webui-app').prepend(row);
        });
        const row = page.locator('app-form-row');
        await row.locator('input').fill('Sam');
        await row.getByRole('button', { name: 'Save it' }).click();
        await expect(row).toHaveAttribute('data-saved', 'Sam');
    });

    test(`the page title can be read whole on a ${name}, with nothing over it`, async ({ page }) => {
        await page.setViewportSize(size);
        await openPage(page, '/pricing');
        await expect.poll(() => page.locator('header[slot="header"] h1').evaluate(el => {
            const text = document.createRange();
            text.selectNodeContents(el);
            const { left, right, top, bottom } = text.getBoundingClientRect();
            const middle = (top + bottom) / 2;
            // Whatever is found along the title's text is the title itself.
            return right > left && [left + 2, (left + right) / 2, right - 2].every(x => el.contains(document.elementFromPoint(x, middle)));
        })).toBe(true);
    });
}
