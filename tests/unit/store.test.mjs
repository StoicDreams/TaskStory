import { test, expect, openPage } from './support/site.mjs';

// app-store holds the simulated API. Each test gets a new browser context, so a new, empty IndexedDB.
async function store(page) {
    await openPage(page, '/help/workflow');
    await page.evaluate(() => {
        document.querySelector('webui-app').appendChild(document.createElement('app-store'));
    });
    await page.waitForFunction(() => !!window.taskStory);
}

test.describe('app-store', () => {
    test('makes tags from names the way the legacy app did', async ({ page }) => {
        await store(page);
        const result = await page.evaluate(() => {
            const t = window.taskStory.tags;
            return [t.fromName('Add Content', 'solution:'), t.fromName('Home -- Content!!', 'problem:'), t.filterName('Bug'), t.fromName('   ', 'problem:'), t.fromName('...', 'problem:'), t.theme('problem:x'), t.theme('blocked')];
        });
        expect(result).toEqual(['solution:addcontent', 'problem:home-content', 'bug', '', '', 'secondary', 'danger']);
    });

    test('items need a name, get their own tag and an owner, and only the owner can change problems', async ({ page }) => {
        await store(page);
        const result = await page.evaluate(async () => {
            const ts = window.taskStory;
            const api = (m, p, b) => ts.api.request(m, p, b).catch(ex => `error ${ex.status}: ${ex.message}`);
            const out = {};
            out.noProfile = await api('POST', 'items/problem', { name: 'X' });
            const erik = await api('POST', 'profiles', { name: 'Erik' });
            out.noName = await api('POST', 'items/problem', { name: ' ' });
            out.problemTags = (await api('POST', 'items/problem', { name: 'Home Content', tags: ['problem:other', 'person:sam', 'demo'] })).tags;
            const karina = await api('POST', 'profiles', { name: 'Karina', email: 'karina@example.com' });
            await api('POST', 'subscription/change', { plan: 'team', name: 'Core' });
            await api('POST', 'billing/pay');
            await api('POST', 'subscription/seats', { name: 'Karina', email: 'karina@example.com' });
            const team = (await api('GET', 'teams'))[0];
            await api('POST', 'session', { teamId: team.id });
            const shared = await api('POST', 'items/problem', { name: 'Shared', tags: [] });
            const idea = await api('POST', 'items/solution', { name: 'Idea', problemId: shared.id });
            await api('POST', 'session', { profileId: karina.id });
            await api('POST', 'session', { teamId: team.id });
            out.karinaSees = (await api('POST', 'items/query', { type: 'problem', tags: [] })).map(i => [i.name, i.canEdit]);
            out.karinaEdits = await api('POST', 'items/problem', Object.assign({}, shared, { summary: 'mine now' }));
            out.karinaDeletes = await api('DELETE', `items/problem/${shared.id}`);
            out.karinaChooses = await api('POST', `items/solution/${idea.id}/choose`);
            out.owner = (await api('POST', `items/problem/${shared.id}/own`)).owner;
            out.afterTakingOver = (await api('POST', 'items/problem', Object.assign({}, shared, { summary: 'mine now' }))).summary;
            await api('POST', 'session', { profileId: erik.id });
            return out;
        });
        expect(result.noProfile).toBe('error 401: Create or pick a profile first.');
        expect(result.noName).toMatch(/^error 400: Please enter a name/);
        // Tags that links and owners set are never taken from what someone typed.
        expect(result.problemTags).toEqual(['problem:homecontent', 'demo', 'person:erik']);
        expect(result.karinaSees).toEqual([['Shared', false]]);
        expect(result.karinaEdits).toMatch(/^error 403: Only the owner can change this problem/);
        expect(result.karinaDeletes).toMatch(/^error 403: Only the owner can delete this problem/);
        expect(result.karinaChooses).toMatch(/^error 403: Only the owner can choose a solution for this problem/);
        expect(result.owner).toBe('person:karina');
        expect(result.afterTakingOver).toBe('mine now');
    });

    test('solutions come from a problem and tasks from a solution, and their links and tags follow a rename', async ({ page }) => {
        await store(page);
        const result = await page.evaluate(async () => {
            const ts = window.taskStory;
            const api = (m, p, b) => ts.api.request(m, p, b).catch(ex => `error ${ex.status}: ${ex.message}`);
            const out = {};
            await api('POST', 'profiles', { name: 'Erik' });
            out.loneSolution = await api('POST', 'items/solution', { name: 'Alone', tags: ['problem:slowsearch'] });
            out.loneTask = await api('POST', 'items/task', { name: 'Alone', tags: ['solution:addindex'] });
            out.feature = await api('POST', 'items/feature', { name: 'Old kind' });
            const project = await api('POST', 'items/project', { name: 'Shop' });
            const problem = await api('POST', 'items/problem', { name: 'Slow Search', projectId: project.id });
            const solution = await api('POST', 'items/solution', { name: 'Add Index', problemId: problem.id });
            const task = await api('POST', 'items/task', { name: 'Measure', solutionId: solution.id, tags: ['bug'] });
            out.statuses = [problem.status, solution.status, task.status];
            out.taskTags = task.tags.slice().sort();
            await api('POST', 'items/problem', Object.assign({}, problem, { name: 'Search Is Slow' }));
            const after = await api('GET', `items/task/${task.id}`);
            out.renamed = { problem: after.problem.name, solution: after.solution.name, tag: after.tags.includes('problem:searchisslow') };
            return out;
        });
        expect(result.loneSolution).toMatch(/^error 400: A solution belongs to a problem/);
        expect(result.loneTask).toMatch(/^error 400: A task belongs to a solution/);
        expect(result.feature).toMatch(/^error 404: Unknown item type feature/);
        expect(result.statuses).toEqual([undefined, 'concept', 'planned']);
        expect(result.taskTags).toEqual(['bug', 'problem:slowsearch', 'project:shop', 'solution:addindex']);
        expect(result.renamed).toEqual({ problem: 'Search Is Slow', solution: 'Add Index', tag: true });
    });

    test('choosing a solution plans it and cancels the other proposals', async ({ page }) => {
        await store(page);
        const result = await page.evaluate(async () => {
            const ts = window.taskStory;
            const api = (m, p, b) => ts.api.request(m, p, b).catch(ex => `error ${ex.status}: ${ex.message}`);
            await api('POST', 'profiles', { name: 'Erik' });
            const problem = await api('POST', 'items/problem', { name: 'Home' });
            const ids = [];
            for (const name of ['A', 'B', 'C']) ids.push((await api('POST', 'items/solution', { name, problemId: problem.id })).id);
            await api('POST', `items/solution/${ids[2]}/status`, { status: 'in-progress' });
            await api('POST', `items/solution/${ids[1]}/choose`);
            return {
                statuses: (await api('GET', `items/problem/${problem.id}`)).solutions.map(s => [s.name, s.status]),
                again: await api('POST', `items/solution/${ids[1]}/choose`),
                taskOnCancelled: await api('POST', 'items/task', { name: 'Late', solutionId: ids[0] }),
                problemStatus: await api('POST', `items/problem/${problem.id}/status`, { status: 'done' }),
            };
        });
        // Work already under way is left alone.
        expect(result.statuses).toEqual([['A', 'cancelled'], ['B', 'planned'], ['C', 'in-progress']]);
        expect(result.again).toBe('error 409: B is already planned.');
        expect(result.taskOnCancelled).toMatch(/^error 409: A is cancelled/);
        expect(result.problemStatus).toMatch(/^error 400: Problems have no status/);
    });

    test('a problem is published once its solutions and tasks are finished, and takes them with it', async ({ page }) => {
        await store(page);
        const result = await page.evaluate(async () => {
            const ts = window.taskStory;
            const api = (m, p, b) => ts.api.request(m, p, b).catch(ex => `error ${ex.status}: ${ex.message}`);
            await api('POST', 'profiles', { name: 'Erik' });
            const problem = await api('POST', 'items/problem', { name: 'Home' });
            const out = {};
            out.noSolutions = await api('POST', 'stories/publish', { problemId: problem.id });
            const kept = await api('POST', 'items/solution', { name: 'Kept', problemId: problem.id });
            const dropped = await api('POST', 'items/solution', { name: 'Dropped', problemId: problem.id });
            const task = await api('POST', 'items/task', { name: 'Private work', solutionId: kept.id });
            await api('POST', `items/solution/${kept.id}/choose`);
            await api('POST', `items/solution/${kept.id}/status`, { status: 'done' });
            out.left = (await api('GET', `items/problem/${problem.id}`)).story.left.map(i => i.name);
            out.tooSoon = await api('POST', 'stories/publish', { problemId: problem.id });
            await api('POST', `items/task/${task.id}/status`, { status: 'done' });
            const { story } = await api('POST', 'stories/publish', { problemId: problem.id });
            out.shipped = story.integratedSolutions.includes('Kept') && !story.integratedSolutions.includes('Dropped');
            out.dropped = story.droppedSolutions.includes('Dropped');
            out.mentionsTask = JSON.stringify(story).includes('Private work');
            out.remaining = [];
            for (const type of ['problem', 'solution', 'task', 'story']) out.remaining.push((await api('POST', 'items/query', { type, tags: [] })).length);
            return out;
        });
        expect(result.noSolutions).toMatch(/^error 409/);
        expect(result.left).toEqual(['Private work']);
        expect(result.tooSoon).toMatch(/^error 409: Finish or cancel every solution and task/);
        expect(result).toMatchObject({ shipped: true, dropped: true, mentionsTask: false, remaining: [0, 0, 0, 1] });
    });

    test('deleting a problem deletes its solutions and tasks, and deleting a project keeps its problems', async ({ page }) => {
        await store(page);
        const result = await page.evaluate(async () => {
            const ts = window.taskStory;
            const api = (m, p, b) => ts.api.request(m, p, b);
            const count = async type => (await api('POST', 'items/query', { type, tags: [] })).length;
            await api('POST', 'profiles', { name: 'Erik' });
            const project = await api('POST', 'items/project', { name: 'Shop' });
            const problem = await api('POST', 'items/problem', { name: 'Home', projectId: project.id });
            const solution = await api('POST', 'items/solution', { name: 'Fix', problemId: problem.id });
            await api('POST', 'items/task', { name: 'Work', solutionId: solution.id });
            await api('DELETE', `items/project/${project.id}`);
            const kept = await api('GET', `items/problem/${problem.id}`);
            await api('DELETE', `items/problem/${problem.id}`);
            return { project: kept.project, tags: kept.tags, left: [await count('problem'), await count('solution'), await count('task')] };
        });
        expect(result).toEqual({ project: null, tags: ['problem:home', 'person:erik'], left: [0, 0, 0] });
    });

    test('tasks stay private: a teammate only sees how many are left', async ({ page }) => {
        await store(page);
        const result = await page.evaluate(async () => {
            const ts = window.taskStory;
            const api = (m, p, b) => ts.api.request(m, p, b).catch(ex => `error ${ex.status}: ${ex.message}`);
            const erik = await api('POST', 'profiles', { name: 'Erik' });
            const karina = await api('POST', 'profiles', { name: 'Karina', email: 'karina@example.com' });
            await api('POST', 'subscription/change', { plan: 'team', name: 'Core' });
            await api('POST', 'billing/pay');
            await api('POST', 'subscription/seats', { name: 'Karina', email: 'karina@example.com' });
            const teamId = (await api('GET', 'teams'))[0].id;
            await api('POST', 'session', { teamId });
            const problem = await api('POST', 'items/problem', { name: 'Home' });
            const solution = await api('POST', 'items/solution', { name: 'Fix', problemId: problem.id });
            const task = await api('POST', 'items/task', { name: 'Secret', solutionId: solution.id });
            await api('POST', 'session', { profileId: karina.id });
            await api('POST', 'session', { teamId });
            const seen = await api('GET', `items/solution/${solution.id}`);
            const out = {
                tasks: (await api('POST', 'items/query', { type: 'task', tags: [] })).length,
                direct: await api('GET', `items/task/${task.id}`),
                mentions: JSON.stringify(seen).includes('Secret'),
                othersLeft: seen.story.othersLeft,
            };
            await api('POST', 'session', { profileId: erik.id });
            out.erik = (await api('POST', 'items/query', { type: 'task', tags: [] })).map(i => i.name);
            return out;
        });
        expect(result).toEqual({ tasks: 0, direct: 'error 404: Task not found.', mentions: false, othersLeft: 1, erik: ['Secret'] });
    });

    test('the tasks of someone who left the team stop holding up its stories, and tasks in a team never count toward a personal limit', async ({ page }) => {
        await store(page);
        const result = await page.evaluate(async () => {
            const ts = window.taskStory;
            const api = (m, p, b) => ts.api.request(m, p, b).catch(ex => `error ${ex.status}: ${ex.message}`);
            const out = {};
            const alex = await api('POST', 'profiles', { name: 'Alex' });
            const sam = await api('POST', 'profiles', { name: 'Sam', email: 'sam@example.com' });
            await api('POST', 'subscription/change', { plan: 'team', name: 'Core' });
            await api('POST', 'billing/pay');
            await api('POST', 'subscription/seats', { name: 'Sam', email: 'sam@example.com' });
            const teamId = (await api('GET', 'teams'))[0].id;
            await api('POST', 'session', { teamId });
            const problem = await api('POST', 'items/problem', { name: 'Shared' });
            const solution = await api('POST', 'items/solution', { name: 'Idea', problemId: problem.id });
            await api('POST', 'session', { profileId: sam.id, teamId });
            await api('POST', 'items/task', { name: 'Never finished', solutionId: solution.id });
            await api('POST', 'session', { profileId: alex.id });
            await api('POST', `items/solution/${solution.id}/status`, { status: 'done' });
            out.before = (await api('GET', `items/problem/${problem.id}`)).story;
            await api('DELETE', 'subscription/seats/sam%40example.com');
            out.after = (await api('GET', `items/problem/${problem.id}`)).story;
            out.published = (await api('POST', 'stories/publish', { problemId: problem.id })).story?.name;
            // Tasks in the team, then Sam's own at a limit of one.
            await api('POST', 'subscription/seats', { name: 'Sam', email: 'sam@example.com' });
            const next = await api('POST', 'items/problem', { name: 'Next' });
            const plan = await api('POST', 'items/solution', { name: 'Plan', problemId: next.id });
            await api('POST', 'session', { profileId: sam.id, teamId });
            await api('POST', 'items/task', { name: 'For the team', solutionId: plan.id });
            // Sam is still in the team, and their task there doesn't count toward their personal limit.
            ts.plans[0].tasksPerUser = 1;
            out.team = (await api('POST', 'items/task', { name: 'Another for the team', solutionId: plan.id })).name;
            await api('POST', 'session', { profileId: sam.id, teamId: '' });
            const own = await api('POST', 'items/problem', { name: 'Own' });
            const ownPlan = await api('POST', 'items/solution', { name: 'Own plan', problemId: own.id });
            out.first = (await api('POST', 'items/task', { name: 'First', solutionId: ownPlan.id })).name;
            out.second = await api('POST', 'items/task', { name: 'Second', solutionId: ownPlan.id });
            return out;
        });
        expect(result.before).toMatchObject({ ready: false, othersLeft: 1 });
        expect(result.after).toMatchObject({ ready: true, othersLeft: 0 });
        expect(result.published).toBe('Shared');
        expect(result.first).toBe('First');
        expect(result.team).toBe('Another for the team');
        expect(result.second).toMatch(/^error 403: Your Single Developer plan allows 1 tasks\./);
    });

    test('queries return items with every tag and any chosen status, in order, and sorting a filtered list keeps the rest in place', async ({ page }) => {
        await store(page);
        const result = await page.evaluate(async () => {
            const ts = window.taskStory;
            const api = (m, p, b) => ts.api.request(m, p, b);
            const names = async body => (await api('POST', 'items/query', Object.assign({ type: 'solution', tags: [] }, body))).map(i => i.name);
            await api('POST', 'profiles', { name: 'Erik' });
            const problem = await api('POST', 'items/problem', { name: 'Home' });
            const ids = {};
            for (const [name, tags] of [['A', ['x', 'y']], ['B', []], ['C', ['x']], ['D', []]]) {
                ids[name] = (await api('POST', 'items/solution', { name, tags, problemId: problem.id })).id;
            }
            await api('POST', `items/solution/${ids.B}/status`, { status: 'done' });
            await api('POST', `items/solution/${ids.D}/status`, { status: 'planned' });
            const out = { x: await names({ tags: ['x'] }), xy: await names({ tags: ['x', 'y'] }), statuses: await names({ statuses: ['done', 'planned'] }) };
            await api('POST', 'items/solution/sort', { ids: [ids.C, ids.A] });
            out.sorted = await names({});
            return out;
        });
        expect(result).toEqual({ x: ['A', 'C'], xy: ['A'], statuses: ['B', 'D'], sorted: ['C', 'B', 'A', 'D'] });
    });

    test('quick tags start with bug and blocked, and never take the tags links set', async ({ page }) => {
        await store(page);
        const result = await page.evaluate(async () => {
            const ts = window.taskStory;
            await ts.api.request('POST', 'profiles', { name: 'Erik' });
            const before = await ts.api.request('GET', 'quick-tags');
            await ts.api.request('POST', 'quick-tags', { tags: ['Bug', 'Needs Design', 'problem:x', 'bug'] });
            return [before, await ts.api.request('GET', 'quick-tags')];
        });
        expect(result).toEqual([['bug', 'blocked'], ['bug', 'needsdesign']]);
    });

    test('data saved before links existed is kept: features become problems, and loose work gets somewhere to be found', async ({ page }) => {
        await openPage(page, '/help/workflow');
        const result = await page.evaluate(async () => {
            // The version 2 database, as the site made it before.
            await new Promise((resolve, reject) => {
                const req = indexedDB.open('taskstory-poc', 2);
                req.onupgradeneeded = () => {
                    const db = req.result;
                    const profiles = db.createObjectStore('profiles', { keyPath: 'id' });
                    db.createObjectStore('subscriptions', { keyPath: 'id' });
                    const meta = db.createObjectStore('meta', { keyPath: 'key' });
                    const items = db.createObjectStore('items', { keyPath: 'id' });
                    items.createIndex('scopeType', ['scope', 'type']);
                    profiles.put({ id: 'p1', name: 'Erik', currentTeamId: '', saveMode: 'explicit', email: '' });
                    meta.put({ key: 'session', profileId: 'p1' });
                    const add = (id, type, name, tags, more = {}) => items.put(Object.assign({ id, type, name, tags, sortId: 1, created: '2026-11-01T00:00:00Z', updated: '2026-11-01T00:00:00Z', scope: type === 'task' ? 'profile:p1' : 'personal:p1' }, more));
                    add('1', 'project', 'Shop', ['project:shop', 'person:erik']);
                    add('2', 'feature', 'Saved Carts', ['feature:savedcarts', 'project:shop', 'person:erik']);
                    add('3', 'problem', 'Slow Search', ['problem:slowsearch', 'bug', 'person:erik']);
                    add('4', 'solution', 'Add Index', ['solution:addindex', 'problem:slowsearch', 'person:erik'], { isImplemented: true });
                    add('5', 'solution', 'Loose Idea', ['solution:looseidea', 'person:erik']);
                    add('6', 'task', 'Measure', ['solution:addindex'], { done: true });
                    add('7', 'task', 'Buy milk', ['home']);
                };
                req.onsuccess = () => { req.result.close(); resolve(); };
                req.onerror = () => reject(req.error);
            });
            document.querySelector('webui-app').appendChild(document.createElement('app-store'));
            while (!window.taskStory) await new Promise(resolve => requestAnimationFrame(resolve));
            const all = type => window.taskStory.api.request('POST', 'items/query', { type, tags: [] });
            return {
                problems: (await all('problem')).map(i => [i.name, i.project && i.project.name, i.canEdit]),
                solutions: (await all('solution')).map(i => [i.name, i.problem.name, i.status]),
                tasks: (await all('task')).map(i => [i.name, i.solution.name, i.status, i.tags.includes('home')]),
            };
        });
        const sorted = list => list.slice().sort((x, y) => x[0].localeCompare(y[0]));
        expect(sorted(result.problems)).toEqual([['Saved Carts', 'Shop', true], ['Slow Search', null, true], ['Unsorted Solutions', null, true], ['Unsorted Tasks', null, true]]);
        expect(sorted(result.solutions)).toEqual([['Add Index', 'Slow Search', 'done'], ['Loose Idea', 'Unsorted Solutions', 'concept'], ['Unsorted Tasks', 'Unsorted Tasks', 'planned']]);
        expect(sorted(result.tasks)).toEqual([['Buy milk', 'Unsorted Tasks', 'planned', true], ['Measure', 'Add Index', 'done', false]]);
    });

    test('the filter replaces tags with the same prefix and keeps plain tags', async ({ page }) => {
        await store(page);
        const result = await page.evaluate(() => {
            const f = window.taskStory.filter;
            f.set([]);
            f.add('problem:one');
            f.add('bug');
            f.add('problem:two');
            f.toggle('bug');
            return f.get();
        });
        expect(result).toEqual(['problem:two']);
    });
});

test.describe('app-store subscriptions', () => {
    test('a Team plan is a team: it waits for payment, its seats are members, and leaving it deletes the team data', async ({ page }) => {
        await store(page);
        const result = await page.evaluate(async () => {
            const ts = window.taskStory;
            const api = (m, p, b) => ts.api.request(m, p, b).catch(ex => `error ${ex.status}: ${ex.message}`);
            const out = {};
            const erik = await api('POST', 'profiles', { name: 'Erik', email: 'erik@example.com' });
            const karina = await api('POST', 'profiles', { name: 'Karina', email: 'karina@example.com' });
            out.free = (await api('GET', 'subscription')).currentKey;
            out.seatsOnFree = await api('POST', 'subscription/seats', { name: 'Karina', email: 'karina@example.com' });
            out.noName = await api('POST', 'subscription/change', { plan: 'team' });
            out.pending = await api('POST', 'subscription/change', { plan: 'team', name: 'Core' });
            const team = (await api('GET', 'teams'))[0];
            await api('POST', 'session', { teamId: team.id });
            out.pendingSave = await api('POST', 'items/project', { name: 'Alpha', tags: [] });
            out.paid = await api('POST', 'billing/pay');
            await api('POST', 'items/project', { name: 'Alpha', tags: [] });
            out.badSeat = await api('POST', 'subscription/seats', { name: 'Karina', email: 'nope' });
            await api('POST', 'subscription/seats', { name: 'Karina', email: 'Karina@Example.com' });
            await api('POST', 'session', { profileId: karina.id });
            await api('POST', 'session', { teamId: team.id });
            out.karinaSees = (await api('POST', 'items/query', { type: 'project', tags: [] })).map(i => i.name);
            await api('POST', 'session', { profileId: erik.id });
            out.seats = (await api('GET', 'subscription/seats')).map(s => [s.name, s.isActive, s.isRemoveable]);
            out.currentSeats = (await api('GET', 'subscription')).currentSeats;
            await api('DELETE', 'subscription/seats/karina%40example.com');
            out.seatsAfterRemoval = (await api('GET', 'subscription')).currentSeats;
            await api('POST', 'billing/renewal', { enabled: false });
            out.expired = await api('POST', 'billing/end-period');
            out.expiredSave = await api('POST', 'items/project', { name: 'Beta', tags: [] });
            await api('POST', 'billing/pay');
            await api('POST', 'subscription/change', { plan: '' });
            out.teamsAfter = await api('GET', 'teams');
            out.session = (await api('GET', 'session')).scope;
            out.status = await api('GET', 'subscription');
            return out;
        });
        expect(result.free).toBe('');
        expect(result.seatsOnFree).toBe('error 400: Seats are only available on Team plans.');
        expect(result.noName).toMatch(/^error 400: Please enter a name for your subscription/);
        expect(result.pending).toMatchObject({ currentKey: 'team', isActive: false, name: 'Core' });
        expect(result.pendingSave).toMatch(/^error 403: The Core subscription is not active/);
        expect(result.paid).toMatchObject({ currentKey: 'team', isActive: true, renewalEnabled: true });
        expect(result.badSeat).toBe('error 400: Enter a valid email address.');
        expect(result.karinaSees).toEqual(['Alpha']);
        expect(result.seats).toEqual([['Erik', true, false], ['Karina', true, true]]);
        expect(result.currentSeats).toBe(2);
        // Karina's seat was used this billing cycle, so it is still billed.
        expect(result.seatsAfterRemoval).toBe(2);
        expect(Date.parse(result.expired.currentExpiration)).toBeLessThan(Date.now());
        expect(result.expiredSave).toMatch(/^error 403: The Core subscription is not active/);
        expect(result.teamsAfter).toEqual([]);
        expect(result.session).toMatch(/^personal:/);
        expect(result.status).toMatchObject({ currentKey: '', isActive: false });
    });

    test('the free plan limits items, and a paid plan removes the limits', async ({ page }) => {
        await store(page);
        const result = await page.evaluate(async () => {
            const ts = window.taskStory;
            const api = (m, p, b) => ts.api.request(m, p, b).catch(ex => `error ${ex.status}: ${ex.message}`);
            const free = ts.plans.find(p => p.key === '');
            await api('POST', 'profiles', { name: 'Erik' });
            for (let i = 0; i < free.projects; i++) await api('POST', 'items/project', { name: `P${i}`, tags: [] });
            const out = {};
            out.overProjects = await api('POST', 'items/project', { name: 'One more', tags: [] });
            const problemId = (await api('POST', 'items/problem', { name: 'Home', tags: [] })).id;
            for (let i = 0; i < free.solutionsPerProblem; i++) await api('POST', 'items/solution', { name: `S${i}`, problemId });
            out.overSolutions = await api('POST', 'items/solution', { name: 'One more', problemId });
            const existing = (await api('POST', 'items/query', { type: 'project', tags: [] }))[0];
            out.editStillWorks = (await api('POST', 'items/project', Object.assign({}, existing, { summary: 'edit' }))).summary;
            await api('POST', 'subscription/change', { plan: 'solo-pro' });
            out.stillPending = await api('POST', 'items/project', { name: 'Pending', tags: [] });
            await api('POST', 'billing/pay');
            out.afterPaying = (await api('POST', 'items/project', { name: 'Paid', tags: [] })).name;
            out.teams = await api('GET', 'teams');
            out.free = free;
            return out;
        });
        const { free } = result;
        expect(result.overProjects).toContain(`error 403: Your Single Developer plan allows ${free.projects} projects`);
        expect(result.overSolutions).toContain(`error 403: Your Single Developer plan allows ${free.solutionsPerProblem} solutions for each problem`);
        expect(result.editStillWorks).toBe('edit');
        expect(result.stillPending).toContain(`error 403: Your Single Developer plan allows ${free.projects} projects`);
        expect(result.afterPaying).toBe('Paid');
        expect(result.teams).toEqual([]);
    });

    test('stories older than the plan keeps them are deleted', async ({ page }) => {
        await store(page);
        const result = await page.evaluate(async () => {
            const ts = window.taskStory;
            await ts.api.request('POST', 'profiles', { name: 'Erik' });
            for (const name of ['Old', 'New']) {
                const problem = await ts.api.request('POST', 'items/problem', { name });
                const solution = await ts.api.request('POST', 'items/solution', { name: `${name} fix`, problemId: problem.id });
                await ts.api.request('POST', `items/solution/${solution.id}/status`, { status: 'done' });
                await ts.api.request('POST', 'stories/publish', { problemId: problem.id });
            }
            // Age one story past the free plan's retention directly in IndexedDB.
            const days = ts.plans.find(p => p.key === '').storyRetentionDays;
            const db = await new Promise(r => { const req = indexedDB.open('taskstory-poc'); req.onsuccess = () => r(req.result); });
            const stories = await ts.api.request('POST', 'items/query', { type: 'story', tags: [] });
            const old = stories.find(s => s.name === 'Old');
            old.created = new Date(Date.now() - (days + 1) * 864e5).toISOString();
            await new Promise(r => { const tx = db.transaction('items', 'readwrite'); tx.objectStore('items').put(old); tx.oncomplete = r; });
            db.close();
            return (await ts.api.request('POST', 'items/query', { type: 'story', tags: [] })).map(s => s.name);
        });
        expect(result).toEqual(['New']);
    });
});
