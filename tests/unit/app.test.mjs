import { test, expect, openPage } from './support/site.mjs';

// The roles endpoint answers 1 (a signed-in user). On localhost the app runs on its simulated API (app-simulated-api), which
// answers the way MyFi does, so nothing else is sent.
async function signIn(page) {
    await page.route('https://api.myfi.ws/**', route => route.fulfill({
        headers: { 'access-control-allow-origin': new URL(page.url() === 'about:blank' ? 'http://localhost' : page.url()).origin, 'access-control-allow-credentials': 'true' },
        contentType: 'text/plain',
        body: '1',
    }));
}

// Opens a page as someone new to Task Story, in place of the sample team the app has on localhost.
// Their server is kept as window.server, and their account's id as window.me.
// Who the open app page is signed in as, and the team it works in, as the title bar's team picker has them.
const signedInAs = page => page.evaluate(() => window.taskStory.workspace?.profile?.name ?? null);
const workingIn = page => page.evaluate(() => window.taskStory.workspace && (window.taskStory.workspace.team?.name ?? 'Personal space'));

async function openNew(page, route, name) {
    await signIn(page);
    await openPage(page, route);
    await expect.poll(() => signedInAs(page)).toBe('Alex');
    await page.evaluate(async who => {
        window.server = window.taskStorySimulated.createServer();
        window.me = window.server.addUser({ name: who, email: 'erik@example.com' });
        await window.taskStory.useApi(window.server.as(window.me));
    }, name);
}

async function openSignedIn(page, route, name = 'Erik') {
    await openNew(page, route, name);
    const workspace = page.locator('app-workspace');
    await expect(workspace.getByLabel('Display name')).toHaveValue(name);
    await workspace.getByRole('button', { name: 'Start', exact: true }).click();
    await expect.poll(() => signedInAs(page)).toBe(name);
}

async function api(page, method, path, body) {
    return page.evaluate(([m, p, b]) => window.taskStory.api.request(m, p, b), [method, path, body]);
}

/** Adds an item with the text fields and link given. */
function add(page, type, { name, tags = [], projectId = '', problemId, solutionId, ...fields }) {
    const link = { project: {}, problem: { projectId }, solution: { problemId }, task: { solutionId } }[type];
    return api(page, 'POST', `${type}/create`, { name, tags, fields, ...link });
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

    test('asks someone new for the name their team sees, starting with their account\'s, then shows the page', async ({ page }) => {
        await openNew(page, '/dashboard', 'Erik G');
        const workspace = page.locator('app-workspace');
        await expect(workspace).toContainText('Choose your name');
        await expect(page.locator('app-dashboard')).toHaveCount(0);
        const name = workspace.getByLabel('Display name');
        await expect(name).toHaveValue('Erik G');
        await name.fill('!!');
        await workspace.getByRole('button', { name: 'Start', exact: true }).click();
        await expect(workspace).toContainText('with at least one letter or digit');
        await name.fill('Erik');
        await workspace.getByRole('button', { name: 'Start', exact: true }).click();
        await expect.poll(() => signedInAs(page)).toBe('Erik');
        await expect.poll(() => workingIn(page)).toBe('Personal space');
        await expect(page.locator('app-dashboard')).toHaveCount(1);
    });

    test('says when Task Story can\'t be reached, and tries again', async ({ page }) => {
        await openSignedIn(page, '/dashboard');
        await page.evaluate(() => {
            const { ApiError } = window.taskStory;
            window.offline = true;
            const real = window.server.as(window.me);
            const request = async (...args) => {
                if (window.offline) throw new ApiError(0, 'Could not reach Task Story.');
                return real.request(...args);
            };
            return window.taskStory.useApi({ request }).catch(() => { });
        });
        // The page is open already, so it is left as it was until it has to load again.
        const workspace = page.locator('app-workspace');
        await page.evaluate(() => webui.setData('session-user-role', 0));
        await expect(workspace).toContainText('Sign in with your Stoic Dreams account');
        await page.evaluate(() => webui.setData('session-user-role', 1));
        await expect(workspace).toContainText('Could not reach Task Story.');
        await page.evaluate(() => { window.offline = false; });
        await workspace.getByRole('button', { name: 'Try Again' }).click();
        await expect.poll(() => signedInAs(page)).toBe('Erik');
    });

    test('someone who signs in after another person sees their own session', async ({ page }) => {
        await openSignedIn(page, '/dashboard');
        await page.evaluate(() => {
            webui.setData('session-user-role', 0);
            const id = window.server.addUser({ name: 'Karina', email: 'karina@example.com' });
            window.server.as(id).call('POST', 'profile', { name: 'Karina', saveMode: 'explicit' });
            window.taskStory.api.request = window.server.as(id).request;
        });
        await expect(page.locator('app-workspace')).toContainText('Sign in with your Stoic Dreams account');
        await page.evaluate(() => webui.setData('session-user-role', 1));
        await expect.poll(() => signedInAs(page)).toBe('Karina');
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
    const problem = await add(page, 'problem', { name: 'Slow Search', tags: ['bug'], summary: 'Search takes ten seconds.' });
    const first = await add(page, 'solution', { name: 'Add Index', problemId: problem.id, summary: 'Index the orders.' });
    const second = await add(page, 'solution', { name: 'Cache Results', problemId: problem.id });
    await page.evaluate(() => window.taskStory.emit('items', {}));
    return { problem, first, second };
}

const query = (page, type) => api(page, 'POST', 'items/query', { type, tags: [], statuses: [] });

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
        const project = await add(page, 'project', { name: 'Shop' });
        const other = await add(page, 'problem', { name: 'Late Emails', projectId: project.id });
        await add(page, 'solution', { name: 'Send Sooner', problemId: other.id, tags: ['blocked'] });
        await api(page, 'PATCH', 'item/status', { itemId: first.id, status: 'in-progress' });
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
        await add(page, 'project', { name: 'Shop' });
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
            const problem = await add(page, 'problem', { name, summary });
            const solution = await add(page, 'solution', { name: `${name} fix`, problemId: problem.id, summary: 'Keep tokens for an hour.' });
            await api(page, 'PATCH', 'item/status', { itemId: solution.id, status: 'done' });
            await api(page, 'POST', 'story/publish', { problemId: problem.id });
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
            await ts.saveProfile({ name: s.profile.name, saveMode: 'auto' });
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

    test('answers that arrive late never replace what was asked for after them', async ({ page }) => {
        await openSignedIn(page, '/solutions');
        const { first, second } = await addWork(page);
        const board = page.locator('app-board');
        const item = board.locator('app-item');
        const list = board.locator('app-sortable-list').first();
        await expect(list.getByRole('button')).toHaveCount(2);
        // Holds the answer about one item until the test lets it go.
        await page.evaluate(id => {
            const { api } = window.taskStory;
            const { request } = api;
            const released = new Promise(resolve => { window.release = resolve; });
            window.asked = false;
            api.request = async (method, path, body) => {
                const answer = await request(method, path, body);
                if (path === 'item' && body.itemId === id) {
                    window.asked = true;
                    await released;
                }
                return answer;
            };
        }, first.id);
        const opened = page.evaluate(([a, b]) => {
            const el = document.querySelector('app-item');
            const slow = el.open('solution', a);
            return el.open('solution', b).then(now => { window.release(); return slow.then(late => [now, late]); });
        }, [first.id, second.id]);
        expect(await opened).toEqual([true, false]);
        await expect(item.getByLabel('Solution name')).toHaveValue('Cache Results');
    });

    test('an item asked for before the component is ready still opens', async ({ page }) => {
        await openSignedIn(page, '/solutions');
        const { first } = await addWork(page);
        const opened = await page.evaluate(async id => {
            // Its connected runs after this, as it does for someone who clicks as soon as the list shows.
            const el = webui.create('app-item', { id: 'early' });
            document.querySelector('app-workspace').append(el);
            return el.open('solution', id);
        }, first.id);
        expect(opened).toBe(true);
        await expect(page.locator('#early').getByLabel('Solution name')).toHaveValue('Add Index');
    });

    test('two statuses chosen quickly are saved in order, and the last one shows', async ({ page }) => {
        await openSignedIn(page, '/solutions');
        const { first } = await addWork(page);
        const board = page.locator('app-board');
        await board.locator('app-sortable-list').first().getByRole('button', { name: /Add Index/ }).click();
        const item = board.locator('app-item');
        await expect(item.getByLabel('Solution name')).toHaveValue('Add Index');
        await page.evaluate(() => {
            const el = document.querySelector('app-item');
            el.setStatus('planned');
            el.setStatus('in-review');
        });
        await expect(item.locator('webui-select').first()).toContainText('In Review');
        expect((await api(page, 'GET', 'item', { itemId: first.id })).status).toBe('in-review');
    });

    test('text being written is kept when the item can\'t be read again', async ({ page }) => {
        await openSignedIn(page, '/solutions');
        await addWork(page);
        const board = page.locator('app-board');
        await board.locator('app-sortable-list').first().getByRole('button', { name: /Add Index/ }).click();
        const item = board.locator('app-item');
        await item.getByLabel('Solution name').fill('Half written');
        await page.evaluate(() => {
            const { ApiError, api } = window.taskStory;
            api.request = async () => { throw new ApiError(0, 'Could not reach Task Story.'); };
            window.taskStory.emit('items', {});
        });
        await expect(item).toContainText('Could not reach Task Story.');
        await expect(item.getByLabel('Solution name')).toHaveValue('Half written');
    });

    test('shows who owns a problem and who made it, and hands it back to its owner before', async ({ page }) => {
        await openSignedIn(page, '/problems');
        await joinTeam(page);
        await page.evaluate(async () => {
            const mine = window.server.as(window.me);
            mine.call('POST', 'session', { teamId: mine.call('GET', 'teams')[0].id });
            await window.taskStory.sessionChanged();
        });
        const problem = await add(page, 'problem', { name: 'Shared Work' });
        await page.evaluate(id => {
            const karina = window.server.as(2);
            karina.call('POST', 'session', { teamId: karina.call('GET', 'teams')[0].id });
            karina.call('POST', 'item/own', { itemId: id });
            return window.taskStory.sessionChanged();
        }, problem.id);
        const board = page.locator('app-board');
        const entry = board.locator('app-sortable-list').first().getByRole('button', { name: /Shared Work/ });
        await expect(entry).toContainText('Owner: karina');
        await entry.click();
        const item = board.locator('app-item');
        await expect(item).toContainText('Owner: karina');
        await expect(item).toContainText('Created by: erik');
        await expect(item.getByRole('button', { name: /^Return to/ })).toBeHidden();
        await item.getByRole('button', { name: 'Take Ownership' }).click();
        await expect(item).toContainText('Owner: erik');
        const history = item.getByRole('list', { name: 'Owner history' });
        await expect(history.getByRole('listitem')).toHaveText([/erik took it over from karina/, /karina took it over from erik/]);
        await item.getByRole('button', { name: 'Return to karina' }).click();
        await expect(item).toContainText('Owner: karina');
        await expect(history.getByRole('listitem').first()).toContainText('erik returned it to karina');
        await expect(item.getByRole('button', { name: 'Take Ownership' })).toBeVisible();
        await expect(item).toContainText('Created by: erik');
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
        // None of it is in the browser's saved data.
        expect(await page.evaluate(() => JSON.stringify(Object.assign({}, sessionStorage, localStorage)))).not.toContain('ts-demo');
        // Reset Demo brings the sample data back.
        await workspace.getByRole('button', { name: 'Reset Demo' }).click();
        await page.locator('webui-dialogs').getByRole('button', { name: 'Confirm' }).click();
        await expect(list.getByRole('button', { name: /Carts Are Lost/ })).toBeVisible();
    });

    test('the demo and the app keep separate work', async ({ page }) => {
        await openSignedIn(page, '/dashboard');
        await add(page, 'problem', { name: 'Real Work' });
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
        await api(page, 'PATCH', 'item/status', { itemId: first.id, status: 'done' });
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
        await api(page, 'PATCH', 'item/status', { itemId: second.id, status: 'cancelled' });
        // publish() saves the story, and resolves once it has, so it is called once and awaited.
        await expect(page.evaluate(() => document.querySelector('app-story-publisher').publish())).resolves.toBe(true);
        const stories = await query(page, 'story');
        expect(stories).toHaveLength(1);
        expect(stories[0].integratedSolutions).toContain('Add Index');
        expect(stories[0].droppedSolutions).toContain('Cache Results');
        expect(stories[0].tags).toEqual(expect.arrayContaining(['problem:slowsearch', 'solution:addindex', 'solution:cacheresults', 'bug']));
    });
});

// Puts the person signed in on the Team plan, with a team called Core and a seat that Karina has taken.
const joinTeam = page => page.evaluate(async () => {
    const { server, me } = window;
    server.setPlan(me, 'team');
    const mine = server.as(me);
    const teamId = mine.call('POST', 'teams/create', { name: 'Core' })[0].id;
    mine.call('POST', 'subscription/seat/create', { teamId, name: 'Karina', email: 'karina@example.com' });
    const karina = server.as(server.addUser({ name: 'Karina', email: 'karina@example.com' }));
    karina.call('GET', 'session');
    karina.call('POST', 'profile', { name: 'Karina', saveMode: 'explicit' });
    await window.taskStory.sessionChanged();
});

test.describe('app-account', () => {
    test('saves the name and how changes are saved', async ({ page }) => {
        await openSignedIn(page, '/account');
        const account = page.locator('app-account');
        await expect(account).toContainText('Your owner tag is person:erik.');
        await expect(account).toContainText('You are not on a team yet.');
        await account.getByLabel('Display name').fill('Erik G');
        await account.getByRole('button', { name: 'Save Name' }).click();
        await expect(account).toContainText('Your owner tag is person:erikg.');
        await expect.poll(() => signedInAs(page)).toBe('Erik G');
        await account.getByRole('radio', { name: 'Save automatically' }).click();
        await expect.poll(async () => (await api(page, 'GET', 'session')).profile).toEqual({ name: 'Erik G', saveMode: 'auto', ownerTag: 'person:erikg' });
    });

    test('lists your teams, and the title bar switches between them', async ({ page }) => {
        await openSignedIn(page, '/account');
        const picker = page.locator('app-team-select');
        await expect(picker).toBeVisible();
        await joinTeam(page);
        const account = page.locator('app-account');
        await expect(account).toContainText('You own this team · 2 members');
        await expect(picker.locator('option')).toHaveText(['Personal space', 'Core']);
        await picker.getByRole('combobox').click();
        await picker.getByRole('option', { name: 'Core' }).click();
        await expect(picker.getByRole('combobox')).toHaveText('Core');
        await expect.poll(() => workingIn(page)).toBe('Core');
        await expect.poll(() => api(page, 'GET', 'session').then(s => s.team?.name)).toBe('Core');
        await page.evaluate(() => { window.server.setPlan(window.me, ''); return window.taskStory.sessionChanged(); });
        await expect(account).toContainText('read only until it is');
    });

    test('keeps the last team chosen when the choices come faster than they save', async ({ page }) => {
        await openSignedIn(page, '/account');
        await joinTeam(page);
        const picker = page.locator('app-team-select');
        await expect(picker.locator('option')).toHaveText(['Personal space', 'Core']);
        // Saving the session waits until the test lets it go on.
        await page.evaluate(() => {
            const api = window.taskStory.api;
            const request = api.request;
            window.held = [];
            api.request = (method, path, body) => method === 'POST' && path === 'session'
                ? new Promise(resolve => { window.held.push(() => resolve(request(method, path, body))); })
                : request(method, path, body);
        });
        await picker.getByRole('combobox').click();
        await picker.getByRole('option', { name: 'Core' }).click();
        await expect.poll(() => page.evaluate(() => window.held.length)).toBe(1);
        await picker.getByRole('combobox').click();
        await picker.getByRole('option', { name: 'Personal space' }).click();
        await expect(picker.getByRole('combobox')).toHaveText('Personal space');
        // Let each save finish as it comes.
        await expect.poll(async () => {
            await page.evaluate(() => { while (window.held.length) window.held.shift()(); });
            return api(page, 'GET', 'session').then(s => s.team?.name ?? 'Personal space');
        }).toBe('Personal space');
        await expect.poll(() => workingIn(page)).toBe('Personal space');
        await expect(picker.getByRole('combobox')).toHaveText('Personal space');
    });

    test('makes, renames, and deletes teams, and adds and removes seats by email', async ({ page }) => {
        await openSignedIn(page, '/account');
        const teams = page.locator('app-teams');
        const newTeam = page.locator('app-new-team');
        await expect(newTeam).toContainText('Making a team needs a Team plan');
        await page.evaluate(() => { window.server.setPlan(window.me, 'team', '2099-01-31T12:00:00Z'); return window.taskStory.sessionChanged(); });
        await newTeam.getByLabel('Company | Team').fill('Core');
        await newTeam.getByRole('button', { name: 'Create Team' }).click();
        const seats = teams.getByRole('list', { name: 'Seats in Core' });
        await expect(seats).toContainText('Erik');
        await newTeam.getByLabel('Company | Team').fill('Beta');
        await newTeam.getByRole('button', { name: 'Create Team' }).click();
        await expect(teams.getByRole('list', { name: 'Seats in Beta' })).toBeVisible();
        // The team just made opens in its own tab.
        await expect(teams.locator('webui-tabs > [aria-current]')).toHaveText('Beta');
        await teams.getByRole('button', { name: 'Core', exact: true }).click();
        await expect(teams.locator('webui-tabs > [aria-current]')).toHaveText('Core');
        await teams.getByRole('button', { name: 'Add a seat to Core' }).click();
        await expect(teams.locator('webui-alert[variant="danger"]')).toContainText('Please enter a name of at most 50 characters for this seat.');
        const core = teams.locator('.app-team').filter({ has: seats });
        await core.getByLabel('Seat name').fill('Karina');
        await core.getByLabel('Seat email').fill('karina@example.com');
        await teams.getByRole('button', { name: 'Add a seat to Core' }).click();
        await expect(seats).toContainText('Karina');
        // Only a masked address ever comes back.
        await expect(seats).not.toContainText('karina@example.com');
        await expect(seats).toContainText('not joined yet');
        // The form is ready for the next person, and the same team is still open.
        await expect(core.getByLabel('Seat name')).toHaveValue('');
        await expect(core.getByLabel('Seat email')).toHaveValue('');
        await expect(teams.locator('webui-tabs > [aria-current]')).toHaveText('Core');
        await teams.getByRole('button', { name: 'Remove Karina from Core' }).click();
        await page.locator('webui-dialogs').getByRole('button', { name: 'Confirm' }).click();
        await expect(seats).not.toContainText('Karina');
        await core.getByLabel('Team name').fill('Core Team');
        await teams.getByRole('button', { name: 'Save the name of Core' }).click();
        await expect(teams.getByRole('list', { name: 'Seats in Core Team' })).toBeVisible();
        await teams.getByRole('button', { name: 'Delete Beta' }).click();
        await page.locator('webui-dialogs').getByRole('button', { name: 'Confirm' }).click();
        await expect(teams.getByRole('list', { name: 'Seats in Beta' })).toHaveCount(0);
        await expect.poll(async () => (await api(page, 'GET', 'teams')).map(t => t.name)).toEqual(['Core Team']);
    });

    test('keeps what is being typed when a change elsewhere on the page shows the teams again', async ({ page }) => {
        await openSignedIn(page, '/account');
        await joinTeam(page);
        const account = page.locator('app-account');
        const seats = account.getByRole('list', { name: 'Seats in Core' });
        await expect(seats).toContainText('Karina');
        const typed = [['Display name', 'Erik G'], ['Company | Team', 'Gassler Design'], ['Seat name', 'Sam'], ['Seat email', 'sam@example.com'], ['Team name', 'Core Two']];
        for (const [label, value] of typed) await account.getByLabel(label).fill(value);
        await page.evaluate(async () => {
            const owner = window.server.as(window.me);
            owner.call('POST', 'subscription/seat/create', { teamId: owner.call('GET', 'teams')[0].id, name: 'Lee', email: 'lee@example.com' });
            await window.taskStory.sessionChanged();
        });
        await expect(seats).toContainText('Lee');
        for (const [label, value] of typed) await expect(account.getByLabel(label)).toHaveValue(value);
        await account.getByRole('button', { name: 'Create Team' }).click();
        await expect(account.getByRole('list', { name: 'Seats in Gassler Design' })).toBeVisible();
        await expect(account.getByLabel('Company | Team')).toHaveValue('');
    });

    test('moves the team tabs down the side and back, and keeps the choice', async ({ page }) => {
        await openSignedIn(page, '/account');
        await joinTeam(page);
        const tabs = page.locator('app-teams webui-tabs');
        const seats = page.locator('app-teams').getByRole('list', { name: 'Seats in Core' });
        await expect(seats).toContainText('Karina');
        await expect(tabs).not.toHaveAttribute('vertical');
        await tabs.getByRole('button', { name: 'Show teams down the side' }).click();
        await expect(tabs).toHaveAttribute('vertical');
        // The teams are shown again after each change.
        await page.evaluate(async () => {
            const owner = window.server.as(window.me);
            owner.call('POST', 'subscription/seat/create', { teamId: owner.call('GET', 'teams')[0].id, name: 'Lee', email: 'lee@example.com' });
            await window.taskStory.sessionChanged();
        });
        await expect(seats).toContainText('Lee');
        await expect(tabs).toHaveAttribute('vertical');
        await tabs.getByRole('button', { name: 'Show teams across the top' }).click();
        await expect(tabs).not.toHaveAttribute('vertical');
        await expect(tabs.getByRole('button', { name: 'Show teams down the side' })).toBeVisible();
    });

    test('makes one team when Create Team is clicked twice', async ({ page }) => {
        await openSignedIn(page, '/account');
        await joinTeam(page);
        const newTeam = page.locator('app-new-team');
        await newTeam.getByLabel('Company | Team').fill('Beta');
        // Making the team waits until the test lets it go on.
        await page.evaluate(() => {
            const api = window.taskStory.api;
            const request = api.request;
            window.held = [];
            window.creates = 0;
            api.request = (method, path, body) => {
                if (path !== 'teams/create') return request(method, path, body);
                window.creates++;
                return new Promise((resolve, reject) => { window.held.push(() => request(method, path, body).then(resolve, reject)); });
            };
        });
        await newTeam.getByRole('button', { name: 'Create Team' }).click();
        await newTeam.getByRole('button', { name: 'Create Team' }).click();
        await page.evaluate(() => { window.held.forEach(go => { go(); }); });
        await expect(page.locator('app-teams').getByRole('list', { name: 'Seats in Beta' })).toBeVisible();
        await expect(newTeam.locator('webui-alert[show]')).toHaveCount(0);
        expect(await page.evaluate(() => window.creates)).toBe(1);
    });

    test('hands a team to a member, who accepts it once they have their own Team plan', async ({ page }) => {
        await openSignedIn(page, '/account');
        await joinTeam(page);
        const teams = page.locator('app-teams');
        await teams.getByRole('button', { name: 'Offer Core to a member' }).click();
        await expect(page.locator('webui-dialogs')).toContainText('Offer Core to Karina?');
        await page.locator('webui-dialogs').getByRole('button', { name: 'Confirm' }).click();
        await expect(teams).toContainText('You offered this team to Karina.');
        // Karina opens Profile and Teams.
        await page.evaluate(async () => {
            window.taskStory.api.request = window.server.as(2).request;
            await window.taskStory.sessionChanged();
        });
        await expect(teams).toContainText('Core, offered to you');
        await expect(teams.getByRole('button', { name: 'Accept Core' })).toHaveCount(0);
        await expect(teams.getByRole('link', { name: 'Start a Team Plan' })).toHaveAttribute('href', '/account/subscription');
        await page.evaluate(() => { window.server.setPlan(2, 'team'); return window.taskStory.sessionChanged(); });
        await teams.getByRole('button', { name: 'Accept Core' }).click();
        await expect(teams.getByRole('list', { name: 'Seats in Core' })).toContainText('Erik');
        await expect.poll(async () => (await api(page, 'GET', 'teams'))[0]).toMatchObject({ name: 'Core', isOwner: true, offeredToMe: false });
    });

    test('shows a member on a yearly plan what a team adds before they take it over, and shows it again when it changes', async ({ page }) => {
        await openSignedIn(page, '/account');
        await joinTeam(page);
        const teams = page.locator('app-teams');
        await teams.getByRole('button', { name: 'Offer Core to a member' }).click();
        await page.locator('webui-dialogs').getByRole('button', { name: 'Confirm' }).click();
        await expect(teams).toContainText('You offered this team to Karina.');
        // Karina, on a yearly Team plan paid for one seat, opens Profile and Teams.
        await page.evaluate(async () => {
            const { server } = window;
            server.sellPlans();
            server.pay(server.as(2).call('POST', 'billing/checkout', { plan: 'team', interval: 'year' }).customData.myfi_checkout);
            server.endTrial(2);
            window.taskStory.api.request = server.as(2).request;
            await window.taskStory.sessionChanged();
        });
        await teams.getByRole('button', { name: 'Accept Core' }).click();
        const dialogs = page.locator('webui-dialogs');
        await expect(dialogs).toContainText('Taking over Core adds 1 seat to your yearly plan, at $70.00 a year each.');
        // The owner adds someone while Karina reads it.
        await page.evaluate(() => {
            const owner = window.server.as(window.me);
            owner.call('POST', 'subscription/seat/create', { teamId: owner.call('GET', 'teams')[0].id, name: 'Lee', email: 'lee@example.com' });
        });
        await dialogs.getByRole('button', { name: 'Confirm' }).click();
        await expect(dialogs).toContainText('Taking over Core adds 2 seats to your yearly plan');
        expect((await api(page, 'GET', 'teams'))[0]).toMatchObject({ isOwner: false, offeredToMe: true });
        await dialogs.getByRole('button', { name: 'Confirm' }).click();
        await expect(teams.getByRole('list', { name: 'Seats in Core' })).toContainText('Erik');
        await expect.poll(async () => (await api(page, 'GET', 'teams'))[0]).toMatchObject({ name: 'Core', isOwner: true, offeredToMe: false });
        // Erik and Lee. Karina, the owner, isn't counted.
        await expect.poll(async () => (await api(page, 'GET', 'billing')).subscription.paidSeats).toBe(2);
    });

    test('on a yearly plan, says what a seat costs beside the seat form, and asks before adding one beyond those paid for', async ({ page }) => {
        await openSignedIn(page, '/account');
        await page.evaluate(async () => {
            const { server, me } = window;
            server.sellPlans();
            server.pay(server.as(me).call('POST', 'billing/checkout', { plan: 'team', interval: 'year' }).customData.myfi_checkout);
            server.endTrial(me);
            server.as(me).call('POST', 'teams/create', { name: 'Core' });
            await window.taskStory.sessionChanged();
        });
        const teams = page.locator('app-teams');
        await expect(teams).toContainText('Your yearly plan has no teammates, so it costs the same as Single Developer Pro.');
        const core = teams.locator('.app-team').filter({ has: teams.getByRole('list', { name: 'Seats in Core' }) });
        await core.getByLabel('Seat name').fill('Karina');
        await core.getByLabel('Seat email').fill('karina@example.com');
        await teams.getByRole('button', { name: 'Add a seat to Core' }).click();
        const dialogs = page.locator('webui-dialogs');
        await expect(dialogs).toContainText('Your yearly plan has no teammates, so it costs $40.00 a year. Adding Karina makes it $70.00 a year for each teammate');
        expect((await api(page, 'GET', 'subscription/seats', { teamId: (await api(page, 'GET', 'teams'))[0].id })).map(s => s.name)).toEqual(['Erik']);
        await dialogs.getByRole('button', { name: 'Confirm' }).click();
        await expect(teams.getByRole('list', { name: 'Seats in Core' })).toContainText('Karina');
        await expect(teams).toContainText('Your yearly plan is paid for 1 teammate across your teams, 1 taken.');
    });
});

/** Shows the plans' yearly or monthly prices, clicking the toggle as a person would. */
async function showYearly(plans, yearly) {
    const toggle = plans.locator('webui-toggle-icon');
    await expect.poll(() => toggle.evaluate(() => customElements.get('webui-toggle-icon') !== undefined)).toBe(true);
    if (await toggle.evaluate(el => !!el.value) !== yearly) await toggle.getByRole('button').click();
    await expect.poll(() => toggle.evaluate(el => !!el.value)).toBe(yearly);
}

test.describe('app-plans', () => {
    test('lists the plans for guests on the pricing page, and only the free one can be started', async ({ page }) => {
        await openPage(page, '/pricing');
        const plans = page.locator('app-plans');
        await expect(plans.locator('article')).toHaveCount(3);
        const team = (await api(page, 'GET', 'plans')).find(p => p.key === 'team');
        await expect(plans).toContainText('Single Developer');
        // Yearly prices show first, and toggling shows monthly ones.
        await expect(plans).toContainText(`$${team.yearlyChargePerUser} per teammate each year, or $${team.yearlyCharge} with none`);
        await plans.locator('webui-toggle-icon').getByRole('button').click();
        await expect(plans).toContainText(`$${team.monthlyChargePerUser} per teammate each month, or $${team.monthlyCharge} with none`);
        await expect(plans).toContainText('Paid plans are not for sale yet.');
        await expect(plans.getByRole('link')).toHaveCount(1);
        await expect(plans.getByRole('link', { name: 'Start free' })).toHaveAttribute('href', '/dashboard');
        await expect(plans.locator('article[data-plan="team"]')).toContainText('For teams');
        await expect(plans.locator('article[data-plan="team"]')).toContainText('Not for sale yet');
    });

    test('marks the plan of whoever is signed in on the pricing page, and sends them to My Subscription to change it', async ({ page }) => {
        await openSignedIn(page, '/account/subscription');
        await page.evaluate(async () => {
            const { server, me } = window;
            server.sellPlans();
            server.pay(server.as(me).call('POST', 'billing/checkout', { plan: 'team', interval: 'month' }).customData.myfi_checkout);
            await window.taskStory.sessionChanged();
        });
        await page.getByRole('link', { name: 'Pricing' }).first().click();
        const plans = page.locator('app-plans[account]');
        const team = plans.locator('article[data-plan="team"]');
        // Their own billing period shows, so it is the plan they have.
        await expect(team).toContainText('Your current plan');
        await expect(team).toContainText('per teammate each month');
        await expect(team.getByRole('link')).toHaveCount(0);
        await expect(plans.getByRole('link', { name: 'Start free' })).toHaveCount(0);
        await expect(plans.getByRole('link', { name: 'Switch to this plan: Single Developer Pro' })).toHaveAttribute('href', '/account/subscription');
        await showYearly(plans, true);
        await expect(plans.getByRole('link', { name: 'Switch to yearly: Team' })).toHaveAttribute('href', '/account/subscription');
        // Signing out goes back to what a guest sees.
        await page.evaluate(() => { webui.setData('session-user-role', 0); });
        await expect(plans.getByRole('link', { name: 'Start free' })).toBeVisible();
        await expect(team).not.toContainText('Your current plan');
    });

    test('shows the real plans on the pricing page after a look at the demo', async ({ page }) => {
        await openSignedIn(page, '/account/subscription');
        await page.evaluate(() => { window.server.sellPlans(); });
        await page.getByRole('link', { name: 'Demo' }).first().click();
        await expect.poll(() => page.evaluate(() => window.taskStory.isDemo)).toBe(true);
        await expect(page.locator('app-dashboard')).toBeVisible();
        await page.getByRole('link', { name: 'Pricing' }).first().click();
        const plans = page.locator('app-plans[account]');
        await expect(plans.getByRole('link', { name: 'Start 30-day free trial: Team' })).toBeVisible();
        await expect(plans).not.toContainText('not for sale yet');
    });
});

test.describe('app-subscription', () => {
    test('the free plan has no team or seats', async ({ page }) => {
        await openSignedIn(page, '/account/subscription');
        const sub = page.locator('app-subscription');
        await expect(sub).toContainText('You are on the free Single Developer plan.');
        await expect(sub).toContainText('Paid plans are not for sale yet.');
        await expect(sub.locator('app-plans article[data-plan=""]')).toContainText('Your current plan');
        await expect(sub.getByRole('button', { name: /trial|Choose|Switch|Cancel/ })).toHaveCount(0);
    });

    test('a Team plan says how many teams and people it covers, and links to managing them', async ({ page }) => {
        await openSignedIn(page, '/account/subscription');
        await page.evaluate(() => { window.server.setPlan(window.me, 'team', '2099-01-31T12:00:00Z'); return window.taskStory.sessionChanged(); });
        const sub = page.locator('app-subscription');
        await expect(sub).toContainText('You are on the Team plan. It is on until');
        await expect(sub).toContainText('Make your first one in Profile and Teams');
        await joinTeam(page);
        await page.evaluate(() => { window.server.as(window.me).call('POST', 'teams/create', { name: 'Beta' }); return window.taskStory.sessionChanged(); });
        await expect(sub).toContainText('Your Team plan covers your 2 teams.');
        await expect(sub.getByRole('link', { name: 'Manage Teams and Seats' })).toHaveAttribute('href', '/account#teams');
    });
});

// Opens My Subscription with plans for sale. Paddle.js is replaced by one that pays each checkout at once, and keeps what it
// was asked to open as window.opened.
async function openSelling(page) {
    await openSignedIn(page, '/account/subscription');
    await page.evaluate(() => {
        window.opened = [];
        window.Paddle = {
            Environment: { set: name => { window.paddleEnvironment = name; } },
            Initialize: options => { window.paddleOptions = options; },
            Checkout: {
                open: options => {
                    window.opened.push(options);
                    if (options.customData) window.server.pay(options.customData.myfi_checkout);
                    window.paddleOptions.eventCallback({ name: 'checkout.completed' });
                },
                close: () => { window.closed = true; },
            },
        };
        window.server.sellPlans();
        return window.taskStory.sessionChanged();
    });
    return page.locator('app-subscription');
}

test.describe('app-billing', () => {
    test('buys a plan with a trial through Paddle, and shows it once MyFi has it', async ({ page }) => {
        const sub = await openSelling(page);
        await expect(sub.locator('app-plans')).not.toContainText('not for sale yet');
        await showYearly(sub.locator('app-plans'), false);
        await sub.getByRole('button', { name: 'Start 30-day free trial: Team' }).click();
        await expect(sub).toContainText('You are on the Team plan.');
        const billing = sub.locator('app-billing');
        await expect(billing).toContainText('Your free trial ends on');
        await expect(billing).toContainText('you pay for the teammates who used it, no teammates so far, or the Single Developer Pro price with none');
        await expect(billing).toContainText('Payments are processed by Paddle.com, our reseller.');
        const asked = await page.evaluate(() => ({ opened: window.opened, token: window.paddleOptions.token, environment: window.paddleEnvironment, closed: window.closed }));
        // With no teammates yet, it is bought at its owner-only price.
        expect(asked.opened[0].items).toEqual([{ priceId: 'pri_team_month_owner', quantity: 1 }]);
        expect(asked).toMatchObject({ token: 'test_simulated', environment: 'sandbox', closed: true });
    });

    test('changes plans after showing the cost', async ({ page }) => {
        const sub = await openSelling(page);
        await showYearly(sub.locator('app-plans'), false);
        await sub.getByRole('button', { name: 'Start 30-day free trial: Single Developer Pro' }).click();
        await expect(sub).toContainText('You are on the Single Developer Pro plan.');
        await showYearly(sub.locator('app-plans'), true);
        await sub.getByRole('button', { name: 'Switch to this plan: Team' }).click();
        const dialog = page.locator('webui-dialogs');
        await expect(dialog).toContainText('Switch to Team, paid yearly with no teammates yet? You pay nothing now. Your next payment is on');
        await expect(dialog).toContainText('$40.00');
        await dialog.getByRole('button', { name: 'Confirm' }).click();
        await expect(sub).toContainText('You are on the Team plan.');
        await expect(sub.locator('app-billing')).toContainText('you pay yearly for the teammates in your plan, no teammates now, or the Single Developer Pro price with none');
    });

    test('switches a yearly plan to monthly when its year ends, or keeps it yearly', async ({ page }) => {
        const sub = await openSelling(page);
        // The trial is used up, so the yearly plan bought next is paid for.
        await page.evaluate(async () => {
            const api = window.taskStory.api;
            window.server.pay((await api.request('POST', 'billing/checkout', { plan: 'solo-pro', interval: 'month' })).customData.myfi_checkout);
            await api.request('POST', 'billing/cancel', { when: 'now' });
            await window.taskStory.sessionChanged();
        });
        const toggle = sub.locator('app-plans webui-toggle-icon').getByRole('button');
        await showYearly(sub.locator('app-plans'), true);
        await sub.getByRole('button', { name: 'Choose this plan: Team' }).click();
        const billing = sub.locator('app-billing');
        await expect(billing).toContainText('Your plan is paid until');
        await toggle.click();
        await sub.getByRole('button', { name: 'Switch to monthly: Team' }).click();
        const dialog = page.locator('webui-dialogs');
        await expect(dialog).toContainText('Switch to Team, paid monthly, on');
        await expect(dialog).toContainText('Your yearly plan stays as it is until then');
        await dialog.getByRole('button', { name: 'Confirm' }).click();
        await expect(billing).toContainText('It then switches to Team, paid monthly');
        await billing.getByRole('button', { name: 'Stay Yearly' }).click();
        await expect(billing).not.toContainText('switches to');
        await expect(billing).toContainText('It then renews for just you, unless someone joins.');
        await expect(billing.getByRole('button', { name: 'Stay Yearly' })).toHaveCount(0);
    });

    test('cancels at the end, takes it back, then cancels at once', async ({ page }) => {
        const sub = await openSelling(page);
        const billing = sub.locator('app-billing');
        await sub.getByRole('button', { name: 'Start 30-day free trial: Single Developer Pro' }).click();
        await billing.getByRole('button', { name: 'Cancel Plan' }).click();
        await expect(billing).toContainText('You won\'t be charged either way.');
        await billing.getByRole('button', { name: /^End on/ }).click();
        await expect(billing).toContainText('Your plan ends on');
        // A plan that is ending is kept before it is changed.
        await expect(sub.getByRole('button', { name: /Switch/ })).toHaveCount(0);
        await billing.getByRole('button', { name: 'Keep My Plan' }).click();
        await expect(billing).toContainText('Your free trial ends on');
        await billing.getByRole('button', { name: 'Cancel Plan' }).click();
        await billing.getByRole('button', { name: 'End now' }).click();
        await expect(sub).toContainText('You are on the free Single Developer plan.');
        // One trial, so the next purchase is paid for.
        await expect(sub.getByRole('button', { name: 'Choose this plan: Team' })).toBeVisible();
    });

    test('ending a plan refunds everything within 60 days of the first payment, then only what is left', async ({ page }) => {
        const sub = await openSelling(page);
        const billing = sub.locator('app-billing');
        // The trial is used up, so the plan bought next is paid for.
        await page.evaluate(async () => {
            const api = window.taskStory.api;
            window.server.pay((await api.request('POST', 'billing/checkout', { plan: 'solo-pro', interval: 'month' })).customData.myfi_checkout);
            await api.request('POST', 'billing/cancel', { when: 'now' });
            await window.taskStory.sessionChanged();
        });
        await showYearly(sub.locator('app-plans'), true);
        await sub.getByRole('button', { name: 'Choose this plan: Single Developer Pro' }).click();
        await billing.getByRole('button', { name: 'Cancel Plan' }).click();
        await expect(billing).toContainText('You are within 60 days of your first payment, so ending it now refunds everything you paid.');
        await expect(billing.getByRole('button', { name: 'End now and refund $40.00' })).toBeVisible();
        await billing.getByRole('button', { name: 'Never mind' }).click();
        // Later, the API answers with only what is left.
        await page.evaluate(() => {
            const request = window.taskStory.api.request;
            window.taskStory.api.request = (method, path, body) => path === 'billing/cancel/preview'
                ? Promise.resolve({ isTrial: false, endsAt: '2099-01-31T12:00:00Z', refund: '3000', isFullRefund: false, currency: 'USD' }) : request(method, path, body);
        });
        await billing.getByRole('button', { name: 'Cancel Plan' }).click();
        await expect(billing.getByRole('button', { name: 'End now and refund $30.00' })).toBeVisible();
        await expect(billing).toContainText('You won\'t be charged again. When should your plan end?');
        await expect(billing).not.toContainText('60 days');
    });

    test('shows why a request was refused', async ({ page }) => {
        const sub = await openSelling(page);
        await page.evaluate(() => window.taskStory.api.request('POST', 'billing/checkout', { plan: 'team', interval: 'month' }).then(c => window.server.pay(c.customData.myfi_checkout)));
        await sub.getByRole('button', { name: 'Start 30-day free trial: Team' }).click();
        await expect(sub.locator('app-billing webui-alert')).toContainText('You already have a plan. Change it instead.');
    });

    test('says when a payment failed, and changes the card', async ({ page }) => {
        const sub = await openSelling(page);
        await page.evaluate(() => {
            const billing = document.querySelector('app-billing');
            billing.state = { ...billing.state, subscription: { plan: 'team', interval: 'month', status: 'past_due', renewsAt: '2099-01-31T12:00:00Z', endsAt: null, paidSeats: 1, nextSeats: 1 } };
            const request = window.taskStory.api.request;
            window.taskStory.api.request = (method, path, body) => path === 'billing/card' ? Promise.resolve({ transactionId: 'txn_1' }) : request(method, path, body);
        });
        const billing = sub.locator('app-billing');
        await expect(billing).toContainText('Your last payment did not go through.');
        await billing.getByRole('button', { name: 'Change Card' }).click();
        await expect.poll(() => page.evaluate(() => window.opened[0]?.transactionId)).toBe('txn_1');
    });
});
