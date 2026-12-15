import { test, expect, openPage } from './support/site.mjs';

// The roles endpoint answers 1 (a signed-in user). Everything else the app does goes through the simulated API in IndexedDB.
async function signIn(page) {
    await page.route('https://api.myfi.ws/**', route => route.fulfill({
        headers: { 'access-control-allow-origin': new URL(page.url() === 'about:blank' ? 'http://localhost' : page.url()).origin, 'access-control-allow-credentials': 'true' },
        contentType: 'text/plain',
        body: '1',
    }));
}

async function openSignedIn(page, route, profileName = 'Erik') {
    await signIn(page);
    await openPage(page, route);
    const workspace = page.locator('app-workspace');
    await expect(workspace).toContainText('Create your profile');
    await workspace.getByLabel('Display name').fill(profileName);
    await workspace.getByRole('button', { name: 'Create Profile' }).click();
    await expect(workspace).toContainText(`Signed in as ${profileName}`);
}

async function api(page, method, path, body) {
    return page.evaluate(([m, p, b]) => window.taskStory.api.request(m, p, b), [method, path, body]);
}

test.describe('app-workspace', () => {
    test('asks guests to sign in', async ({ page }) => {
        await openPage(page, '/dashboard');
        const workspace = page.locator('app-workspace');
        await expect(workspace).toContainText('Sign in with your Stoic Dreams account');
        await expect(workspace.getByRole('button', { name: 'Sign In' })).toBeVisible();
        await expect(workspace.getByRole('link', { name: 'Try the Demo' })).toHaveAttribute('href', '/demo');
        await expect(page.locator('app-dashboard')).toHaveCount(0);
    });

    test('asks a signed-in visitor for a profile, then shows the page', async ({ page }) => {
        await openSignedIn(page, '/dashboard');
        await expect(page.locator('app-dashboard')).toHaveCount(1);
        await expect(page.locator('app-workspace')).toContainText('Personal space (no team)');
    });

    test('the dashboard guide and the Markdown guide are tabs in the Help bubble', async ({ page }) => {
        await openSignedIn(page, '/dashboard');
        const help = page.locator('app-workspace webui-page-help');
        await expect(help).toHaveCount(1);
        await expect(page.locator('app-dashboard').getByRole('button', { name: 'Markdown', exact: true })).toHaveCount(0);
        await help.getByRole('button', { name: 'Help' }).click();
        const tabs = help.locator('webui-tabs > [slot="tabs"]');
        await expect(tabs).toHaveText(['Dashboard', 'Markdown']);
        await expect(help.locator('webui-tabs')).toContainText('How work moves');
        await tabs.filter({ hasText: 'Markdown' }).click();
        await expect(help.locator('webui-markdown-guide tr[data-key="bold"]')).toBeVisible();
        // The guides don't change the page title.
        await expect(page).toHaveTitle(/Dashboard/);
    });

    test('a list page has its own guide and the Markdown guide, and stories have only their guide', async ({ page }) => {
        await openSignedIn(page, '/problems');
        const help = page.locator('app-workspace webui-page-help');
        await expect(help.locator('webui-tabs > [slot="tabs"]')).toHaveText(['Problems', 'Markdown']);
        await expect(page.locator('app-workspace')).not.toContainText('Every text field supports Markdown');
        await openPage(page, '/stories');
        await expect(page.locator('app-board')).toHaveAttribute('type', 'story');
        const stories = page.locator('app-workspace webui-page-help');
        await expect(stories.locator('webui-tabs')).toHaveCount(0);
        await stories.getByRole('button', { name: 'Help' }).click();
        await expect(stories).toContainText('the record of solved problems');
    });
});

// Picks an option of a webui-select by its name.
async function pick(select, option) {
    await select.getByRole('button').click();
    await select.getByRole('option').filter({ hasText: option }).click();
}

// A problem with two proposals, and the board showing it.
async function addWork(page) {
    const problem = await api(page, 'POST', 'items/problem', { name: 'Slow Search', tags: ['bug'], summary: 'Search takes ten seconds.' });
    const first = await api(page, 'POST', 'items/solution', { name: 'Add Index', problemId: problem.id, summary: 'Index the orders.' });
    const second = await api(page, 'POST', 'items/solution', { name: 'Cache Results', problemId: problem.id });
    await page.evaluate(() => window.taskStory.emit('items', {}));
    return { problem, first, second };
}

const query = (page, type) => api(page, 'POST', 'items/query', { type, tags: [] });

test.describe('app-board', () => {
    test('work starts with a problem: the dashboard never offers a new solution or task', async ({ page }) => {
        await openSignedIn(page, '/dashboard');
        const board = page.locator('app-dashboard app-board');
        const show = board.locator('webui-switch').first();
        await expect(board.getByRole('button', { name: 'New Problem' })).toBeVisible();
        await expect(board.locator('app-sortable-list')).toContainText('Everything starts with one');
        await show.getByRole('radio', { name: 'Solutions' }).click();
        await expect(board.locator('app-sortable-list')).toContainText('Open a problem, then propose a solution there.');
        await show.getByRole('radio', { name: 'Tasks' }).click();
        await expect(board.locator('app-sortable-list')).toContainText('Open a solution, then add a task there.');
        await expect(board.getByRole('button', { name: /New (Solution|Task)/ })).toHaveCount(0);
        await openPage(page, '/solutions');
        await expect(page.locator('app-board app-sortable-list')).toContainText('Open a problem, then propose a solution there.');
        await expect(page.locator('app-board').getByRole('button', { name: /^New / })).toHaveCount(0);
    });

    test('the dashboard has a tab each for work, projects, and stories, and keeps the one chosen', async ({ page }) => {
        await openSignedIn(page, '/dashboard');
        const tabs = page.locator('app-dashboard > webui-switch');
        await tabs.getByRole('radio', { name: 'Projects' }).click();
        await expect(page.locator('app-board[type="project"]').getByRole('button', { name: 'New Project' })).toBeVisible();
        await tabs.getByRole('radio', { name: 'Stories' }).click();
        await expect(page.locator('app-board[type="story"]')).toContainText('Publish a problem once its solutions are finished.');
        await openPage(page, '/dashboard');
        await expect(page.locator('app-board[type="story"]')).toBeVisible();
        await expect(page.locator('app-dashboard app-board')).toHaveCount(1);
    });

    test('statuses, quick tags, and the project each narrow the list', async ({ page }) => {
        await openSignedIn(page, '/solutions');
        const { first } = await addWork(page);
        const project = await api(page, 'POST', 'items/project', { name: 'Shop' });
        const other = await api(page, 'POST', 'items/problem', { name: 'Late Emails', projectId: project.id });
        await api(page, 'POST', 'items/solution', { name: 'Send Sooner', problemId: other.id, tags: ['blocked'] });
        await api(page, 'POST', `items/solution/${first.id}/status`, { status: 'in-progress' });
        await page.evaluate(() => window.taskStory.emit('items', {}));
        const board = page.locator('app-board');
        const names = board.locator('app-sortable-list .name');
        await expect(names).toHaveText(['Add Index', 'Cache Results', 'Send Sooner']);
        const status = board.getByRole('group', { name: 'Show only these statuses' });
        await status.getByRole('button', { name: 'Show In Progress' }).click();
        await expect(names).toHaveText(['Add Index']);
        await status.getByRole('button', { name: 'Show Concept' }).click();
        await expect(names).toHaveText(['Add Index', 'Cache Results', 'Send Sooner']);
        await board.getByRole('button', { name: 'Show blocked' }).click();
        await expect(names).toHaveText(['Send Sooner']);
        await board.getByRole('button', { name: 'Show blocked' }).click();
        await expect(names).toHaveCount(3);
        await pick(board.locator('webui-select').first(), 'Shop');
        await expect(names).toHaveText(['Send Sooner']);
        await pick(board.locator('webui-select').first(), 'All projects');
        await expect(names).toHaveCount(3);
        const tagged = board.locator('app-tag-input').first().getByPlaceholder('Any other tag');
        await tagged.fill('nothing-has-this');
        await tagged.press('Enter');
        await expect(board.locator('app-sortable-list')).toContainText('No solutions match what is chosen above.');
    });

    test('quick tags can be changed, and are then offered above the list', async ({ page }) => {
        await openSignedIn(page, '/problems');
        const board = page.locator('app-board');
        await board.getByRole('button', { name: 'Quick Tags' }).click();
        const dialog = page.locator('webui-dialogs');
        await dialog.getByLabel('New quick tag').fill('design');
        await dialog.getByLabel('New quick tag').press('Enter');
        await dialog.getByRole('button', { name: 'Save Quick Tags' }).click();
        await expect(board.getByRole('button', { name: 'Show design' })).toBeVisible();
    });

    test('a new problem starts in the project and with the tags the list is showing', async ({ page }) => {
        await openSignedIn(page, '/problems');
        await api(page, 'POST', 'items/project', { name: 'Shop' });
        await page.evaluate(() => { window.taskStory.filter.set(['project:shop', 'bug']); window.taskStory.emit('items', {}); });
        const board = page.locator('app-board');
        await expect(board.getByRole('button', { name: 'Show bug' })).toHaveAttribute('aria-pressed', 'true');
        await expect(board.locator('webui-select').first()).toContainText('Shop');
        await board.getByRole('button', { name: 'New Problem' }).click();
        await board.getByLabel('Problem name').fill('Broken Cart');
        await board.getByRole('button', { name: 'Add Problem' }).click();
        await expect(board.locator('app-sortable-list').first().getByRole('button', { name: /Broken Cart/ })).toBeVisible();
        expect((await query(page, 'problem'))[0].tags).toEqual(['problem:brokencart', 'project:shop', 'bug', 'person:erik']);
    });

    test('stories can be searched, and cannot be edited', async ({ page }) => {
        await openSignedIn(page, '/stories');
        for (const [name, summary] of [['Slow Login', 'Login takes ten seconds.'], ['Late Emails', 'They arrive an hour late.']]) {
            const problem = await api(page, 'POST', 'items/problem', { name, summary });
            const solution = await api(page, 'POST', 'items/solution', { name: `${name} fix`, problemId: problem.id, summary: 'Keep tokens for an hour.' });
            await api(page, 'POST', `items/solution/${solution.id}/status`, { status: 'done' });
            await api(page, 'POST', 'stories/publish', { problemId: problem.id });
        }
        await page.evaluate(() => window.taskStory.emit('items', {}));
        const board = page.locator('app-board');
        const list = board.locator('app-sortable-list').first();
        await expect(list.getByRole('button')).toHaveCount(2);
        await board.getByLabel('Find a story').fill('ten seconds');
        await expect(list.getByRole('button')).toHaveCount(1);
        await expect(list.getByRole('button', { name: /Slow Login/ })).toContainText('erik');
        await list.getByRole('button', { name: /Slow Login/ }).click();
        const item = board.locator('app-item');
        await expect(item).toContainText('Login takes ten seconds.');
        await expect(item).toContainText('Keep tokens for an hour.');
        await expect(item.getByRole('button', { name: /Save/ })).toHaveCount(0);
        // Fields nobody filled in have no heading.
        for (const empty of ['Who', 'Where', 'Investigation', 'Development Notes']) {
            await expect(item.getByRole('heading', { name: empty, exact: true })).toHaveCount(0);
        }
    });
});

test.describe('app-item', () => {
    test('goes from a new problem to a published story, with each step offered by the one before', async ({ page }) => {
        await openSignedIn(page, '/dashboard');
        const board = page.locator('app-dashboard app-board').first();
        const item = board.locator('app-item');
        const next = item.getByRole('region', { name: 'Next step' });
        await board.getByRole('button', { name: 'New Problem' }).click();
        await item.getByLabel('Problem name').fill('Slow Search');
        await item.getByRole('button', { name: 'Add Problem' }).click();
        await next.getByRole('button', { name: 'Propose a Solution' }).click();
        await item.getByLabel('Solution name').fill('Add Index');
        // A new solution shows the problem it is for.
        await expect(item.getByRole('button', { name: 'Open the problem Slow Search' })).toBeVisible();
        await item.getByRole('button', { name: 'Add Solution' }).click();
        await next.getByRole('button', { name: 'Choose This Solution' }).click();
        await expect(next).toContainText('Add a task for each piece of work');
        await next.getByRole('button', { name: 'Add Task' }).click();
        await item.getByLabel('Task name').fill('Measure first');
        await item.getByRole('button', { name: 'Add Task' }).click();
        await next.getByRole('button', { name: 'Start Task' }).click();
        await next.getByRole('button', { name: 'Mark Done' }).click();
        await expect(next).toContainText('Finished.');
        await item.getByRole('button', { name: 'Open the solution Add Index' }).click();
        await next.getByRole('button', { name: 'Mark Done' }).click();
        await expect(next).toContainText('Open the problem to publish its story.');
        await item.getByRole('button', { name: 'Open the problem Slow Search' }).click();
        await next.getByRole('button', { name: 'Publish Story' }).click();
        const dialog = page.locator('webui-dialogs');
        await expect(dialog.locator('app-story-publisher')).toContainText('Add Index');
        await dialog.getByRole('button', { name: 'Publish', exact: true }).click();
        // The story opens in place of the problem it replaced.
        await expect(item.getByRole('heading', { name: 'Slow Search', exact: true }).first()).toBeVisible();
        await expect(item).toContainText('Published by erik');
        await expect.poll(async () => [await query(page, 'problem'), await query(page, 'solution'), await query(page, 'task')].flat()).toEqual([]);
        expect((await query(page, 'story')).map(i => i.name)).toEqual(['Slow Search']);
    });

    test('choosing a solution cancels the other proposals', async ({ page }) => {
        await openSignedIn(page, '/problems');
        await addWork(page);
        const board = page.locator('app-board');
        await board.locator('app-sortable-list').first().getByRole('button', { name: /Slow Search/ }).click();
        const item = board.locator('app-item');
        await expect(item).toContainText('Choose one of its 2 proposals');
        await item.locator('app-sortable-list').getByRole('button', { name: /Add Index/ }).click();
        await item.getByRole('button', { name: 'Choose This Solution' }).click();
        await expect(item.locator('app-sortable-list').getByRole('button', { name: /Cache Results/ })).toContainText('Cancelled');
        await expect(item.locator('webui-select').first()).toContainText('Planned');
    });

    test('a status is saved at once and keeps text that is not saved yet', async ({ page }) => {
        await openSignedIn(page, '/solutions');
        await addWork(page);
        const board = page.locator('app-board');
        await board.locator('app-sortable-list').first().getByRole('button', { name: /Add Index/ }).click();
        const item = board.locator('app-item');
        await item.getByLabel('Solution name').fill('Add Two Indexes');
        await expect(item).toContainText('Unsaved changes');
        await pick(item.locator('webui-select').first(), 'In Review');
        await expect(board.locator('app-sortable-list').first().getByRole('button', { name: /Add Index/ })).toContainText('In Review');
        await expect(item.getByLabel('Solution name')).toHaveValue('Add Two Indexes');
        expect((await query(page, 'solution')).map(i => [i.name, i.status])).toEqual([['Add Index', 'in-review'], ['Cache Results', 'concept']]);
        await item.getByRole('button', { name: 'Undo' }).click();
        await expect(item.getByLabel('Solution name')).toHaveValue('Add Index');
        await expect(item).not.toContainText('Unsaved changes');
    });

    test('asks before leaving unsaved changes, and staying keeps them', async ({ page }) => {
        await openSignedIn(page, '/solutions');
        await addWork(page);
        const board = page.locator('app-board');
        const list = board.locator('app-sortable-list').first();
        const item = board.locator('app-item');
        await list.getByRole('button', { name: /Add Index/ }).click();
        await item.getByLabel('Solution name').fill('Changed');
        await list.getByRole('button', { name: /Cache Results/ }).click();
        const dialog = page.locator('webui-dialogs');
        await expect(dialog).toContainText('You have unsaved changes to this solution.');
        await dialog.getByRole('button', { name: 'Cancel' }).click();
        await expect(list.getByRole('button', { name: /Add Index/ })).toHaveAttribute('aria-current', 'true');
        await expect(item.getByLabel('Solution name')).toHaveValue('Changed');
        await list.getByRole('button', { name: /Cache Results/ }).click();
        await dialog.getByRole('button', { name: 'Confirm' }).click();
        await expect(item.getByLabel('Solution name')).toHaveValue('Cache Results');
    });

    test('tags: quick tags toggle, others are typed, and the ones links set are refused', async ({ page }) => {
        await openSignedIn(page, '/problems');
        await addWork(page);
        const board = page.locator('app-board');
        await board.locator('app-sortable-list').first().getByRole('button', { name: /Slow Search/ }).click();
        const item = board.locator('app-item');
        await expect(item.getByRole('button', { name: 'Tag as bug' })).toHaveAttribute('aria-pressed', 'true');
        await item.getByRole('button', { name: 'Tag as blocked' }).click();
        const input = item.locator('app-tag-input').getByLabel('Tags');
        await input.fill('project:shop');
        await input.press('Enter');
        await expect(item.locator('webui-alert')).toContainText('Task Story sets project: tags for you');
        await input.fill('search');
        await input.press('Enter');
        await item.getByRole('button', { name: 'Save Problem' }).click();
        await expect.poll(async () => (await query(page, 'problem'))[0].tags).toEqual(['problem:slowsearch', 'bug', 'blocked', 'search', 'person:erik']);
    });

    test('automatic saving saves what was typed, even when another item is opened first', async ({ page }) => {
        await openSignedIn(page, '/solutions');
        await addWork(page);
        await page.evaluate(async () => {
            const ts = window.taskStory;
            const s = await ts.session();
            await ts.api.request('POST', 'profiles', { id: s.profile.id, name: s.profile.name, saveMode: 'auto' });
            await ts.sessionChanged();
        });
        const board = page.locator('app-board');
        const list = board.locator('app-sortable-list').first();
        const item = board.locator('app-item');
        await list.getByRole('button', { name: /Add Index/ }).click();
        await expect(item.getByRole('button', { name: 'Save Solution' })).toBeHidden();
        await item.getByLabel('Solution name').fill('Add Two Indexes');
        await list.getByRole('button', { name: /Cache Results/ }).click();
        await expect(item.getByLabel('Solution name')).toHaveValue('Cache Results');
        await expect(list.getByRole('button', { name: /Add Two Indexes/ })).toBeVisible();
        await item.getByLabel('Solution name').fill('Cache Everything');
        await expect.poll(async () => (await query(page, 'solution')).map(i => i.name)).toEqual(['Add Two Indexes', 'Cache Everything']);
    });

    test('deleting a problem says what goes with it', async ({ page }) => {
        await openSignedIn(page, '/problems');
        await addWork(page);
        const board = page.locator('app-board');
        await board.locator('app-sortable-list').first().getByRole('button', { name: /Slow Search/ }).click();
        await board.locator('app-item').getByRole('button', { name: 'Delete' }).click();
        const dialog = page.locator('webui-dialogs');
        await expect(dialog).toContainText('Its 2 solutions and all their tasks are deleted too.');
        await dialog.getByRole('button', { name: 'Confirm' }).click();
        await expect(board.locator('app-item')).toContainText('Choose an item to see it here.');
        await expect.poll(async () => [await query(page, 'problem'), await query(page, 'solution')].flat()).toEqual([]);
    });
});

test.describe('app-demo-data', () => {
    test('a guest can try the demo, which sends no request and saves nothing', async ({ page }) => {
        const requests = [];
        await page.route('https://api.myfi.ws/**', route => { requests.push(route.request().url()); return route.fulfill({ contentType: 'text/plain', body: '0' }); });
        await openPage(page, '/demo');
        const workspace = page.locator('app-workspace');
        await expect(workspace).toContainText('Demo: you are Alex, on a sample team.');
        const board = page.locator('app-dashboard app-board').first();
        const list = board.locator('app-sortable-list').first();
        await expect(list.getByRole('button', { name: /Checkout Timeouts/ })).toContainText('3 solutions');
        const before = requests.length;
        await list.getByRole('button', { name: /Carts Are Lost/ }).click();
        const item = board.locator('app-item');
        await item.getByRole('button', { name: 'Delete' }).click();
        await page.locator('webui-dialogs').getByRole('button', { name: 'Confirm' }).click();
        await expect(list.getByRole('button', { name: /Carts Are Lost/ })).toHaveCount(0);
        expect(requests.length).toBe(before);
        // None of it is in this browser's database, nor in its saved session data.
        expect(await page.evaluate(async () => (await indexedDB.databases()).map(db => db.name))).not.toContain('taskstory-poc');
        expect(await page.evaluate(() => JSON.stringify(Object.assign({}, sessionStorage, localStorage)))).not.toContain('ts-demo');
        // Reset Demo brings the sample data back.
        await workspace.getByRole('button', { name: 'Reset Demo' }).click();
        await page.locator('webui-dialogs').getByRole('button', { name: 'Confirm' }).click();
        await expect(list.getByRole('button', { name: /Carts Are Lost/ })).toBeVisible();
    });

    test('the demo and the app keep separate work', async ({ page }) => {
        await openSignedIn(page, '/dashboard');
        await api(page, 'POST', 'items/problem', { name: 'Real Work' });
        await page.getByRole('link', { name: 'Demo', exact: true }).first().click();
        const list = page.locator('app-dashboard app-board app-sortable-list').first();
        await expect(list.getByRole('button', { name: /Checkout Timeouts/ })).toBeVisible();
        await expect(list.getByRole('button', { name: /Real Work/ })).toHaveCount(0);
        await page.getByRole('link', { name: 'Dashboard', exact: true }).first().click();
        await expect(list.getByRole('button', { name: /Real Work/ })).toBeVisible();
        await expect(list.getByRole('button', { name: /Checkout Timeouts/ })).toHaveCount(0);
    });
});

test.describe('app-story-publisher', () => {
    test('shows what shipped and what was dropped, and keeps the dialog open when publishing fails', async ({ page }) => {
        await openSignedIn(page, '/problems');
        const { problem, first, second } = await addWork(page);
        await api(page, 'POST', `items/solution/${first.id}/status`, { status: 'done' });
        await page.evaluate(id => {
            const publisher = document.createElement('app-story-publisher');
            publisher.setAttribute('problem-id', id);
            document.querySelector('webui-app').appendChild(publisher);
        }, problem.id);
        const publisher = page.locator('app-story-publisher');
        await expect(publisher).toContainText('Index the orders.');
        // One proposal is still open.
        await expect(page.evaluate(() => document.querySelector('app-story-publisher').publish())).resolves.toBe(false);
        await expect(publisher).toContainText('Finish or cancel every solution and task');
        await api(page, 'POST', `items/solution/${second.id}/status`, { status: 'cancelled' });
        // publish() saves the story, and resolves once it has, so it is called once and awaited.
        await expect(page.evaluate(() => document.querySelector('app-story-publisher').publish())).resolves.toBe(true);
        const stories = await query(page, 'story');
        expect(stories).toHaveLength(1);
        expect(stories[0].integratedSolutions).toContain('Add Index');
        expect(stories[0].droppedSolutions).toContain('Cache Results');
        expect(stories[0].tags).toEqual(expect.arrayContaining(['problem:slowsearch', 'solution:addindex', 'solution:cacheresults', 'bug']));
    });
});

test.describe('app-account', () => {
    test('saves the profile email, adds a profile, and lists teams from subscriptions', async ({ page }) => {
        await openSignedIn(page, '/account');
        const account = page.locator('app-account');
        await expect(account).toContainText('You are not on a team yet.');
        await account.getByLabel('Email', { exact: true }).fill('erik@example.com');
        await account.getByRole('button', { name: 'Save Profile' }).click();
        await expect(account).toContainText('Erik (person:erik) erik@example.com');
        await account.getByLabel('New profile name').fill('Karina');
        await account.getByLabel('New profile email').fill('karina@example.com');
        await account.getByRole('button', { name: 'Add Profile' }).click();
        await expect(account).toContainText('Karina (person:karina) karina@example.com');
        await page.evaluate(async () => {
            const ts = window.taskStory;
            await ts.api.request('POST', 'subscription/change', { plan: 'team', name: 'Core' });
            await ts.api.request('POST', 'billing/pay');
            await ts.api.request('POST', 'subscription/seats', { name: 'Karina', email: 'karina@example.com' });
            await ts.sessionChanged();
        });
        await expect(account).toContainText('You own this team · 2 members');
        await account.getByLabel('Current team').selectOption({ label: 'Core' });
        await expect(page.locator('app-workspace')).toContainText('Team: Core');
        await account.getByRole('button', { name: 'Switch to Karina' }).click();
        await expect(page.locator('app-workspace')).toContainText('Signed in as Karina');
        await expect(account).toContainText('Owner: Erik · 2 members');
    });
});

test.describe('app-plans', () => {
    test('lists the plans for guests on the pricing page', async ({ page }) => {
        await openPage(page, '/pricing');
        const plans = page.locator('app-plans');
        await expect(plans.locator('article')).toHaveCount(3);
        const team = await page.evaluate(() => window.taskStory.plans.find(p => p.key === 'team'));
        await expect(plans).toContainText('Single Developer');
        await expect(plans).toContainText(`$${team.monthlyChargePerUser.toFixed(2)} per user each month`);
        await expect(plans.getByRole('button')).toHaveCount(0);
        // Each plan links to My Subscription with that plan chosen, and the Team plan is marked for teams.
        await expect(plans.getByRole('link', { name: 'Start free' })).toHaveAttribute('href', '/account/subscription?plan=');
        await expect(plans.getByRole('link', { name: 'Start a team' })).toHaveAttribute('href', '/account/subscription?plan=team');
        await expect(plans.locator('article[data-plan="team"]')).toContainText('For teams');
        await expect(plans).not.toContainText('Status');
    });

    test('a plan chosen on the pricing page is selected in My Subscription', async ({ page }) => {
        await openSignedIn(page, '/account/subscription?plan=team');
        const sub = page.locator('app-subscription');
        await expect(sub).toContainText('You have selected the Team plan.');
        await expect(sub.getByRole('button', { name: 'Purchase Team' })).toBeVisible();
    });
});

test.describe('app-subscription', () => {
    test('buys a Team plan, pays the simulated invoice, and adds a seat', async ({ page }) => {
        await openSignedIn(page, '/account/subscription');
        const sub = page.locator('app-subscription');
        await expect(sub).toContainText('You are on the free Single Developer plan.');
        await sub.locator('app-plans').getByRole('button', { name: 'Select Team' }).click();
        await expect(sub).toContainText('You have selected the Team plan. Confirming this change will send you an invoice');
        await sub.getByRole('button', { name: 'Purchase Team' }).click();
        await expect(sub.locator('webui-alert[variant="danger"]')).toContainText('Please enter a name for your subscription');
        await sub.getByLabel('Company | Team').fill('Core');
        await sub.getByRole('button', { name: 'Purchase Team' }).click();
        await expect(sub).toContainText('You are subscribed to the Team plan, which is pending payment.');
        await sub.getByRole('button', { name: 'Pay Invoice' }).click();
        await expect(sub).toContainText('set to renew automatically');
        await expect(sub).toContainText('Based on your current seat usage of');
        await sub.getByLabel('Seat name').fill('Karina');
        await sub.getByLabel('Seat email').fill('karina@example.com');
        await sub.getByRole('button', { name: 'Add Seat' }).click();
        await expect(sub.getByRole('list', { name: 'Seats' })).toContainText('karina@example.com');
        await sub.getByRole('button', { name: 'Remove Karina from your seats' }).click();
        await expect(sub.getByRole('list', { name: 'Seats' })).not.toContainText('karina@example.com');
        await sub.locator('app-plans').getByRole('button', { name: 'Select Single Developer', exact: true }).click();
        await expect(sub).toContainText('Warning: moving from a Team plan to a Single Developer plan deletes');
        await expect(sub.getByRole('button', { name: 'Downgrade to Single Developer' })).toBeVisible();
    });
});
