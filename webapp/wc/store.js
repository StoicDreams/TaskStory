/* Task Story data layer for the POC.
 * Defines window.taskStory: a simulated API, the item types, the workflow's rules, tag rules, and the shared tag filter.
 * Each api.request route is written the way the real MyFi endpoint will be, so replacing the app's request() with
 * webui.fetchApi is the only change needed once the endpoints exist. Nothing here is secure: the real API must enforce
 * the same rules.
 *
 * The same API runs on two stores: IndexedDB for the app, and this page's memory for Demo mode (useDemo). Demo mode keeps
 * using the simulated API after the app moves to MyFi, so it never sends a request and never saves anything.
 *
 * How items are linked: a solution is made from a problem, and a task from a solution. The API keeps those links, the
 * project, and the owner by id, and writes the tags that show them (problem:, solution:, project:, person:) itself, so
 * they follow every rename. People only type the other tags.
 */
"use strict"
{
    const DB_NAME = 'taskstory-poc';
    const DB_VERSION = 3;
    const DAY = 864e5;
    const PERIOD_DAYS = 30;
    const LATENCY = 40;
    const TAG_MAX = 30;
    const NAME_MAX = 50;
    const DEFAULT_QUICK_TAGS = ['bug', 'blocked'];

    const whFields = (subject, prompts) => [
        { key: 'summary', label: 'Summary', prompt: prompts.summary },
        { key: 'who', label: 'Who', prompt: prompts.who },
        { key: 'what', label: 'What', prompt: prompts.what },
        { key: 'where', label: 'Where', prompt: prompts.where },
        { key: 'when', label: 'When', prompt: prompts.when },
        { key: 'why', label: 'Why', prompt: prompts.why },
        { key: 'how', label: 'How', prompt: prompts.how },
    ];

    // Statuses, in the order work moves through them. Only solutions and tasks have one: a problem's is its solutions'.
    const statuses = [
        { key: 'concept', label: 'Concept', theme: 'secondary' },
        { key: 'planned', label: 'Planned', theme: 'info' },
        { key: 'in-progress', label: 'In Progress', theme: 'primary' },
        { key: 'qa-ready', label: 'QA Ready', theme: 'warning' },
        { key: 'in-review', label: 'In Review', theme: 'warning' },
        { key: 'done', label: 'Done', theme: 'success' },
        { key: 'cancelled', label: 'Cancelled', theme: 'tertiary' },
    ];
    const statusOf = key => statuses.find(s => s.key === key);
    const isFinished = key => key === 'done' || key === 'cancelled';
    const solutionStatuses = statuses.map(s => s.key);
    // A task is work already decided on, so it is never a concept.
    const taskStatuses = solutionStatuses.filter(key => key !== 'concept');

    const types = {
        problem: {
            key: 'problem', label: 'Problem', plural: 'Problems', icon: 'bullseye', prefix: 'problem:', shared: true, ownerOnly: true,
            fields: whFields('problem', {
                summary: 'Summarize the problem: something people struggle with, or a feature or goal the project should reach. Describe it from the user\'s side, never as the fix.',
                who: 'Who is having this problem?',
                what: 'What is the problem?',
                where: 'Where is this problem occurring?',
                when: 'When does this problem occur?',
                why: 'Why is this a problem?',
                how: 'How can this problem be replicated?',
            })
        },
        solution: {
            key: 'solution', label: 'Solution', plural: 'Solutions', icon: 'lightbulb', prefix: 'solution:', shared: true, ownerOnly: true, parent: 'problem',
            statuses: solutionStatuses, firstStatus: 'concept',
            fields: [
                { key: 'summary', label: 'Summary', prompt: 'Summarize your findings and progress here as you work through the solution.' },
                { key: 'investigation', label: 'Investigation', prompt: 'Use this space to provide notes and findings from any investigations into this solution.' },
                { key: 'testing', label: 'Testing', prompt: 'Document notes and results on any prototyping, testing, and benchmarking performed here.' },
                { key: 'devNotes', label: 'Notes', heading: 'Development Notes', prompt: 'Use this space to detail any developer specific notes.' },
            ]
        },
        task: {
            key: 'task', label: 'Task', plural: 'Tasks', icon: 'clipboard-check', prefix: '', shared: false, parent: 'solution',
            statuses: taskStatuses, firstStatus: 'planned',
            fields: [{ key: 'details', label: 'Details', prompt: 'Tasks are only visible to you, so write as little or as much as you need.' }]
        },
        project: {
            key: 'project', label: 'Project', plural: 'Projects', icon: 'folder', prefix: 'project:', shared: true,
            fields: whFields('project', {
                summary: 'Summarize project details here. Flesh out more details in the Who, What, Where, When, Why and How tabs.',
                who: 'Who will benefit from this project?',
                what: 'What is this project? What is the product it represents?',
                where: 'Where is the product used?',
                when: 'When is the product used? When is it needed?',
                why: 'Why is there a need for this project? Why will people use this product?',
                how: 'How will users discover the product? How will it be used?',
            })
        },
        story: {
            key: 'story', label: 'Story', plural: 'Stories', icon: 'book-open', prefix: '', shared: true, readOnly: true,
            fields: [
                { key: 'problem', label: 'Problem', prompt: '' },
                { key: 'integratedSolutions', label: 'Shipped Solutions', prompt: '' },
                { key: 'droppedSolutions', label: 'Dropped Solutions', prompt: '' },
            ]
        },
    };

    // The prefixes the API writes itself, from an item's name, its links, and its owner.
    const autoPrefixes = ['project:', 'problem:', 'solution:', 'person:'];

    // Subscription plans, shaped like the legacy SubscriptionPlan. 0 means no limit. The legacy values lived in the old
    // API's database, so these are placeholders until Erik sets the real plans. The free plan has the empty key, as before.
    const plans = [
        {
            key: '', name: 'Single Developer', monthlyCharge: 0, monthlyChargePerUser: 0, status: 'Preview',
            description: 'For one developer trying Task Story.',
            teamSize: 1, projects: 3, stories: 0, problems: 50, solutionsPerProblem: 5, tasksPerUser: 50, storyRetentionDays: 90,
        },
        {
            key: 'solo-pro', name: 'Single Developer Pro', monthlyCharge: 2.99, monthlyChargePerUser: 0, status: 'Preview',
            description: 'For one developer, with no item limits.',
            teamSize: 1, projects: 0, stories: 0, problems: 0, solutionsPerProblem: 0, tasksPerUser: 0, storyRetentionDays: 365,
        },
        {
            key: 'team', name: 'Team', monthlyCharge: 0, monthlyChargePerUser: 4.99, status: 'Preview',
            description: 'For teams sharing projects, problems, and stories. Billed for each seat used in the month.',
            teamSize: 0, projects: 0, stories: 0, problems: 0, solutionsPerProblem: 0, tasksPerUser: 0, storyRetentionDays: 365,
        },
    ];
    const isTeamPlan = plan => !!plan && plan.monthlyChargePerUser > 0;
    const planByKey = key => plans.find(p => p.key === (key || ''));
    // From the legacy Subscription page: a higher per-user charge, then a higher monthly charge, is an upgrade.
    function isUpgrade(from, to) {
        if (!to || !to.key) return false;
        if (to.monthlyChargePerUser !== from.monthlyChargePerUser) return to.monthlyChargePerUser > from.monthlyChargePerUser;
        return to.monthlyCharge > from.monthlyCharge;
    }

    // Tag rules from the legacy TaggedItemValidation: keep letters and digits, keep : - _ . unless repeated, drop the rest.
    const tags = {
        max: TAG_MAX,
        filterName(name) {
            let tag = '';
            let last = '-';
            for (const c of `${name || ''}`) {
                if (/[\p{L}\p{N}]/u.test(c)) {
                    tag += c;
                    last = c;
                    continue;
                }
                if (c === last) continue;
                if (':-_.'.includes(c)) {
                    tag += c;
                    last = c;
                }
            }
            return tag.toLowerCase().substring(0, TAG_MAX);
        },
        fromName(name, prefix) {
            const tag = tags.filterName(name);
            // Marks a tag can hold, such as the dots in "...", are not enough to name something.
            if (!/[\p{L}\p{N}]/u.test(tag)) return '';
            return tags.filterName(`${prefix || ''}${tag}`);
        },
        prefixOf(tag) {
            const i = `${tag}`.indexOf(':');
            return i === -1 ? '' : tag.substring(0, i + 1);
        },
        theme(tag) {
            if (tag.startsWith('project:')) return 'primary';
            if (tag.startsWith('team:')) return 'warning';
            if (tag.startsWith('problem:')) return 'secondary';
            if (tag.startsWith('solution:')) return 'tertiary';
            if (tag.startsWith('blocked') || tag.startsWith('bug')) return 'danger';
            if (tag.startsWith('person:')) return 'success';
            return 'shade';
        },
        // Tags the API writes itself, so people never add or remove them.
        isAuto(tag) {
            return autoPrefixes.includes(tags.prefixOf(tag));
        },
        owner(list) {
            return (list || []).find(t => t.startsWith('person:')) || '';
        },
    };

    const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));

    // Stores ---------------------------------------------------------------------
    // Version 3: features became problems, links and owners are kept by id, and solutions and tasks have a status.
    // Every solution and task belongs to something now, so ones that did not get an "Unsorted" parent to be found under.
    function migrate(oldItems, profiles) {
        const items = clone(oldItems);
        const own = item => tags.fromName(item.name, types[item.type].prefix);
        items.forEach(item => {
            if (item.type === 'feature') item.type = 'problem';
            item.tags = (item.tags || []).map(tag => tag.replace(/^feature:/, 'problem:'));
        });
        const old = new Map(items.map(item => [item.id, item.tags]));
        const find = (scope, type, list) => items.find(i => i.scope === scope && i.type === type && list.includes(own(i)));
        const holder = (scope, type, name, parentId, like) => {
            let found = items.find(i => i.unsorted && i.scope === scope && i.type === type && i.name === name && (i.parentId || '') === (parentId || ''));
            if (!found) {
                found = { id: webui.uuid(), type, name, scope, tags: [], created: like.created, updated: like.updated, sortId: 9999, ownerId: like.ownerId || '', ownerTag: like.ownerTag || '', unsorted: true };
                types[type].fields.forEach(f => { found[f.key] = ''; });
                found.summary = 'Made when Task Story was updated, to hold work that did not belong to anything.';
                if (parentId) found.parentId = parentId;
                if (type === 'solution') found.status = 'planned';
                items.push(found);
                old.set(found.id, []);
            }
            return found;
        };
        items.slice().filter(i => i.type !== 'story').forEach(item => {
            const person = item.type === 'task' ? '' : tags.owner(item.tags);
            const profile = profiles.find(p => tags.fromName(p.name, 'person:') === person);
            item.ownerId = profile ? profile.id : '';
            item.ownerTag = person;
            item.tags = item.tags.filter(tag => !tags.isAuto(tag));
        });
        items.slice().forEach(item => {
            const list = old.get(item.id);
            if (item.type === 'problem' && !item.unsorted) {
                const project = find(item.scope, 'project', list);
                item.projectId = project ? project.id : '';
            } else if (item.type === 'solution' && !item.unsorted) {
                item.parentId = (find(item.scope, 'problem', list) || holder(item.scope, 'problem', 'Unsorted Solutions', '', item)).id;
                item.status = item.isImplemented ? 'done' : 'concept';
                delete item.isImplemented;
            }
        });
        items.slice().filter(i => i.type === 'task').forEach(item => {
            const list = old.get(item.id);
            const profileId = item.scope.replace(/^profile:/, '');
            const personal = `personal:${profileId}`;
            // A task's own space first, then any team's with the solution or problem it names.
            const spaces = [personal, ...new Set(items.filter(i => i.scope.startsWith('team:')).map(i => i.scope))];
            const first = type => spaces.map(scope => find(scope, type, list)).find(Boolean);
            let solution = first('solution');
            if (!solution) {
                const like = { created: item.created, updated: item.updated, ownerId: profileId };
                const problem = first('problem') || holder(personal, 'problem', 'Unsorted Tasks', '', like);
                solution = holder(problem.scope, 'solution', 'Unsorted Tasks', problem.id, like);
            }
            item.parentId = solution.id;
            item.space = solution.scope;
            item.status = item.done ? 'done' : 'planned';
            delete item.done;
        });
        items.forEach(item => { delete item.unsorted; });
        return items;
    }

    /** The app's store: this browser's IndexedDB. */
    function browserStore() {
        let dbPromise = null;
        function openDb() {
            if (dbPromise) return dbPromise;
            dbPromise = new Promise((resolve, reject) => {
                const req = indexedDB.open(DB_NAME, DB_VERSION);
                req.onupgradeneeded = ev => {
                    const db = req.result;
                    if (!db.objectStoreNames.contains('profiles')) db.createObjectStore('profiles', { keyPath: 'id' });
                    // Version 2: teams come from Team subscriptions, as in the legacy app, instead of being created freely.
                    if (db.objectStoreNames.contains('teams')) db.deleteObjectStore('teams');
                    if (!db.objectStoreNames.contains('subscriptions')) db.createObjectStore('subscriptions', { keyPath: 'id' });
                    if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
                    if (!db.objectStoreNames.contains('items')) {
                        const items = db.createObjectStore('items', { keyPath: 'id' });
                        items.createIndex('scopeType', ['scope', 'type']);
                    } else if (ev.oldVersion < 3) {
                        const items = req.transaction.objectStore('items');
                        const profiles = req.transaction.objectStore('profiles').getAll();
                        profiles.onsuccess = () => {
                            const all = items.getAll();
                            all.onsuccess = () => migrate(all.result, profiles.result).forEach(item => items.put(item));
                        };
                    }
                };
                req.onsuccess = () => {
                    // Let another tab with a newer version upgrade, rather than holding it up.
                    req.result.onversionchange = () => { req.result.close(); dbPromise = null; };
                    resolve(req.result);
                };
                req.onblocked = () => { dbPromise = null; reject(new Error('Task Story was updated. Close its other tabs, then reload this page.')); };
                req.onerror = () => { dbPromise = null; reject(req.error); };
            });
            return dbPromise;
        }
        function done(req) {
            return new Promise((resolve, reject) => {
                req.onsuccess = () => resolve(req.result);
                req.onerror = () => reject(req.error);
            });
        }
        async function store(name, mode = 'readonly') {
            const db = await openDb();
            return db.transaction(name, mode).objectStore(name);
        }
        return {
            async all(name) { return done((await store(name)).getAll()); },
            async get(name, key) { return done((await store(name)).get(key)); },
            async put(name, value) { return done((await store(name, 'readwrite')).put(value)); },
            async del(name, key) { return done((await store(name, 'readwrite')).delete(key)); },
            async byScope(scope, type) {
                const s = await store('items');
                return done(s.index('scopeType').getAll([scope, type]));
            },
            async putMany(name, values) {
                const database = await openDb();
                const tx = database.transaction(name, 'readwrite');
                const s = tx.objectStore(name);
                values.forEach(v => s.put(v));
                return new Promise((resolve, reject) => {
                    tx.oncomplete = () => resolve();
                    tx.onerror = () => reject(tx.error);
                });
            },
        };
    }

    /** Demo mode's store: this page's memory, gone when the page is closed or reloaded. */
    function memoryStore() {
        const stores = {};
        const named = name => stores[name] ??= new Map();
        const put = (name, value) => { named(name).set(name === 'meta' ? value.key : value.id, clone(value)); };
        return {
            async all(name) { return clone(Array.from(named(name).values())); },
            async get(name, key) { return clone(named(name).get(key)); },
            async put(name, value) { put(name, value); },
            async del(name, key) { named(name).delete(key); },
            async byScope(scope, type) { return clone(Array.from(named('items').values()).filter(i => i.scope === scope && i.type === type)); },
            async putMany(name, values) { values.forEach(value => put(name, value)); },
        };
    }

    // Simulated API ------------------------------------------------------------
    class ApiError extends Error {
        constructor(status, message) { super(message); this.status = status; }
    }
    const fail = (status, message) => { throw new ApiError(status, message); };
    const personTag = profile => tags.fromName(profile.name, 'person:');

    /** The simulated API on one store. */
    function createApi(db) {
        // Subscriptions -------------------------------------------------------------
        // One subscription per profile, as in the legacy app. A Team plan subscription is a team: its name is the team name,
        // and its seats (name and email) are the members. A profile joins when its email matches a seat.
        const now = () => Date.now();
        const lower = v => `${v || ''}`.trim().toLowerCase();
        const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        async function subscriptionOf(profileId) {
            return (await db.all('subscriptions')).find(s => s.ownerId === profileId) || null;
        }
        function blankStatus() {
            return { id: '', name: '', isActive: false, subscriptionId: '', currentKey: '', currentExpiration: '', renewalEnabled: false, currentSeats: 0 };
        }
        // The plan in effect: the free plan with no paid subscription, the paid plan while paid and not expired, otherwise none.
        function planInEffect(sub) {
            if (!sub || !sub.currentKey) return plans[0];
            if (!sub.isActive || !sub.currentExpiration || Date.parse(sub.currentExpiration) <= now()) return null;
            return planByKey(sub.currentKey) || null;
        }
        function periodStart(sub) {
            return sub.currentExpiration ? Date.parse(sub.currentExpiration) - PERIOD_DAYS * DAY : 0;
        }
        // The ids of the profiles that used a seat this billing cycle, those whose seat was removed since included. This is
        // what a Team plan is billed for.
        function seatsUsed(sub) {
            const start = periodStart(sub);
            if (!(start > 0)) return [];
            return Object.entries(sub.activity || {}).filter(([, at]) => Date.parse(at) >= start).map(([id]) => id);
        }
        function seatsOf(sub, profiles) {
            const owner = profiles.find(p => p.id === sub.ownerId);
            const used = new Set(seatsUsed(sub));
            const active = profile => !!profile && used.has(profile.id);
            const ownerSeat = { name: owner ? owner.name : 'Owner', email: owner ? owner.email || '' : '', isRemoveable: false, isActive: active(owner) };
            return [ownerSeat].concat((sub.seats || []).map(seat => {
                const profile = profiles.find(p => p.email && lower(p.email) === lower(seat.email));
                return { name: seat.name, email: seat.email, isRemoveable: true, isActive: active(profile) };
            }));
        }
        function subscriptionStatus(sub, profiles) {
            if (!sub) return blankStatus();
            const status = {
                id: sub.id, name: sub.name || '', isActive: !!sub.isActive, subscriptionId: sub.subscriptionId || '',
                currentKey: sub.currentKey || '', currentExpiration: sub.currentExpiration || '', renewalEnabled: !!sub.renewalEnabled, currentSeats: 0,
            };
            if (isTeamPlan(planByKey(sub.currentKey))) status.currentSeats = seatsUsed(sub).length;
            return status;
        }
        function teamOf(sub, profiles) {
            if (!sub || !isTeamPlan(planByKey(sub.currentKey))) return null;
            const emails = new Set((sub.seats || []).map(seat => lower(seat.email)));
            const members = [sub.ownerId].concat(profiles.filter(p => p.id !== sub.ownerId && p.email && emails.has(lower(p.email))).map(p => p.id));
            return { id: sub.id, name: sub.name || 'Unnamed team', ownerId: sub.ownerId, members, planKey: sub.currentKey, active: !!planInEffect(sub) };
        }
        async function teamsFor(profile) {
            const profiles = await db.all('profiles');
            return (await db.all('subscriptions')).map(sub => teamOf(sub, profiles))
                .filter(team => team && team.members.includes(profile.id))
                .sort((a, b) => a.name.localeCompare(b.name));
        }
        async function deleteTeamData(sub) {
            // Members' private tasks go too, since the solutions they belong to are gone.
            const scope = `team:${sub.id}`;
            for (const item of await db.all('items')) {
                if (item.scope === scope || item.space === scope) await db.del('items', item.id);
            }
            for (const p of await db.all('profiles')) {
                if (p.currentTeamId === sub.id) { p.currentTeamId = ''; await db.put('profiles', p); }
            }
        }
        // Called when a plan goes into effect. Leaving a Team plan deletes the team's data, as the legacy page warned.
        async function planTookEffect(sub, previousKey) {
            if (isTeamPlan(planByKey(previousKey)) && !isTeamPlan(planByKey(sub.currentKey))) {
                await deleteTeamData(sub);
                sub.seats = [];
                sub.activity = {};
            }
        }
        async function requireSubscription(profile) {
            const sub = await subscriptionOf(profile.id);
            if (!sub || !sub.currentKey) fail(400, 'You are on the free Single Developer plan, so there is no subscription to change.');
            return sub;
        }

        async function getSession() {
            const meta = await db.get('meta', 'session');
            const profileId = meta ? meta.profileId : '';
            const profile = profileId ? await db.get('profiles', profileId) : null;
            if (!profile) return { profile: null, team: null, scope: '' };
            const team = profile.currentTeamId ? (await teamsFor(profile)).find(t => t.id === profile.currentTeamId) || null : null;
            return { profile, team, scope: team ? `team:${team.id}` : `personal:${profile.id}` };
        }
        // Seats are billed when their user uses the app while signed in during the billing cycle, as in the legacy app.
        async function recordActivity(profile) {
            for (const team of await teamsFor(profile)) {
                const sub = await db.get('subscriptions', team.id);
                sub.activity = Object.assign({}, sub.activity, { [profile.id]: new Date(now()).toISOString() });
                await db.put('subscriptions', sub);
            }
        }
        async function requireProfile() {
            const session = await getSession();
            if (!session.profile) fail(401, 'Create or pick a profile first.');
            return session;
        }
        function scopeFor(type, session) {
            return types[type].shared ? session.scope : `profile:${session.profile.id}`;
        }
        function requireType(type) {
            if (!types[type]) fail(404, `Unknown item type ${type}.`);
            return types[type];
        }
        // The plan whose limits apply to the current scope, and a name for it in messages.
        async function scopePlan(session) {
            if (session.team) {
                const sub = await db.get('subscriptions', session.team.id);
                return { plan: planInEffect(sub), label: `The ${session.team.name} team's ${planByKey(sub.currentKey).name} plan` };
            }
            const plan = planInEffect(await subscriptionOf(session.profile.id)) || plans[0];
            return { plan, label: `Your ${plan.name} plan` };
        }
        async function requireActiveScope(session) {
            const scoped = await scopePlan(session);
            if (!scoped.plan) fail(403, `The ${session.team.name} subscription is not active, so its items can't be changed. The team owner can renew it in My Subscription.`);
            return scoped;
        }
        // Links, tags, and what each item shows -------------------------------------------
        // Everything in the current space: the shared items, and every member's tasks in it. Other people's tasks are only
        // ever counted, never shown.
        async function contextFor(session) {
            const all = (await db.all('items')).filter(i => i.scope === session.scope || i.space === session.scope);
            const byId = new Map(all.map(i => [i.id, i]));
            const profiles = new Map((await db.all('profiles')).map(p => [p.id, p]));
            const order = (a, b) => a.sortId - b.sortId;
            return {
                session, byId, profiles,
                isMine: task => task.scope === `profile:${session.profile.id}`,
                // Whether a task's owner is still here. No one can finish the tasks of someone who left the team.
                isHere: task => !session.team || session.team.members.some(id => task.scope === `profile:${id}`),
                of: type => all.filter(i => i.type === type).sort(order),
                children: id => all.filter(i => i.parentId === id).sort(order),
            };
        }
        function ownerTagOf(item, ctx) {
            const profile = ctx.profiles.get(item.ownerId);
            return profile ? personTag(profile) : item.ownerTag || '';
        }
        // Someone else's item. One whose owner has no profile any more still has to be taken over first.
        const isOthers = (item, ctx) => !!types[item.type].ownerOnly && !!(item.ownerId || item.ownerTag) && item.ownerId !== ctx.session.profile.id;
        function tagsOf(item, ctx) {
            if (item.type === 'story') return item.tags;
            const found = [];
            let at = item;
            while (at) {
                if (types[at.type].prefix) found.push(tags.fromName(at.name, types[at.type].prefix));
                at = ctx.byId.get(at.parentId || at.projectId);
            }
            found.push(...item.tags);
            if (types[item.type].shared) found.push(ownerTagOf(item, ctx));
            return Array.from(new Set(found.filter(Boolean)));
        }
        const brief = (item, ctx) => item ? { id: item.id, type: item.type, name: item.name, status: item.status || '', summary: item.summary || '', owner: ownerTagOf(item, ctx) } : null;
        // What is left before a problem can be published as a story.
        function storyState(problem, ctx) {
            const solutions = ctx.children(problem.id);
            const tasks = solutions.flatMap(s => ctx.children(s.id)).filter(i => !isFinished(i.status) && ctx.isHere(i));
            const left = solutions.filter(i => !isFinished(i.status)).concat(tasks.filter(ctx.isMine)).map(i => brief(i, ctx));
            const othersLeft = tasks.filter(i => !ctx.isMine(i)).length;
            return { ready: solutions.length > 0 && !left.length && !othersLeft, solutions: solutions.length, left, othersLeft };
        }
        // An item as the API answers it: its fields, every tag, and what it is linked to.
        function view(item, ctx) {
            const out = clone(item);
            out.tags = tagsOf(item, ctx);
            if (item.type === 'story') return out;
            out.owner = types[item.type].shared ? ownerTagOf(item, ctx) : '';
            out.canEdit = !isOthers(item, ctx);
            const briefs = list => list.map(i => brief(i, ctx));
            if (item.type === 'project') out.problems = briefs(ctx.of('problem').filter(p => p.projectId === item.id));
            if (item.type === 'problem') {
                out.project = brief(ctx.byId.get(item.projectId), ctx);
                out.solutions = briefs(ctx.children(item.id));
                out.story = storyState(item, ctx);
            }
            if (item.type === 'solution') {
                const problem = ctx.byId.get(item.parentId);
                out.problem = brief(problem, ctx);
                // Choosing between proposals is up to the problem's owner.
                out.canChoose = !isOthers(problem, ctx);
                out.others = briefs(ctx.children(problem.id).filter(s => s.id !== item.id));
                out.tasks = briefs(ctx.children(item.id).filter(ctx.isMine));
                out.story = storyState(problem, ctx);
            }
            if (item.type === 'task') {
                const solution = ctx.byId.get(item.parentId);
                out.solution = brief(solution, ctx);
                out.problem = brief(ctx.byId.get(solution.parentId), ctx);
                out.others = briefs(ctx.children(solution.id).filter(i => ctx.isMine(i) && i.id !== item.id));
            }
            return out;
        }
        // An item of this space the current profile can see.
        function visibleItem(type, id, ctx) {
            const item = ctx.byId.get(id);
            if (!item || item.type !== type || (type === 'task' && !ctx.isMine(item))) fail(404, `${types[type].label} not found.`);
            return item;
        }
        function requireOwner(item, ctx, doing) {
            if (isOthers(item, ctx)) fail(403, `Only the owner can ${doing} this ${types[item.type].label.toLowerCase()}. Take ownership of it first.`);
        }

        const over = (limit, count) => limit > 0 && count >= limit;
        // Limits only apply to new items.
        async function checkLimits(type, parent, ctx) {
            const { session } = ctx;
            if (type === 'task') {
                // Each space has its own count under its own plan, so tasks in a team never use up your free personal ones.
                const { plan, label } = await scopePlan(session);
                const mine = (await db.byScope(scopeFor(type, session), type)).filter(i => i.space === session.scope);
                if (plan && over(plan.tasksPerUser, mine.length)) {
                    fail(403, `${label} allows ${plan.tasksPerUser} tasks${session.team ? ' per person' : ''}. Change plans in My Subscription for more.`);
                }
                return;
            }
            const { plan, label } = await requireActiveScope(session);
            if (type === 'project' && over(plan.projects, ctx.of(type).length)) {
                fail(403, `${label} allows ${plan.projects} projects. Change plans in My Subscription for more.`);
            }
            if (type === 'problem' && over(plan.problems, ctx.of(type).filter(i => i.ownerId === session.profile.id).length)) {
                fail(403, `${label} allows ${plan.problems} problems per person. Change plans in My Subscription for more.`);
            }
            if (type === 'solution' && over(plan.solutionsPerProblem, ctx.children(parent.id).length)) {
                fail(403, `${label} allows ${plan.solutionsPerProblem} solutions for each problem. Change plans in My Subscription for more.`);
            }
        }
        // Stories are deleted once they are older than the plan keeps them.
        async function pruneStories(session) {
            const { plan } = await scopePlan(session);
            const days = (plan || plans[0]).storyRetentionDays;
            if (!days) return;
            const cutoff = now() - days * DAY;
            for (const story of await db.byScope(session.scope, 'story')) {
                if (Date.parse(story.created) < cutoff) await db.del('items', story.id);
            }
        }
        function cleanItem(type, input, existing) {
            const config = types[type];
            const item = existing ? clone(existing) : { id: webui.uuid(), type, created: new Date().toISOString(), sortId: 0 };
            item.name = `${input.name || ''}`.trim().substring(0, NAME_MAX);
            item.tags = Array.from(new Set((input.tags || []).map(t => tags.filterName(t)).filter(t => t && !tags.isAuto(t))));
            config.fields.forEach(f => { item[f.key] = `${input[f.key] || ''}`; });
            item.updated = new Date().toISOString();
            return item;
        }
        // What a new solution or task is made from. This is the only way to make one.
        function parentFor(type, body, ctx) {
            if (type === 'solution') {
                const problem = ctx.byId.get(body.problemId);
                if (!problem || problem.type !== 'problem') fail(400, 'A solution belongs to a problem. Open the problem, then propose the solution there.');
                return problem;
            }
            if (type === 'task') {
                const solution = ctx.byId.get(body.solutionId);
                if (!solution || solution.type !== 'solution') fail(400, 'A task belongs to a solution. Open the solution, then add the task there.');
                if (isFinished(solution.status)) fail(409, `${solution.name} is ${statusOf(solution.status).label.toLowerCase()}, so it takes no new tasks.`);
                return solution;
            }
            return null;
        }

        const routes = [
            ['GET', /^profiles$/, async () => (await db.all('profiles')).sort((a, b) => a.name.localeCompare(b.name))],
            ['POST', /^profiles$/, async (m, body) => {
                const name = `${body.name || ''}`.trim().substring(0, NAME_MAX);
                if (!tags.fromName(name, 'person:')) fail(400, 'Enter a display name with at least one letter or digit.');
                const profiles = await db.all('profiles');
                const tag = tags.fromName(name, 'person:');
                if (profiles.some(p => p.id !== body.id && tags.fromName(p.name, 'person:') === tag)) fail(409, `Another profile already uses the tag ${tag}.`);
                const existing = body.id ? profiles.find(p => p.id === body.id) : null;
                const profile = existing || { id: webui.uuid(), created: new Date().toISOString(), currentTeamId: '', saveMode: 'explicit', email: '' };
                profile.name = name;
                if (body.email !== undefined) {
                    const email = `${body.email || ''}`.trim().substring(0, 300);
                    if (email && !EMAIL.test(email)) fail(400, 'Enter a valid email address, or leave it empty.');
                    if (email && profiles.some(p => p.id !== profile.id && lower(p.email) === lower(email))) fail(409, 'Another profile already uses that email.');
                    profile.email = email;
                }
                if (body.saveMode === 'auto' || body.saveMode === 'explicit') profile.saveMode = body.saveMode;
                if (body.currentTeamId !== undefined) profile.currentTeamId = body.currentTeamId || '';
                await db.put('profiles', profile);
                if (!existing && !(await getSession()).profile) {
                    await db.put('meta', { key: 'session', profileId: profile.id });
                    await recordActivity(profile);
                }
                return profile;
            }],
            ['DELETE', /^profiles\/([\w-]+)$/, async (m) => {
                const id = m[1];
                const sub = await subscriptionOf(id);
                if (sub && sub.currentKey) fail(409, `Switch this profile to the free Single Developer plan first. It owns a ${planByKey(sub.currentKey).name} subscription.`);
                if (sub) await db.del('subscriptions', sub.id);
                const profile = await db.get('profiles', id);
                if (!profile) fail(404, 'Profile not found.');
                const tasks = await db.byScope(`profile:${id}`, 'task');
                for (const task of tasks) await db.del('items', task.id);
                for (const item of await db.all('items')) {
                    if (item.scope === `personal:${id}`) await db.del('items', item.id);
                    else if (item.ownerId === id) await db.put('items', Object.assign(item, { ownerId: '', ownerTag: personTag(profile) }));
                }
                await db.del('profiles', id);
                const meta = await db.get('meta', 'session');
                if (meta && meta.profileId === id) await db.put('meta', { key: 'session', profileId: '' });
                return true;
            }],
            ['GET', /^session$/, async () => {
                const session = await getSession();
                if (session.profile) await recordActivity(session.profile);
                return session;
            }],
            ['POST', /^session$/, async (m, body) => {
                if (body.profileId !== undefined) {
                    if (body.profileId && !(await db.get('profiles', body.profileId))) fail(404, 'Profile not found.');
                    await db.put('meta', { key: 'session', profileId: body.profileId || '' });
                }
                const { profile } = await requireProfile();
                if (body.teamId !== undefined) {
                    if (body.teamId && !(await teamsFor(profile)).some(t => t.id === body.teamId)) fail(403, 'You are not a member of that team.');
                    profile.currentTeamId = body.teamId || '';
                    await db.put('profiles', profile);
                }
                await recordActivity(profile);
                return getSession();
            }],
            ['GET', /^teams$/, async () => teamsFor((await requireProfile()).profile)],

            // Subscriptions, from the legacy Subscription/* endpoints.
            ['GET', /^subscription\/plans$/, async () => plans],
            ['GET', /^subscription$/, async () => {
                const { profile } = await requireProfile();
                return subscriptionStatus(await subscriptionOf(profile.id), await db.all('profiles'));
            }],
            ['POST', /^subscription\/name$/, async (m, body) => {
                const { profile } = await requireProfile();
                const name = `${body.name || ''}`.trim().substring(0, 100);
                if (!name) fail(400, 'Please enter a name for your subscription (Company | Team).');
                const sub = (await subscriptionOf(profile.id)) || { id: webui.uuid(), ownerId: profile.id, currentKey: '', seats: [], activity: {} };
                sub.name = name;
                await db.put('subscriptions', sub);
                return subscriptionStatus(sub, await db.all('profiles'));
            }],
            ['POST', /^subscription\/change$/, async (m, body) => {
                const { profile } = await requireProfile();
                const plan = planByKey(body.plan);
                if (!plan) fail(404, 'That plan does not exist.');
                const sub = (await subscriptionOf(profile.id)) || { id: webui.uuid(), ownerId: profile.id, name: '', currentKey: '', seats: [], activity: {} };
                if ((sub.currentKey || '') === plan.key) fail(409, `You are already on the ${plan.name} plan.`);
                if (body.name !== undefined) sub.name = `${body.name || ''}`.trim().substring(0, 100);
                if (isTeamPlan(plan) && !sub.name) fail(400, 'Please enter a name for your subscription (Company | Team). It is the name your team sees.');
                const previousKey = sub.currentKey || '';
                sub.currentKey = plan.key;
                sub.renewalEnabled = false;
                sub.currentExpiration = '';
                if (plan.key) {
                    // A paid plan waits for its invoice to be paid (simulated by billing/pay in place of Stripe).
                    sub.isActive = false;
                    sub.subscriptionId = `sub_sim_${webui.uuid().substring(0, 8)}`;
                    sub.previousKey = previousKey;
                } else {
                    sub.isActive = false;
                    sub.subscriptionId = '';
                    sub.previousKey = '';
                    await planTookEffect(sub, previousKey);
                }
                await db.put('subscriptions', sub);
                return subscriptionStatus(sub, await db.all('profiles'));
            }],
            ['GET', /^subscription\/seats$/, async () => {
                const { profile } = await requireProfile();
                const sub = await subscriptionOf(profile.id);
                if (!sub || !isTeamPlan(planByKey(sub.currentKey))) return [];
                return seatsOf(sub, await db.all('profiles'));
            }],
            ['POST', /^subscription\/seats$/, async (m, body) => {
                const { profile } = await requireProfile();
                const sub = await subscriptionOf(profile.id);
                const plan = sub ? planByKey(sub.currentKey) : null;
                if (!isTeamPlan(plan)) fail(400, 'Seats are only available on Team plans.');
                const name = `${body.name || ''}`.trim().substring(0, 50);
                const email = `${body.email || ''}`.trim().substring(0, 300);
                if (!name) fail(400, 'Please enter a name for this seat.');
                if (!email) fail(400, 'An email is required.');
                if (!EMAIL.test(email)) fail(400, 'Enter a valid email address.');
                const profiles = await db.all('profiles');
                const seats = seatsOf(sub, profiles);
                if (seats.some(s => lower(s.email) === lower(email))) fail(409, 'That email already has a seat.');
                if (over(plan.teamSize, seats.length)) fail(403, `The ${plan.name} plan allows ${plan.teamSize} seats.`);
                sub.seats = (sub.seats || []).concat([{ name, email }]);
                await db.put('subscriptions', sub);
                return seatsOf(sub, profiles);
            }],
            ['DELETE', /^subscription\/seats\/([^/]+)$/, async (m) => {
                const { profile } = await requireProfile();
                const sub = await subscriptionOf(profile.id);
                const email = lower(decodeURIComponent(m[1]));
                if (!sub || !(sub.seats || []).some(s => lower(s.email) === email)) fail(404, 'Seat not found.');
                sub.seats = sub.seats.filter(s => lower(s.email) !== email);
                const profiles = await db.all('profiles');
                const removed = profiles.find(p => lower(p.email) === email);
                if (removed && removed.currentTeamId === sub.id) { removed.currentTeamId = ''; await db.put('profiles', removed); }
                await db.put('subscriptions', sub);
                return seatsOf(sub, profiles);
            }],

            // Simulated billing. These stand in for Stripe (invoices, the billing portal, and its webhook) during the POC.
            ['POST', /^billing\/pay$/, async () => {
                const { profile } = await requireProfile();
                const sub = await requireSubscription(profile);
                if (sub.isActive && Date.parse(sub.currentExpiration) > now()) fail(409, 'There is no unpaid invoice.');
                const previousKey = sub.previousKey || '';
                sub.isActive = true;
                sub.renewalEnabled = true;
                sub.currentExpiration = new Date(now() + PERIOD_DAYS * DAY).toISOString();
                sub.previousKey = '';
                await planTookEffect(sub, previousKey);
                await db.put('subscriptions', sub);
                return subscriptionStatus(sub, await db.all('profiles'));
            }],
            ['POST', /^billing\/renewal$/, async (m, body) => {
                const { profile } = await requireProfile();
                const sub = await requireSubscription(profile);
                if (!sub.isActive) fail(409, 'Pay the invoice first.');
                sub.renewalEnabled = !!body.enabled;
                await db.put('subscriptions', sub);
                return subscriptionStatus(sub, await db.all('profiles'));
            }],
            // Ends the current billing period now: it renews if auto-renewal is on, and otherwise expires.
            ['POST', /^billing\/end-period$/, async () => {
                const { profile } = await requireProfile();
                const sub = await requireSubscription(profile);
                if (!sub.isActive) fail(409, 'Pay the invoice first.');
                if (sub.renewalEnabled) {
                    sub.currentExpiration = new Date(now() + PERIOD_DAYS * DAY).toISOString();
                    sub.activity = {};
                } else {
                    sub.currentExpiration = new Date(now() - 1000).toISOString();
                }
                await db.put('subscriptions', sub);
                return subscriptionStatus(sub, await db.all('profiles'));
            }],
            ['GET', /^tags$/, async () => {
                const session = await requireProfile();
                await pruneStories(session);
                const ctx = await contextFor(session);
                const found = new Set();
                for (const type of Object.keys(types)) {
                    ctx.of(type).filter(i => type !== 'task' || ctx.isMine(i)).forEach(i => tagsOf(i, ctx).forEach(t => found.add(t)));
                }
                return Array.from(found).sort();
            }],
            // The tags offered as toggles beside the filter and on each item, shared by everyone in the space.
            ['GET', /^quick-tags$/, async () => {
                const session = await requireProfile();
                const saved = await db.get('meta', `quick-tags:${session.scope}`);
                return saved ? saved.tags : DEFAULT_QUICK_TAGS;
            }],
            ['POST', /^quick-tags$/, async (m, body) => {
                const session = await requireProfile();
                await requireActiveScope(session);
                const list = Array.from(new Set((body.tags || []).map(t => tags.filterName(t)).filter(t => t && !tags.isAuto(t))));
                await db.put('meta', { key: `quick-tags:${session.scope}`, tags: list });
                return list;
            }],
            ['POST', /^items\/query$/, async (m, body) => {
                const { type } = body;
                requireType(type);
                const session = await requireProfile();
                if (type === 'story') await pruneStories(session);
                const ctx = await contextFor(session);
                const wanted = body.tags || [];
                const inStatus = body.statuses || [];
                return ctx.of(type)
                    .filter(i => type !== 'task' || ctx.isMine(i))
                    .filter(i => !inStatus.length || !types[type].statuses || inStatus.includes(i.status))
                    .map(i => view(i, ctx))
                    .filter(i => wanted.every(t => i.tags.includes(t)));
            }],
            ['GET', /^items\/(\w+)\/([\w-]+)$/, async (m) => {
                requireType(m[1]);
                const ctx = await contextFor(await requireProfile());
                return view(visibleItem(m[1], m[2], ctx), ctx);
            }],
            ['POST', /^items\/(\w+)\/sort$/, async (m, body) => {
                const type = m[1];
                requireType(type);
                const session = await requireProfile();
                if (types[type].shared) await requireActiveScope(session);
                const ctx = await contextFor(session);
                const items = ctx.of(type).filter(i => type !== 'task' || ctx.isMine(i));
                // A filtered list only sends what it shows, so those trade places among themselves and the rest stay put.
                const ids = (body.ids || []).filter(id => items.some(i => i.id === id));
                let next = 0;
                items.map(i => ids.includes(i.id) ? ctx.byId.get(ids[next++]) : i).forEach((item, i) => { item.sortId = i + 1; });
                await db.putMany('items', items);
                return true;
            }],
            // Chooses the solution to build: it is planned, and the problem's other proposals are cancelled.
            ['POST', /^items\/solution\/([\w-]+)\/choose$/, async (m) => {
                const session = await requireProfile();
                await requireActiveScope(session);
                const ctx = await contextFor(session);
                const solution = visibleItem('solution', m[1], ctx);
                requireOwner(ctx.byId.get(solution.parentId), ctx, 'choose a solution for');
                if (solution.status !== 'concept') fail(409, `${solution.name} is already ${statusOf(solution.status).label.toLowerCase()}.`);
                const updated = new Date().toISOString();
                const changed = ctx.children(solution.parentId).filter(s => s.status === 'concept');
                changed.forEach(s => Object.assign(s, { status: s.id === solution.id ? 'planned' : 'cancelled', updated }));
                await db.putMany('items', changed);
                return view(solution, ctx);
            }],
            ['POST', /^items\/(\w+)\/([\w-]+)\/status$/, async (m, body) => {
                const config = requireType(m[1]);
                if (!config.statuses) fail(400, `${config.plural} have no status.`);
                if (!config.statuses.includes(body.status)) fail(400, `${config.plural} can't have that status.`);
                const session = await requireProfile();
                if (config.shared) await requireActiveScope(session);
                const ctx = await contextFor(session);
                const item = visibleItem(config.key, m[2], ctx);
                // The problem's owner makes the final decisions on its solutions, so either owner can set a solution's status.
                if (config.key !== 'solution' || isOthers(ctx.byId.get(item.parentId), ctx)) requireOwner(item, ctx, 'set the status of');
                Object.assign(item, { status: body.status, updated: new Date().toISOString() });
                await db.put('items', item);
                return view(item, ctx);
            }],
            ['POST', /^items\/(\w+)\/([\w-]+)\/own$/, async (m) => {
                const config = requireType(m[1]);
                if (!config.ownerOnly) fail(400, `${config.plural} have no owner to change.`);
                const session = await requireProfile();
                await requireActiveScope(session);
                const ctx = await contextFor(session);
                const item = visibleItem(config.key, m[2], ctx);
                Object.assign(item, { ownerId: session.profile.id, ownerTag: personTag(session.profile) });
                await db.put('items', item);
                return view(item, ctx);
            }],
            ['POST', /^items\/(\w+)$/, async (m, body) => {
                const type = m[1];
                const config = requireType(type);
                if (config.readOnly) fail(400, `${config.plural} cannot be saved after publishing.`);
                const session = await requireProfile();
                const ctx = await contextFor(session);
                const existing = body.id ? visibleItem(type, body.id, ctx) : null;
                if (existing) requireOwner(existing, ctx, 'change');
                const item = cleanItem(type, body, existing);
                if (!item.name) fail(400, `Please enter a name for this ${config.label.toLowerCase()} before saving.`);
                if (config.prefix && !tags.fromName(item.name, config.prefix)) fail(400, 'Use at least one letter or digit in the name.');
                if (config.shared) await requireActiveScope(session);
                if (type === 'problem') {
                    item.projectId = body.projectId || '';
                    if (item.projectId) visibleItem('project', item.projectId, ctx);
                }
                if (!existing) {
                    const parent = parentFor(type, body, ctx);
                    await checkLimits(type, parent, ctx);
                    item.scope = scopeFor(type, session);
                    if (type === 'task') item.space = session.scope;
                    if (parent) item.parentId = parent.id;
                    if (config.statuses) item.status = config.firstStatus;
                    if (config.shared) Object.assign(item, { ownerId: session.profile.id, ownerTag: personTag(session.profile) });
                    item.sortId = ctx.of(type).reduce((most, i) => Math.max(most, i.sortId), 0) + 1;
                }
                await db.put('items', item);
                return view(item, await contextFor(session));
            }],
            // Deleting an item deletes what belongs to it: a problem's solutions, and their tasks. A project's problems stay.
            ['DELETE', /^items\/(\w+)\/([\w-]+)$/, async (m) => {
                requireType(m[1]);
                const ctx = await contextFor(await requireProfile());
                const item = visibleItem(m[1], m[2], ctx);
                requireOwner(item, ctx, 'delete');
                if (item.type === 'project') {
                    await db.putMany('items', ctx.of('problem').filter(p => p.projectId === item.id).map(p => Object.assign(p, { projectId: '' })));
                }
                await deleteTree(item, ctx);
                return true;
            }],
            ['POST', /^stories\/preview$/, async (m, body) => buildStory(body, false)],
            ['POST', /^stories\/publish$/, async (m, body) => buildStory(body, true)],
        ];

        async function deleteTree(item, ctx) {
            for (const child of ctx.children(item.id)) await deleteTree(child, ctx);
            await db.del('items', item.id);
        }

        // A problem is published once all its solutions and their tasks are finished: done solutions shipped, and cancelled
        // ones were dropped. Tasks are private, so a story never includes them.
        async function buildStory(body, save) {
            const session = await requireProfile();
            if (save) await requireActiveScope(session);
            const ctx = await contextFor(session);
            const problem = visibleItem('problem', body.problemId, ctx);
            const state = storyState(problem, ctx);
            if (save) {
                requireOwner(problem, ctx, 'publish');
                if (!state.ready) fail(409, 'Finish or cancel every solution and task of this problem before publishing it.');
            }
            const solutions = ctx.children(problem.id).map(s => view(s, ctx));
            const shown = view(problem, ctx);
            const written = status => solutions.filter(s => s.status === status).map(s => toMarkdown('solution', s, true)).join('\n\n');
            const story = {
                id: webui.uuid(), type: 'story', name: problem.name, scope: session.scope, sortId: 0,
                created: new Date().toISOString(), updated: new Date().toISOString(),
                tags: Array.from(new Set(shown.tags.concat(...solutions.map(s => s.tags)))),
                publishedOwner: personTag(session.profile),
                problem: toMarkdown('problem', shown, true),
                integratedSolutions: written('done'),
                droppedSolutions: written('cancelled'),
            };
            if (!save) return { story, solutions, state };
            story.sortId = ctx.of('story').reduce((most, i) => Math.max(most, i.sortId), 0) + 1;
            await db.put('items', story);
            await deleteTree(problem, ctx);
            return { story, solutions, state };
        }

        /** Answers a request at once. Demo mode's sample data is added with this. */
        async function call(method, path, body) {
            const route = routes.find(([m, pattern]) => m === method && pattern.test(path));
            if (!route) throw new ApiError(404, `No simulated endpoint for ${method} ${path}.`);
            return clone(await route[2](path.match(route[1]), clone(body) || {}));
        }

        return { call };
    }

    // Markdown export, from the legacy GetMarkdown methods.
    // A story leaves out empty fields (skipEmpty), so it reads as a short document rather than a list of blank headings.
    function toMarkdown(type, item, skipEmpty) {
        const config = types[type];
        const date = v => v ? new Date(v).toDateString() : '';
        const title = type === 'story' ? `${item.name} - Published by ${item.publishedOwner}` : item.name;
        const lines = [
            `# ${title}`, '', '## Base Details', '',
            '| Name | Details |', '| --- | --- |',
            `| Name | ${item.name} |`,
            ...(type === 'task' ? [] : [`| Owner | ${tags.owner(item.tags) || 'None'} |`]),
            ...(item.status ? [`| Status | ${statusOf(item.status).label} |`] : []),
            `| Tags | ${(item.tags || []).join(', ')} |`,
            `| Created | ${date(item.created)} |`,
            `| Last Update | ${date(item.updated)} |`,
        ];
        config.fields.forEach(f => {
            const text = `${item[f.key] || ''}`;
            if (skipEmpty && !text.trim()) return;
            lines.push('', `## ${f.heading || f.label}`, '', text);
        });
        return lines.join('\n').trim();
    }

    // Item text is user content that teammates also see, so the rendered HTML is sanitized, and custom elements,
    // form controls, styles, and data-* attributes are removed so it can't drive Web UI components or data binding.
    function renderMarkdown(text) {
        if (!text || !`${text}`.trim()) return '';
        if (!webui.markdown) return webui.escapeHtml(`${text}`);
        const html = webui.sanitize(webui.parseMarkdown(`${text}`));
        const template = document.createElement('template');
        template.innerHTML = html;
        template.content.querySelectorAll('*').forEach(el => {
            if (el.localName.includes('-') || ['form', 'input', 'button', 'textarea', 'select', 'svg', 'math', 'template', 'slot'].includes(el.localName)) {
                el.replaceWith(document.createTextNode(el.textContent));
                return;
            }
            Array.from(el.attributes).forEach(attr => {
                if (attr.name.startsWith('data-') || ['style', 'slot', 'id', 'class', 'is'].includes(attr.name)) el.removeAttribute(attr.name);
            });
            if (el.localName === 'a') {
                el.setAttribute('rel', 'noopener noreferrer');
                el.setAttribute('target', '_blank');
            }
        });
        return template.innerHTML;
    }

    // Events -------------------------------------------------------------------
    const bus = new EventTarget();
    function emit(name, detail) { bus.dispatchEvent(new CustomEvent(name, { detail })); }
    function on(name, handler) {
        const fn = ev => handler(ev.detail);
        bus.addEventListener(name, fn);
        return () => bus.removeEventListener(name, fn);
    }

    // The app and Demo mode -------------------------------------------------------
    // Each has its own API, session, and kept choices, so nothing crosses between them. The app's choices are saved for the
    // browser session. Demo mode's are plain page data, which is never saved and is cleared on leaving the page.
    function createMode(api, prefix) {
        return { api, prefix, session: null };
    }
    function createDemo() {
        const { call } = createApi(memoryStore());
        // The sample data is only downloaded when someone opens the demo.
        const ready = (async () => {
            document.body.appendChild(webui.create('app-demo-data', { hidden: '' }));
            await customElements.whenDefined('app-demo-data');
            document.querySelectorAll('app-demo-data').forEach(el => el.remove());
            await window.taskStoryDemo.seed(call);
        })();
        return createMode({ request: async (method, path, body) => { await ready; return call(method, path, body); } }, 'ts-demo-');
    }
    const appMode = createMode({
        request: (() => {
            const { call } = createApi(browserStore());
            return async (method, path, body) => { await webui.wait(LATENCY); return call(method, path, body); };
        })(),
    }, 'session-ts-');
    let demoMode = null;
    let mode = appMode;

    // Choices a page keeps, such as the tab shown.
    const keep = {
        get(name) { return webui.getData(`${mode.prefix}${name}`); },
        set(name, value) { webui.setData(`${mode.prefix}${name}`, value); },
    };

    // Tag filter shared by every list on a page, kept in session data like the legacy session state.
    const filter = {
        get() {
            const value = keep.get('filter');
            return Array.isArray(value) ? value.slice() : [];
        },
        set(list) {
            const next = Array.from(new Set((list || []).map(t => tags.filterName(t)).filter(Boolean)));
            if (webui.isEqual(next, filter.get())) return;
            keep.set('filter', next);
            emit('filter', next);
        },
        add(tag) {
            tag = tags.filterName(tag);
            if (!tag) return;
            let list = filter.get();
            const prefix = tags.prefixOf(tag);
            if (prefix) list = list.filter(t => !t.startsWith(prefix));
            else if (list.includes(tag)) return;
            list.push(tag);
            filter.set(list);
        },
        remove(tag) { filter.set(filter.get().filter(t => t !== tag)); },
        toggle(tag) { filter.get().includes(tag) ? filter.remove(tag) : filter.add(tag); },
        has(tag) { return filter.get().includes(tag); },
    };

    const taskStory = {
        types, statuses, statusOf, isFinished, tags, plans, isTeamPlan, isUpgrade, filter, keep, on, emit, toMarkdown, renderMarkdown, ApiError, personTag,
        // The API in use. Components keep the one they started with, so a late save never lands in the other mode.
        get api() { return mode.api; },
        get isDemo() { return mode !== appMode; },
        /** Switches between the app and Demo mode, which keeps its changes until the page is reloaded. */
        useDemo(on) {
            if (on) demoMode ??= createDemo();
            mode = on ? demoMode : appMode;
        },
        /** Starts Demo mode over with fresh sample data. */
        async resetDemo() {
            demoMode = createDemo();
            mode = demoMode;
            filter.set([]);
            emit('session', await taskStory.session());
        },
        async session(refresh) {
            const at = mode;
            if (!at.session || refresh) at.session = at.api.request('GET', 'session');
            try {
                return await at.session;
            } catch (ex) {
                at.session = null;
                throw ex;
            }
        },
        async setSession(change) {
            const at = mode;
            at.session = null;
            const session = await at.api.request('POST', 'session', change);
            at.session = Promise.resolve(session);
            emit('session', session);
            return session;
        },
        sessionChanged() {
            return taskStory.session(true).then(session => { emit('session', session); return session; });
        },
        // Turns API errors into a readable message for alerts.
        message(ex, fallback) {
            if (ex && ex.message) return ex.message;
            return fallback || 'Something went wrong.';
        },
    };
    window.taskStory = taskStory;

    webui.define('app-store', {
        connected() {
            this.style.display = 'none';
        }
    });
}
