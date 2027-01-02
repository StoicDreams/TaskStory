import { test, expect, openPage } from './support/site.mjs';

// Puts the data layer on a page, and the simulated API when asked for.
async function store(page, tag = 'app-store') {
    await openPage(page, '/help/workflow');
    await page.evaluate(name => { document.querySelector('webui-app').appendChild(document.createElement(name)); }, tag);
    await page.waitForFunction(() => !!window.taskStory);
}

// The simulated API, with what its tests share: people who have each chosen their name, and short ways to ask for things.
async function server(page) {
    await store(page, 'app-simulated-api');
    await page.waitForFunction(() => !!window.taskStorySimulated);
    await page.evaluate(() => {
        window.start = () => {
            const server = window.taskStorySimulated.createServer();
            const ids = {};
            /** A person, whose calls answer with "error {status}: {message}" when refused. */
            const person = (name, hasProfile = true) => {
                const id = server.addUser({ name, email: `${name}@example.com` });
                ids[name] = id;
                const api = (method, path, body) => {
                    try { return server.as(id).call(method, path, body); } catch (ex) { return `error ${ex.status}: ${ex.message}`; }
                };
                if (hasProfile) api('POST', 'profile', { name, saveMode: 'explicit' });
                const link = { problem: 'projectId', solution: 'problemId', task: 'solutionId' };
                return {
                    id, api,
                    add: (type, name, on = '', more = {}) => api('POST', `${type}/create`, Object.assign({ name, tags: [], fields: {} }, link[type] && { [link[type]]: on }, more)),
                    item: itemId => api('GET', 'item', { itemId }),
                    status: (itemId, status) => api('PATCH', 'item/status', { itemId, status }),
                    change: (item, more) => api('PATCH', 'item', Object.assign({ itemId: item.id, projectId: item.projectId || '', name: item.name, tags: item.tags, fields: {} }, more)),
                    list: (type, more) => api('POST', 'items/query', Object.assign({ type, tags: [], statuses: [] }, more)),
                };
            };
            /** Puts the owner on the Team plan with a team called Core, where they and the members work. Answers its id. */
            const team = (owner, ...members) => {
                server.setPlan(owner.id, 'team');
                const teamId = owner.api('POST', 'teams/create', { name: 'Core' })[0].id;
                members.forEach(name => { owner.api('POST', 'subscription/seat/create', { teamId, name, email: `${name}@Example.com` }); });
                return teamId;
            };
            const join = (who, teamId) => { who.api('GET', 'session'); return who.api('POST', 'session', { teamId }); };
            return { server, person, team, join };
        };
    });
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

    // MyFi, answering each request with what the test gives for it. Keeps what was sent.
    async function myfi(page, answer) {
        const sent = [];
        await page.route('https://api.myfi.ws/taskstory/**', async route => {
            const request = route.request();
            const url = new URL(request.url());
            if (request.method() !== 'OPTIONS') sent.push([request.method(), `${url.pathname}${url.search}`, request.postData() ? JSON.parse(request.postData()) : null]);
            return route.fulfill({
                headers: { 'access-control-allow-origin': new URL(page.url()).origin, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': '*' },
                contentType: 'text/plain',
                ...await answer(url.pathname),
            });
        });
        await store(page);
        return sent;
    }

    test('requests go to MyFi as it takes them: fields in the address for GET, and as JSON for the rest', async ({ page }) => {
        const sent = await myfi(page, () => ({ body: '{"id":"1"}' }));
        const result = await page.evaluate(async () => {
            const { request } = window.taskStory.myfi;
            return [await request('GET', 'item', { itemId: 'a b' }), await request('PATCH', 'item/status', { itemId: '1', status: 'done' }), await request('DELETE', 'item', { itemId: '1' })];
        });
        expect(result).toEqual([{ id: '1' }, { id: '1' }, { id: '1' }]);
        expect(sent).toEqual([
            ['GET', '/taskstory/item?itemId=a+b', null],
            ['PATCH', '/taskstory/item/status', { itemId: '1', status: 'done' }],
            ['DELETE', '/taskstory/item', { itemId: '1' }],
        ]);
    });

    test('refusals say why, and other failures say something readable', async ({ page }) => {
        const answers = {
            '/taskstory/item': { status: 404, body: 'Item not found.' }, '/taskstory/session': { status: 401, body: '' },
            '/taskstory/tags': { status: 500, body: '<html>stack trace</html>' }, '/taskstory/teams': { body: '' },
        };
        await myfi(page, path => answers[path]);
        const result = await page.evaluate(() => Promise.all(['item', 'session', 'tags', 'teams'].map(path => window.taskStory.myfi.request('GET', path).catch(ex => [ex.status, ex.message]))));
        expect(result).toEqual([
            [404, 'Item not found.'], [401, 'Your sign-in has ended. Please sign in again.'],
            [500, 'Something went wrong. Please try again.'], [502, 'Something went wrong. Please try again.'],
        ]);
    });

    test('the same list asked for twice at once is one request, and a change starts over', async ({ page }) => {
        const sent = await myfi(page, () => ({ body: '[]' }));
        await page.evaluate(async () => {
            const { request } = window.taskStory.myfi;
            const list = () => request('POST', 'items/query', { type: 'problem', tags: [], statuses: [] });
            await Promise.all([list(), list()]);
            // This one was asked for before the change, so it may be missing it.
            const before = list();
            await Promise.all([before, request('POST', 'item/own', { itemId: '1' }), list()]);
            await list();
        });
        expect(sent.map(([, path]) => path.replace('/taskstory/', '')).sort()).toEqual(['item/own', 'items/query', 'items/query', 'items/query', 'items/query']);
    });
});

test.describe('app-simulated-api', () => {
    test('needs a profile, and every field an endpoint takes', async ({ page }) => {
        await server(page);
        const result = await page.evaluate(() => {
            const { person } = window.start();
            const erik = person('Erik', false);
            const out = { session: erik.api('GET', 'session'), noProfile: erik.list('problem') };
            out.missing = erik.api('POST', 'profile', { name: 'Erik' });
            out.after = erik.api('POST', 'profile', { name: 'Erik', saveMode: 'auto' });
            return out;
        });
        expect(result.session).toEqual({ profile: null, team: null, suggestedName: 'Erik' });
        expect(result.noProfile).toBe('error 409: Choose your Task Story name first.');
        expect(result.missing).toBe('error 400: Missing saveMode.');
        expect(result.after.profile).toEqual({ name: 'Erik', saveMode: 'auto', ownerTag: 'person:erik' });
    });

    test('items need a name, get their own tag and an owner, and only the owner can change problems', async ({ page }) => {
        await server(page);
        const result = await page.evaluate(() => {
            const { person, team, join } = window.start();
            const [erik, karina] = [person('Erik'), person('Karina')];
            const out = { noName: erik.add('problem', ' '), longName: erik.add('problem', 'x'.repeat(201)) };
            out.problemTags = erik.add('problem', 'Home Content', '', { tags: ['problem:other', 'person:sam', 'demo'] }).tags;
            const teamId = team(erik, 'Karina');
            join(erik, teamId);
            const shared = erik.add('problem', 'Shared');
            const idea = erik.add('solution', 'Idea', shared.id);
            join(karina, teamId);
            out.karinaSees = karina.list('problem').map(i => [i.name, i.canEdit]);
            out.karinaEdits = karina.change(shared, { fields: { summary: 'mine now' } });
            out.karinaDeletes = karina.api('DELETE', 'item', { itemId: shared.id });
            out.karinaChooses = karina.api('POST', 'solution/choose', { solutionId: idea.id });
            out.owner = karina.api('POST', 'item/own', { itemId: shared.id }).owner;
            out.afterTakingOver = karina.change(shared, { fields: { summary: 'mine now' } }).summary;
            return out;
        });
        expect(result.noName).toMatch(/^error 400: Please enter a name/);
        expect(result.longName).toMatch(/^error 400: A name is one line of at most 200 characters/);
        // Tags that links and owners set are never taken from what someone typed.
        expect(result.problemTags).toEqual(['problem:homecontent', 'demo', 'person:erik']);
        expect(result.karinaSees).toEqual([['Shared', false]]);
        expect(result.karinaEdits).toMatch(/^error 403: Only the owner can change this problem/);
        expect(result.karinaDeletes).toMatch(/^error 403: Only the owner can delete this problem/);
        expect(result.karinaChooses).toMatch(/^error 403: Only the owner can choose a solution for this problem/);
        expect(result.owner).toBe('person:karina');
        expect(result.afterTakingOver).toBe('mine now');
    });

    test('problems and solutions keep who made them and who owned them, and an owner can give one back', async ({ page }) => {
        await server(page);
        const result = await page.evaluate(() => {
            const { person, team, join } = window.start();
            const [erik, karina] = [person('Erik'), person('Karina')];
            const teamId = team(erik, 'Karina');
            join(erik, teamId);
            join(karina, teamId);
            const shared = erik.add('problem', 'Shared');
            const idea = erik.add('solution', 'Idea', shared.id);
            const task = erik.add('task', 'Mine', idea.id);
            const out = { created: [shared.createdBy, shared.ownerHistory, shared.returnTo], nobody: erik.api('POST', 'item/return', { itemId: shared.id }) };
            karina.api('POST', 'item/own', { itemId: shared.id });
            out.karina = karina.item(shared.id);
            out.erikReturns = erik.api('POST', 'item/return', { itemId: shared.id });
            out.returned = karina.api('POST', 'item/return', { itemId: shared.id });
            out.erik = erik.item(shared.id);
            out.again = erik.api('POST', 'item/own', { itemId: shared.id }).ownerHistory.length;
            out.task = [task.createdBy, 'ownerHistory' in task, erik.api('POST', 'item/return', { itemId: task.id })];
            out.solution = [idea.createdBy, idea.ownerHistory];
            return out;
        });
        expect(result.created).toEqual(['person:erik', [], '']);
        expect(result.nobody).toBe('error 409: There is no one to return this problem to. Nobody else owned it before you, or they have left this team.');
        expect(result.karina).toMatchObject({ owner: 'person:karina', createdBy: 'person:erik', returnTo: 'person:erik', canEdit: true });
        expect(result.karina.ownerHistory).toMatchObject([{ owner: 'person:karina', from: 'person:erik', action: 'took' }]);
        expect(result.erikReturns).toBe('error 403: Only the owner can return this problem.');
        expect(result.returned).toMatchObject({ owner: 'person:erik', createdBy: 'person:erik', returnTo: '', canEdit: false });
        expect(result.erik).toMatchObject({ returnTo: 'person:karina', canEdit: true });
        expect(result.erik.ownerHistory.map(h => [h.action, h.from, h.owner])).toEqual([['returned', 'person:karina', 'person:erik'], ['took', 'person:erik', 'person:karina']]);
        expect(result.again).toBe(2);
        expect(result.task).toEqual(['', false, 'error 400: Only problems and solutions have an owner to change.']);
        expect(result.solution).toEqual(['person:erik', []]);
    });

    test('solutions come from a problem and tasks from a solution, and their links and tags follow a rename', async ({ page }) => {
        await server(page);
        const result = await page.evaluate(() => {
            const erik = window.start().person('Erik');
            const out = { loneSolution: erik.add('solution', 'Alone'), loneTask: erik.add('task', 'Alone'), feature: erik.list('feature') };
            const project = erik.add('project', 'Shop');
            const problem = erik.add('problem', 'Slow Search', project.id);
            const solution = erik.add('solution', 'Add Index', problem.id);
            const task = erik.add('task', 'Measure', solution.id, { tags: ['bug'] });
            out.statuses = [problem.status, solution.status, task.status];
            out.taskTags = task.tags.slice().sort();
            erik.change(problem, { name: 'Search Is Slow' });
            const after = erik.item(task.id);
            out.renamed = { problem: after.problem.name, solution: after.solution.name, tag: after.tags.includes('problem:searchisslow') };
            return out;
        });
        expect(result.loneSolution).toMatch(/^error 400: A solution belongs to a problem/);
        expect(result.loneTask).toMatch(/^error 400: A task belongs to a solution/);
        expect(result.feature).toMatch(/^error 400: type must be/);
        expect(result.statuses).toEqual([undefined, 'concept', 'planned']);
        expect(result.taskTags).toEqual(['bug', 'problem:slowsearch', 'project:shop', 'solution:addindex']);
        expect(result.renamed).toEqual({ problem: 'Search Is Slow', solution: 'Add Index', tag: true });
    });

    test('choosing a solution plans it and cancels the other proposals', async ({ page }) => {
        await server(page);
        const result = await page.evaluate(() => {
            const erik = window.start().person('Erik');
            const problem = erik.add('problem', 'Home');
            const ids = ['A', 'B', 'C'].map(name => erik.add('solution', name, problem.id).id);
            erik.status(ids[2], 'in-progress');
            const choose = () => erik.api('POST', 'solution/choose', { solutionId: ids[1] });
            choose();
            return {
                statuses: erik.item(problem.id).solutions.map(s => [s.name, s.status]),
                again: choose(),
                taskOnCancelled: erik.add('task', 'Late', ids[0]),
                problemStatus: erik.status(problem.id, 'done'),
            };
        });
        // Work already under way is left alone.
        expect(result.statuses).toEqual([['A', 'cancelled'], ['B', 'planned'], ['C', 'in-progress']]);
        expect(result.again).toMatch(/^error 409: This solution is no longer a concept/);
        expect(result.taskOnCancelled).toMatch(/^error 409: This solution is cancelled/);
        expect(result.problemStatus).toMatch(/^error 400: Only solutions and tasks have a status/);
    });

    test('a problem is published once its solutions and tasks are finished, and takes them with it', async ({ page }) => {
        await server(page);
        const result = await page.evaluate(() => {
            const erik = window.start().person('Erik');
            const problem = erik.add('problem', 'Home');
            const publish = () => erik.api('POST', 'story/publish', { problemId: problem.id });
            const out = { noSolutions: publish() };
            const kept = erik.add('solution', 'Kept', problem.id, { fields: { devNotes: 'Uses the cart table' } });
            erik.add('solution', 'Dropped', problem.id);
            const task = erik.add('task', 'Private work', kept.id);
            erik.api('POST', 'solution/choose', { solutionId: kept.id });
            erik.status(kept.id, 'done');
            out.left = erik.item(problem.id).story.left.map(i => i.name);
            out.tooSoon = publish();
            erik.status(task.id, 'done');
            const preview = erik.api('GET', 'story/preview', { problemId: problem.id });
            const { story } = publish();
            out.samePreview = preview.state.ready && preview.story.integratedSolutions === story.integratedSolutions;
            out.shipped = story.integratedSolutions.includes('Uses the cart table') && !story.integratedSolutions.includes('Dropped');
            out.dropped = story.droppedSolutions.includes('Dropped');
            out.mentionsTask = JSON.stringify(story).includes('Private work');
            out.remaining = ['problem', 'solution', 'task', 'story'].map(type => erik.list(type).length);
            return out;
        });
        expect(result.noSolutions).toMatch(/^error 409/);
        expect(result.left).toEqual(['Private work']);
        expect(result.tooSoon).toMatch(/^error 409: Finish or cancel every solution and task/);
        expect(result).toMatchObject({ samePreview: true, shipped: true, dropped: true, mentionsTask: false, remaining: [0, 0, 0, 1] });
    });

    test('deleting a problem deletes its solutions and tasks, and deleting a project keeps its problems', async ({ page }) => {
        await server(page);
        const result = await page.evaluate(() => {
            const erik = window.start().person('Erik');
            const project = erik.add('project', 'Shop');
            const problem = erik.add('problem', 'Home', project.id);
            erik.add('task', 'Work', erik.add('solution', 'Fix', problem.id).id);
            erik.api('DELETE', 'item', { itemId: project.id });
            const kept = erik.item(problem.id);
            erik.api('DELETE', 'item', { itemId: problem.id });
            return { project: kept.project, tags: kept.tags, left: ['problem', 'solution', 'task'].map(type => erik.list(type).length) };
        });
        expect(result).toEqual({ project: null, tags: ['problem:home', 'person:erik'], left: [0, 0, 0] });
    });

    test('tasks stay private: a teammate only sees how many are left', async ({ page }) => {
        await server(page);
        const result = await page.evaluate(() => {
            const { person, team, join } = window.start();
            const [erik, karina] = [person('Erik'), person('Karina')];
            const teamId = team(erik, 'Karina');
            join(erik, teamId);
            const solution = erik.add('solution', 'Fix', erik.add('problem', 'Home').id);
            const task = erik.add('task', 'Secret', solution.id);
            join(karina, teamId);
            const seen = karina.item(solution.id);
            return { tasks: karina.list('task').length, direct: karina.item(task.id), mentions: JSON.stringify(seen).includes('Secret'), othersLeft: seen.story.othersLeft, erik: erik.list('task').map(i => i.name) };
        });
        expect(result).toEqual({ tasks: 0, direct: 'error 404: Item not found.', mentions: false, othersLeft: 1, erik: ['Secret'] });
    });

    test('the tasks of someone who left the team stop holding up its stories, and tasks in a team never count toward a personal limit', async ({ page }) => {
        await server(page);
        const result = await page.evaluate(() => {
            const { person, team, join } = window.start();
            const [alex, sam] = [person('Alex'), person('Sam')];
            const teamId = team(alex, 'Sam');
            join(alex, teamId);
            join(sam, teamId);
            const problem = alex.add('problem', 'Shared');
            const solution = alex.add('solution', 'Idea', problem.id);
            const limit = sam.api('GET', 'plans')[0].tasksPerUser;
            for (let i = 0; i <= limit; i++) sam.add('task', `Task ${i}`, solution.id);
            alex.status(solution.id, 'done');
            const out = { limit, before: alex.item(problem.id).story };
            sam.api('POST', 'session', { teamId: '' });
            const own = sam.add('solution', 'Own plan', sam.add('problem', 'Own').id);
            for (let i = 0; i < limit; i++) out.lastOwn = sam.add('task', `Mine ${i}`, own.id).name;
            out.over = sam.add('task', 'One more', own.id);
            alex.api('DELETE', 'subscription/seat', { seatId: alex.api('GET', 'subscription/seats', { teamId: alex.api('GET', 'teams')[0].id })[1].seatId });
            out.after = alex.item(problem.id).story;
            out.published = alex.api('POST', 'story/publish', { problemId: problem.id }).story.name;
            return out;
        });
        expect(result.before).toMatchObject({ ready: false, othersLeft: result.limit + 1 });
        expect(result.after).toMatchObject({ ready: true, othersLeft: 0 });
        expect(result.published).toBe('Shared');
        expect(result.lastOwn).toBe(`Mine ${result.limit - 1}`);
        expect(result.over).toContain(`error 403: Your Single Developer plan allows ${result.limit} tasks.`);
    });

    test('queries return items with every tag and any chosen status, in order, and sorting a filtered list keeps the rest in place', async ({ page }) => {
        await server(page);
        const result = await page.evaluate(() => {
            const erik = window.start().person('Erik');
            const names = more => erik.list('solution', more).map(i => i.name);
            const problem = erik.add('problem', 'Home');
            const ids = {};
            [['A', ['x', 'y']], ['B', []], ['C', ['x']], ['D', []]].forEach(([name, tags]) => { ids[name] = erik.add('solution', name, problem.id, { tags }).id; });
            erik.status(ids.B, 'done');
            erik.status(ids.D, 'planned');
            const out = { x: names({ tags: ['x'] }), xy: names({ tags: ['x', 'y'] }), statuses: names({ statuses: ['done', 'planned'] }) };
            erik.api('POST', 'items/sort', { type: 'solution', ids: [ids.C, ids.A] });
            out.sorted = names();
            return out;
        });
        expect(result).toEqual({ x: ['A', 'C'], xy: ['A'], statuses: ['B', 'D'], sorted: ['C', 'B', 'A', 'D'] });
    });

    test('quick tags start with bug and blocked, and never take the tags links set', async ({ page }) => {
        await server(page);
        const result = await page.evaluate(() => {
            const erik = window.start().person('Erik');
            const before = erik.api('GET', 'quicktags');
            erik.api('POST', 'quicktags', { tags: ['Bug', 'Needs Design', 'problem:x', 'bug'] });
            return [before, erik.api('GET', 'quicktags')];
        });
        expect(result).toEqual([['bug', 'blocked'], ['bug', 'needsdesign']]);
    });

    test('a Team plan has teams with seats, which are read only while the plan is off', async ({ page }) => {
        await server(page);
        const result = await page.evaluate(() => {
            const { server, person, team, join } = window.start();
            const [erik, karina] = [person('Erik'), person('Karina')];
            let teamId = '';
            const seat = email => erik.api('POST', 'subscription/seat/create', { teamId, name: 'Karina', email });
            const out = { free: erik.api('GET', 'subscription').currentKey, nameOnFree: erik.api('POST', 'teams/create', { name: 'Core' }), seatOnFree: seat('karina@example.com') };
            server.setPlan(erik.id, 'team');
            out.noTeam = seat('karina@example.com');
            teamId = team(erik);
            out.badSeat = seat('nope');
            out.seats = seat('Karina@Example.com').map(s => [s.name, s.email, s.isActive, s.isRemoveable, s.hasJoined]);
            out.notYet = karina.api('POST', 'session', { teamId });
            join(erik, teamId);
            erik.add('project', 'Alpha');
            out.karina = join(karina, teamId).team;
            out.karinaSees = karina.list('project').map(i => i.name);
            out.used = erik.api('GET', 'subscription').currentSeats;
            server.setPlan(erik.id, 'team', '2020-01-01T00:00:00Z');
            out.lapsed = erik.add('project', 'Beta');
            out.stillThere = erik.list('project').map(i => i.name);
            server.setPlan(erik.id, 'team');
            out.renewed = erik.add('project', 'Beta').name;
            return out;
        });
        expect(result.free).toBe('');
        expect(result.nameOnFree).toBe('error 403: A team needs a Team plan.');
        expect(result.seatOnFree).toBe('error 403: Seats are only available on Team plans.');
        expect(result.noTeam).toBe('error 404: Team not found.');
        expect(result.badSeat).toBe('error 400: An email is required.');
        expect(result.seats).toEqual([['Erik', '', false, false, true], ['Karina', 'k***@e***.com', false, true, false]]);
        expect(result.notYet).toBe('error 403: You are not a member of that team.');
        expect(result.karina).toMatchObject({ name: 'Core', isOwner: false, ownerName: 'Erik', members: 2, active: true, transferTo: '', offeredToMe: false });
        expect(result.karinaSees).toEqual(['Alpha']);
        // Karina. Erik, the owner, isn't counted.
        expect(result.used).toBe(1);
        expect(result.lapsed).toMatch(/^error 403: This team's subscription is not active/);
        expect(result.stillThere).toEqual(['Alpha']);
        expect(result.renewed).toBe('Beta');
    });

    test('one Team plan bills each person once across its teams, to whoever owned a team when it was used', async ({ page }) => {
        await server(page);
        const result = await page.evaluate(() => {
            const { server, person, team, join } = window.start();
            const [alex, sam, kim] = [person('Alex'), person('Sam'), person('Kim')];
            const first = team(alex, 'Sam');
            const second = alex.api('POST', 'teams/create', { name: 'Beta' }).find(t => t.name === 'Beta').id;
            alex.api('POST', 'subscription/seat/create', { teamId: second, name: 'Sam', email: 'sam@example.com' });
            const out = { dupe: alex.api('POST', 'subscription/seat/create', { teamId: first, name: 'Sam again', email: 'SAM@example.com' }) };
            join(alex, first);
            join(sam, first);
            join(sam, second);
            out.used = alex.api('GET', 'subscription').currentSeats;
            // Kim takes the second team over, and uses it.
            alex.api('POST', 'subscription/seat/create', { teamId: second, name: 'Kim', email: 'kim@example.com' });
            join(kim, second);
            const kimSeat = alex.api('GET', 'subscription/seats', { teamId: second }).find(s => s.name === 'Kim').seatId;
            alex.api('POST', 'teams/transfer', { teamId: second, seatId: kimSeat });
            server.setPlan(kim.id, 'team');
            out.accepted = kim.api('POST', 'teams/accept', { teamId: second }).find(t => t.id === second);
            // Alex keeps a seat with no address, which still finds their account.
            out.alexAgain = kim.api('POST', 'subscription/seat/create', { teamId: second, name: 'Alex', email: 'alex@example.com' });
            join(sam, second);
            join(alex, second);
            out.kimUsed = kim.api('GET', 'subscription').currentSeats;
            out.alexStill = alex.api('GET', 'subscription').currentSeats;
            // A deleted team's use is still billed.
            kim.api('DELETE', 'team', { teamId: second });
            out.kimAfter = kim.api('GET', 'subscription').currentSeats;
            server.sellPlans();
            out.kimBilled = kim.api('POST', 'billing/checkout', { plan: 'team', interval: 'month' }).quantity;
            return out;
        });
        expect(result.dupe).toBe('error 409: That email already has a seat.');
        // Sam. Alex, the owner, isn't counted.
        expect(result.used).toBe(1);
        expect(result.accepted).toMatchObject({ isOwner: true, transferTo: '', offeredToMe: false });
        expect(result.alexAgain).toBe('error 409: That email already has a seat.');
        // Sam and Alex, since Kim took it over. Kim's own use was before, when it was Alex's.
        expect(result.kimUsed).toBe(2);
        expect(result.alexStill).toBe(2);
        // With no team left, the month is still billed for its use.
        expect(result.kimAfter).toBe(2);
        expect(result.kimBilled).toBe(2);
    });

    test('a Team plan is billed for each teammate besides its owner, and with none at the Single Developer Pro price', async ({ page }) => {
        await server(page);
        const result = await page.evaluate(() => {
            const { server, person, team, join } = window.start();
            const [alex, sam] = [person('Alex'), person('Sam')];
            server.sellPlans();
            const out = { alone: alex.api('POST', 'billing/checkout', { plan: 'team', interval: 'month' }) };
            const teamId = team(alex, 'Sam');
            join(alex, teamId);
            out.ownerOnly = alex.api('POST', 'billing/checkout', { plan: 'team', interval: 'month' });
            join(sam, teamId);
            out.withSam = alex.api('POST', 'billing/checkout', { plan: 'team', interval: 'month' });
            out.yearWithSam = alex.api('POST', 'billing/checkout', { plan: 'team', interval: 'year' });
            server.pay(out.withSam.customData.myfi_checkout);
            server.endTrial(alex.id);
            out.solo = alex.api('POST', 'billing/change/preview', { plan: 'solo-pro', interval: 'month' });
            return out;
        });
        expect(result.alone).toMatchObject({ priceId: 'pri_team_month_owner', quantity: 1 });
        // Alex's own use of the team never counts.
        expect(result.ownerOnly).toMatchObject({ priceId: 'pri_team_month_owner', quantity: 1 });
        // One teammate is one seat, $7, not $7 on top of Single Developer Pro's $4.
        expect(result.withSam).toMatchObject({ priceId: 'pri_team_month', quantity: 1 });
        expect(result.yearWithSam).toMatchObject({ priceId: 'pri_team_year', quantity: 1 });
        expect(result.solo.nextTotal).toBe('400');
    });

    test('taking over a team on a yearly plan needs the seats it adds and their price as quoted, then charges for them', async ({ page }) => {
        await server(page);
        const result = await page.evaluate(() => {
            const { server, person, team, join } = window.start();
            const [alex, sam, kim] = [person('Alex'), person('Sam'), person('Kim')];
            const teamId = team(alex, 'Sam', 'Kim');
            join(sam, teamId);
            join(kim, teamId);
            server.sellPlans();
            server.pay(kim.api('POST', 'billing/checkout', { plan: 'team', interval: 'year' }).customData.myfi_checkout);
            server.endTrial(kim.id);
            const kimSeat = alex.api('GET', 'subscription/seats', { teamId }).find(s => s.name === 'Kim').seatId;
            alex.api('POST', 'teams/transfer', { teamId, seatId: kimSeat });
            const out = { quote: kim.api('GET', 'teams/accept', { teamId }), paidBefore: kim.api('GET', 'billing').subscription.paidSeats };
            out.unquoted = kim.api('POST', 'teams/accept', { teamId });
            // The owner adds someone while Kim looks at the quote.
            alex.api('POST', 'subscription/seat/create', { teamId, name: 'Lee', email: 'lee@example.com' });
            out.stale = kim.api('POST', 'teams/accept', { teamId, seats: `${out.quote.seatsAdded}`, seatPrice: `${out.quote.seatPrice}` });
            out.wrongPrice = kim.api('POST', 'teams/accept', { teamId, seats: '3', seatPrice: '1' });
            out.unchanged = kim.api('GET', 'teams')[0];
            const quote = kim.api('GET', 'teams/accept', { teamId });
            out.requote = quote.seatsAdded;
            out.accepted = kim.api('POST', 'teams/accept', { teamId, seats: `${quote.seatsAdded}`, seatPrice: `${quote.seatPrice}` })[0];
            out.seats = kim.api('GET', 'subscription/seats', { teamId }).map(s => s.name);
            out.paidAfter = kim.api('GET', 'billing').subscription.paidSeats;
            return out;
        });
        expect(result.quote).toMatchObject({ seatsAdded: 2, seatPrice: 70 });
        // Kim had no teammates, so the plan moves from its owner-only price, and what is left of that comes off.
        expect(result.quote.charge).toBeGreaterThan(0);
        expect(result.quote.charge).toBeLessThanOrEqual(100);
        expect(result.paidBefore).toBe(0);
        expect(result.unquoted).toMatch(/^error 409: Taking over this team now adds 2 seats to your yearly plan/);
        expect(result.stale).toMatch(/^error 409: Taking over this team now adds 3 seats/);
        expect(result.wrongPrice).toMatch(/^error 409: /);
        expect(result.unchanged).toMatchObject({ isOwner: false, offeredToMe: true });
        expect(result.requote).toBe(3);
        expect(result.accepted).toMatchObject({ isOwner: true, offeredToMe: false });
        expect(result.seats).toEqual(['Kim', 'Sam', 'Lee', 'Alex']);
        expect(result.paidAfter).toBe(3);
    });

    test('the free plan limits new items, and a paid plan removes the limits', async ({ page }) => {
        await server(page);
        const result = await page.evaluate(() => {
            const { server, person } = window.start();
            const erik = person('Erik');
            const [free] = erik.api('GET', 'plans');
            for (let i = 0; i < free.projects; i++) erik.add('project', `P${i}`);
            const out = { free, overProjects: erik.add('project', 'One more') };
            const problem = erik.add('problem', 'Home');
            for (let i = 0; i < free.solutionsPerProblem; i++) erik.add('solution', `S${i}`, problem.id);
            out.overSolutions = erik.add('solution', 'One more', problem.id);
            out.editStillWorks = erik.change(erik.list('project')[0], { fields: { summary: 'edit' } }).summary;
            server.setPlan(erik.id, 'solo-pro');
            out.afterPaying = erik.add('project', 'Paid').name;
            return out;
        });
        const { free } = result;
        expect(result.overProjects).toContain(`error 403: Your Single Developer plan allows ${free.projects} projects`);
        expect(result.overSolutions).toContain(`error 403: Your Single Developer plan allows ${free.solutionsPerProblem} solutions for each problem`);
        expect(result.editStillWorks).toBe('edit');
        expect(result.afterPaying).toBe('Paid');
    });

    test('a plan hides the stories older than it keeps, and one that keeps them longer shows them again', async ({ page }) => {
        await server(page);
        const result = await page.evaluate(() => {
            const { server, person } = window.start();
            const erik = person('Erik');
            const publish = name => {
                const problem = erik.add('problem', name);
                erik.status(erik.add('solution', `${name} fix`, problem.id).id, 'done');
                erik.api('POST', 'story/publish', { problemId: problem.id });
            };
            const now = Date.now();
            const RealDate = Date;
            const days = erik.api('GET', 'plans')[0].storyRetentionDays;
            // Publishes one story as if it were a day longer ago than the free plan shows.
            window.Date = class extends RealDate { constructor(...args) { super(...(args.length ? args : [now - (days + 1) * 864e5])); } };
            publish('Old');
            window.Date = RealDate;
            publish('New');
            const names = () => erik.list('story').map(i => i.name);
            const out = [names()];
            server.setPlan(erik.id, 'solo-pro');
            out.push(names());
            return out;
        });
        expect(result).toEqual([['New'], ['Old', 'New']]);
    });
});

test.describe('Item text', () => {
    test('fenced code keeps its lines, indents, and symbols, and can\'t add elements', async ({ page }) => {
        await store(page);
        const result = await page.evaluate(() => {
            const show = text => {
                const div = document.createElement('div');
                div.innerHTML = window.taskStory.renderMarkdown(text);
                return { code: Array.from(div.querySelectorAll('pre>code')).map(el => el.textContent), text: div.textContent, others: div.querySelectorAll('webui-code,img,script').length };
            };
            return [
                show('Before\n\n```js\nif (a < b) {\n    run("&");\n}\n```\n\nAfter'),
                show('```\n<img src=x onerror=alert(1)>\n<app-login></app-login>\n```'),
            ];
        });
        expect(result[0].code).toEqual(['if (a < b) {\n    run("&");\n}']);
        expect(result[0].text).toContain('Before');
        expect(result[0].text).toContain('After');
        expect(result[1].code).toEqual(['<img src=x onerror=alert(1)>\n<app-login></app-login>']);
        expect(result.map(r => r.others)).toEqual([0, 0]);
    });
});
