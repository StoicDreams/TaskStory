/* A stand-in for Task Story's API on MyFi, kept in this page's memory. Demo mode runs on it, and so does the app on
 * localhost, which MyFi does not answer. Nothing it holds is sent or saved.
 * It takes the same paths and fields as the real endpoints, and answers the same way, so keep it in step with their SQL
 * functions (api_*_taskstory_* in the Databases repo).
 * Defines window.taskStorySimulated.createServer(), which answers { addUser, setPlan, sellPlans, pay, endTrial, as }:
 * addUser({ name, email }) makes an account and answers its id, setPlan(id, key, expires) grants it a plan, and
 * as(id).request(method, path, body) sends a request while signed in to it. Plans are for sale after sellPlans(), and
 * pay(checkoutId) is Paddle saying that a checkout was paid, and endTrial(id) that a trial ended and was charged. No money is
 * ever involved.
 */
"use strict"
{
    const DAY = 864e5;
    const MAX_FIELD = 100000;
    // The plans as taskstory.Plans has them. 0 means no limit.
    const plans = [
        {
            key: '', name: 'Single Developer', description: 'For one developer trying Task Story.', status: 'Preview', monthlyCharge: 0, monthlyChargePerUser: 0, yearlyCharge: 0, yearlyChargePerUser: 0,
            teamSize: 1, projects: 3, problems: 50, solutionsPerProblem: 5, tasksPerUser: 50, storyRetentionDays: 90,
        },
        {
            key: 'solo-pro', name: 'Single Developer Pro', description: 'For one developer, with no item limits.', status: 'Preview', monthlyCharge: 4, monthlyChargePerUser: 0, yearlyCharge: 40, yearlyChargePerUser: 0,
            teamSize: 1, projects: 0, problems: 0, solutionsPerProblem: 0, tasksPerUser: 0, storyRetentionDays: 365,
        },
        {
            key: 'team', name: 'Team', description: 'For teams sharing projects, problems, and stories. Billed for each teammate besides you, or the Single Developer Pro price with none.', status: 'Preview', monthlyCharge: 4, monthlyChargePerUser: 7, yearlyCharge: 40, yearlyChargePerUser: 70,
            teamSize: 0, projects: 0, problems: 0, solutionsPerProblem: 0, tasksPerUser: 0, storyRetentionDays: 365,
        },
    ];

    function createServer() {
        const { types, tags, isFinished, isTeamPlan, toMarkdown, ApiError } = window.taskStory;
        const fail = (status, message) => { throw new ApiError(status, message); };
        const lower = value => `${value || ''}`.trim().toLowerCase();
        const now = () => new Date().toISOString();
        const month = () => now().substring(0, 7);
        const hasText = value => `${value ?? ''}`.trim() !== '';
        // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are refused, as the API refuses them.
        const isLine = (value, max) => value.length <= max && !/[\u0000-\u001f\u007f]/.test(value);
        const over = (limit, count) => limit > 0 && count >= limit;

        const users = new Map();
        const spaces = [];
        const seats = [];
        // Each person's use of a team by month, as `{teamId} {month} {userId} {ownerId}`: who owned the team then is billed for
        // it, so a team handed over is billed to each owner. It stays when the team is deleted. (The database keeps days, and a
        // day's use stays with who owned the team when it was first used that day.)
        const seatUse = new Set();
        let items = [];
        let nextUser = 1;
        let isSelling = false;
        const checkouts = new Map();

        // Plans and spaces ------------------------------------------------------------
        function planOf(userId) {
            const { plan } = users.get(userId);
            const active = plan.key && (!plan.expires || Date.parse(plan.expires) > Date.now());
            return plans.find(p => p.key === (active ? plan.key : ''));
        }
        // A team's plan is its owner's Team plan. Without one it has none, and is read only.
        function spacePlan(space) {
            const plan = planOf(space.userId);
            return space.isTeam && !isTeamPlan(plan) ? null : plan;
        }
        const canUse = (userId, space) => !!space && (space.userId === userId || (space.isTeam && seats.some(s => s.spaceId === space.id && s.userId === userId)));
        const ownSpace = (userId, isTeam) => spaces.find(s => s.userId === userId && s.isTeam === isTeam);
        const ownTeams = userId => spaces.filter(s => s.userId === userId && s.isTeam);
        // A team the user owns, by its id.
        const ownTeam = (userId, teamId) => spaces.find(s => s.id === teamId && s.isTeam && s.userId === userId) || fail(404, 'Team not found.');
        const spaceOf = item => spaces.find(s => s.id === item.spaceId);
        function addSpace(userId, isTeam, name) {
            const space = { id: webui.uuid(), userId, isTeam, name, quickTags: ['bug', 'blocked'] };
            spaces.push(space);
            return space;
        }
        function currentSpace(userId) {
            const { profile } = users.get(userId);
            if (!profile) fail(409, 'Choose your Task Story name first.');
            const team = spaces.find(s => s.id === profile.teamId);
            return canUse(userId, team) ? team : ownSpace(userId, false);
        }
        function requireActive(space) {
            if (!spacePlan(space)) fail(403, 'This team\'s subscription is not active, so its items can\'t be changed. The team owner can renew it in My Subscription.');
        }
        // Someone joins the teams that have a seat for their address. Only the mask of it is ever answered.
        function claimSeats(userId) {
            const email = lower(users.get(userId).email);
            seats.filter(s => !s.userId && s.email === email && !seats.some(own => own.spaceId === s.spaceId && own.userId === userId))
                .forEach(s => { s.userId = userId; });
        }
        function useSeats(userId) {
            if (!users.get(userId).profile) return;
            spaces.filter(s => s.isTeam && canUse(userId, s) && spacePlan(s)).forEach(s => { seatUse.add(`${s.id} ${month()} ${userId} ${s.userId}`); });
        }
        // The people who used a team this month, by id.
        const usedThisMonth = space => Array.from(new Set(Array.from(seatUse).filter(use => use.startsWith(`${space.id} ${month()} `)).map(use => +use.split(' ')[2])));
        // The people besides the owner who used a seat in any of the owner's teams this month, each once.
        // By who owned each team when it was used, so teams handed over or deleted since still count.
        const usedByOwner = userId => Array.from(new Set(Array.from(seatUse).map(use => use.split(' ')).filter(([, on, user, owner]) => +owner === userId && +user !== userId && on === month()).map(([, , user]) => +user)));
        const mask = email => email.replace(/^(.).*@(.).*(\.[^.]+)$/, '$1***@$2***$3');

        // What the API answers with ------------------------------------------------------
        function personTag(userId) {
            const profile = users.get(userId)?.profile;
            return profile ? tags.fromName(profile.name, 'person:') : '';
        }
        function teamView(space, userId) {
            return {
                id: space.id, name: space.name, isOwner: space.userId === userId, ownerName: users.get(space.userId).profile?.name || '',
                members: 1 + seats.filter(s => s.spaceId === space.id && s.userId).length, active: !!spacePlan(space),
                transferTo: space.userId === userId && space.transferTo ? users.get(space.transferTo).profile?.name || '' : '',
                offeredToMe: space.transferTo === userId,
            };
        }
        function sessionView(userId) {
            const { name, profile } = users.get(userId);
            const space = profile && currentSpace(userId);
            return {
                profile: profile ? { name: profile.name, saveMode: profile.saveMode, ownerTag: personTag(userId) } : null,
                team: space?.isTeam ? teamView(space, userId) : null,
                suggestedName: name.substring(0, 50),
            };
        }
        function subscriptionView(userId) {
            const plan = planOf(userId);
            const expires = plan.key ? users.get(userId).plan.expires : '';
            return {
                isActive: !!plan.key, subscriptionId: '', currentKey: plan.key, currentExpiration: expires,
                renewalEnabled: !!plan.key && !expires, currentSeats: isTeamPlan(plan) ? usedByOwner(userId).length : 0, teams: ownTeams(userId).length,
            };
        }
        // Billing, as the subscription schema and api_billing answer. Amounts are in cents.
        const TRIAL_DAYS = 30;
        const inDays = days => new Date(Date.now() + days * DAY).toISOString();
        const daysOf = interval => interval === 'year' ? 365 : 30;
        // Each person besides the owner counts once, however many of the owner's teams they are in. With none, a Team plan
        // is on its owner-only price, Single Developer Pro's.
        function seatsToBill(userId, interval) {
            // A month is billed for its use, which stays when the teams are handed over or deleted.
            if (interval !== 'year') return usedByOwner(userId).length;
            const teams = ownTeams(userId).map(s => s.id);
            if (!teams.length) return 0;
            // A person is known by their account once they joined, or by the address a seat was added with.
            const accountOf = seat => seat.userId || Array.from(users).find(([, user]) => lower(user.email) === seat.email)?.[0];
            const people = new Set(seats.filter(s => teams.includes(s.spaceId)).map(s => { const id = accountOf(s); return id ? `u${id}` : `e${s.email}`; }));
            people.delete(`u${userId}`);
            return people.size;
        }
        // An active yearly plan is paid for its seats: people beyond those are charged at once for the rest of the year,
        // which the API's worker does within minutes.
        const yearlySub = userId => { const sub = users.get(userId).sub; return sub?.interval === 'year' && sub.status === 'active' ? sub : null; };
        function chargeYearlySeats(userId) {
            const sub = yearlySub(userId);
            if (sub) sub.quantity = Math.max(sub.quantity, seatsToBill(userId, 'year'));
        }
        function priced(userId, key, interval) {
            const plan = plans.find(p => p.key && p.key === key);
            if (!plan || !['month', 'year'].includes(interval)) fail(400, 'Please choose one of the plans.');
            const quantity = isTeamPlan(plan) ? seatsToBill(userId, interval) : 1;
            const [flat, each] = interval === 'year' ? [plan.yearlyCharge, plan.yearlyChargePerUser] : [plan.monthlyCharge, plan.monthlyChargePerUser];
            return { quantity, total: Math.round((isTeamPlan(plan) && quantity > 0 ? each * quantity : flat) * 100) };
        }
        function billingView(userId) {
            const { sub, hadTrial } = users.get(userId);
            const isTeam = sub && isTeamPlan(plans.find(p => p.key === sub.plan));
            return {
                canBuy: isSelling, environment: 'sandbox', clientToken: isSelling ? 'test_simulated' : '', trialDays: hadTrial ? 0 : TRIAL_DAYS,
                subscription: sub ? {
                    subscriptionId: 'sub_simulated', plan: sub.plan, interval: sub.interval, status: sub.status,
                    trialEndsAt: sub.status === 'trialing' ? sub.nextAt : null, renewsAt: sub.isEnding ? null : sub.nextAt, endsAt: sub.isEnding ? sub.nextAt : null,
                    paidSeats: isTeam ? sub.quantity : 0, nextSeats: isTeam ? seatsToBill(userId, sub.interval) : 0,
                    switchesTo: sub.switchesTo && !sub.isEnding ? { ...sub.switchesTo, at: sub.nextAt } : null,
                } : null,
            };
        }
        // Money taken for a plan. Cancelling within 60 days of the first of it refunds it all.
        function charge(sub, amount) {
            if (amount <= 0) return;
            sub.paid = (sub.paid || 0) + amount;
            sub.firstChargedAt ||= Date.now();
        }
        const subscribed = userId => users.get(userId).sub || fail(409, 'You have no paid plan.');
        // What changing plans does, and costs. A yearly plan going monthly switches when its year ends.
        function planChange(userId, { plan, interval }) {
            const sub = subscribed(userId);
            if (sub.isEnding) fail(409, 'Your plan is set to end. Keep it before changing to another.');
            const { quantity, total } = priced(userId, plan, interval);
            const isTrial = sub.status === 'trialing';
            if (sub.plan === plan && sub.interval === interval) {
                if (sub.switchesTo) return { when: 'stay' };
                fail(409, 'You are already on that plan.');
            }
            if (!isTrial && sub.interval === 'year' && interval === 'month') {
                if (sub.switchesTo?.plan === plan) fail(409, 'Your plan already switches to that one when its year ends.');
                return { when: 'end', quantity, at: sub.nextAt };
            }
            const isNow = !isTrial && (interval !== sub.interval || total > priced(userId, sub.plan, sub.interval).total);
            return { when: 'now', quantity, total, dueNow: isNow ? total : 0, nextAt: isNow && interval !== sub.interval ? inDays(daysOf(interval)) : sub.nextAt };
        }
        // Taking over a team offered to you. A yearly plan is paid for its seats, so a team that adds people to it is taken
        // over only when the request names the seats added and their price as GET teams/accept quoted them. Without
        // keep, it only answers what taking it over adds.
        function takeOver(me, teamId, keep, agreedSeats, agreedPrice) {
            const space = spaces.find(s => s.id === teamId && s.isTeam && s.transferTo === me);
            const mine = space && seats.find(s => s.spaceId === space.id && s.userId === me);
            if (!mine) fail(404, 'That team was not offered to you.');
            const plan = planOf(me);
            if (!isTeamPlan(plan)) fail(402, 'Taking over a team needs your own Team plan. Start one in My Subscription, then accept the team.');
            if (ownTeams(me).length >= 25) fail(403, 'You can own up to 25 teams.');
            // Your seat in it becomes the owner's before you, so it keeps as many seats.
            if (plan.teamSize > 0 && 1 + seats.filter(s => s.spaceId === space.id).length > plan.teamSize) fail(403, `Your plan allows ${plan.teamSize} seats, and this team has more.`);
            const before = { userId: space.userId, seats: seats.slice() };
            seats.splice(seats.indexOf(mine), 1);
            seats.push({ id: webui.uuid(), spaceId: space.id, name: (users.get(before.userId).profile?.name || 'Owner before').substring(0, 50), email: `owner:${before.userId}`, userId: before.userId });
            Object.assign(space, { userId: me, transferTo: 0 });
            const sub = yearlySub(me);
            const added = sub ? Math.max(0, seatsToBill(me, 'year') - sub.quantity) : 0;
            const agreed = added === 0 || (`${agreedSeats ?? ''}` === `${added}` && Number(agreedPrice) === plan.yearlyChargePerUser);
            if (!keep || !agreed) {
                seats.splice(0, seats.length, ...before.seats);
                Object.assign(space, { userId: before.userId, transferTo: me });
            }
            if (keep && !agreed) fail(409, `Taking over this team now adds ${added} ${added === 1 ? 'seat' : 'seats'} to your yearly plan, at $${plan.yearlyChargePerUser.toFixed(2)} a year each. Look at the charge again before you accept.`);
            if (keep) chargeYearlySeats(me);
            return { added, plan, sub };
        }
        const teamList = userId => spaces.filter(s => s.isTeam && canUse(userId, s)).map(s => teamView(s, userId)).sort((a, b) => a.name.localeCompare(b.name));
        function teamName(value) {
            const name = `${value ?? ''}`.trim();
            if (!name || !isLine(name, 100)) fail(400, 'Please enter a team name of at most 100 characters.');
            return name;
        }
        function seatList(space) {
            if (!space) return [];
            const used = usedThisMonth(space);
            const isActive = userId => used.includes(userId);
            return [{ seatId: '', name: users.get(space.userId).profile?.name || 'Owner', email: '', isRemoveable: false, hasJoined: true, isActive: isActive(space.userId) }]
                .concat(seats.filter(s => s.spaceId === space.id).map(s => ({
                    // An owner before keeps a seat with no address.
                    seatId: s.id, name: s.name, email: s.email.startsWith('owner:') ? '' : mask(s.email), isRemoveable: true, hasJoined: !!s.userId, isActive: isActive(s.userId),
                })));
        }

        const byId = id => items.find(i => i.id === id);
        const inOrder = list => list.sort((a, b) => a.sortOrder - b.sortOrder);
        const children = id => inOrder(items.filter(i => i.parentId === id));
        function tagsOf(item) {
            const found = [];
            for (let at = item; at; at = byId(at.parentId || at.projectId)) {
                if (types[at.type].prefix) found.push(tags.fromName(at.name, types[at.type].prefix));
            }
            found.push(...item.tags);
            if (types[item.type].shared && item.type !== 'story') found.push(personTag(item.userId));
            return Array.from(new Set(found.filter(Boolean)));
        }
        const brief = item => item ? { id: item.id, type: item.type, name: item.name, status: item.status || '', summary: item.fields.summary || '', owner: personTag(item.userId) } : null;
        const briefs = list => list.map(brief);
        // What is left before a problem can be published. Teammates' tasks are private, so they are only counted, and the
        // tasks of someone who left the team don't count, because no one can finish them.
        function storyState(problem, userId) {
            const solutions = children(problem.id);
            const unfinished = list => list.filter(i => !isFinished(i.status));
            const tasks = unfinished(solutions.flatMap(s => children(s.id))).filter(t => canUse(t.userId, spaceOf(t)));
            const left = briefs(unfinished(solutions).concat(tasks.filter(t => t.userId === userId)));
            const othersLeft = tasks.filter(t => t.userId !== userId).length;
            return { ready: solutions.length > 0 && !left.length && !othersLeft, solutions: solutions.length, left, othersLeft };
        }
        function view(item, userId) {
            const out = Object.assign({}, item.fields, { id: item.id, type: item.type, name: item.name, tags: tagsOf(item), created: item.created, updated: item.updated });
            if (item.type === 'story') return Object.assign(out, { publishedOwner: item.publishedBy });
            out.owner = item.type === 'task' ? '' : personTag(item.userId);
            out.createdBy = item.type === 'task' ? '' : personTag(item.createdBy);
            out.canEdit = item.type === 'project' || item.userId === userId;
            if (item.status) out.status = item.status;
            if (types[item.type].ownerOnly) {
                out.ownerHistory = item.ownerChanges.slice().reverse().map(c => ({ owner: personTag(c.to), from: personTag(c.from), action: c.action, changed: c.changed }));
                // Who the owner can give it back to: whoever they took it from, or who gave it to them.
                out.returnTo = item.userId === userId ? personTag(returnTo(item)) : '';
            }
            if (item.type === 'project') return Object.assign(out, { problems: briefs(inOrder(items.filter(i => i.projectId === item.id))) });
            if (item.type === 'problem') {
                return Object.assign(out, { projectId: item.projectId, project: brief(byId(item.projectId)), solutions: briefs(children(item.id)), story: storyState(item, userId) });
            }
            const parent = byId(item.parentId);
            out.others = briefs(children(parent.id).filter(i => i.id !== item.id && (i.type !== 'task' || i.userId === userId)));
            if (item.type === 'solution') {
                // Choosing between proposals is up to the problem's owner.
                return Object.assign(out, { problem: brief(parent), canChoose: parent.userId === userId, tasks: briefs(children(item.id).filter(i => i.userId === userId)), story: storyState(parent, userId) });
            }
            return Object.assign(out, { solution: brief(parent), problem: brief(byId(parent.parentId)) });
        }

        // The owner before the last change, while they still have a profile and can use the item's space.
        function returnTo(item) {
            const last = item.ownerChanges[item.ownerChanges.length - 1];
            if (!last?.from || last.from === item.userId || !users.get(last.from)?.profile || !canUse(last.from, spaceOf(item))) return null;
            return last.from;
        }
        function changeOwner(item, from, to, action) {
            item.userId = to;
            item.ownerChanges.push({ from, to, action, changed: now() });
        }

        // Finding, checking, and adding items ---------------------------------------------
        function findItem(userId, id, type) {
            const item = byId(id);
            if (!item || (type && item.type !== type) || (item.type === 'task' && item.userId !== userId) || !canUse(userId, spaceOf(item))) return null;
            return item;
        }
        const requireItem = (userId, id, type) => findItem(userId, id, type) || fail(404, `${type ? types[type].label : 'Item'} not found.`);
        function requireOwner(item, userId, doing) {
            if (item.userId !== userId) fail(403, `Only the owner can ${doing} this ${item.type}. Take ownership of it first.`);
        }
        function cleanTags(list, keepMade) {
            if (!Array.isArray(list) || list.some(tag => typeof tag !== 'string')) return null;
            return Array.from(new Set(list.map(tags.filterName).filter(tag => tag && (keepMade || !tags.isAuto(tag)))));
        }
        function checkItem(type, { name, tags: list, fields }) {
            const line = `${name ?? ''}`.trim();
            if (!line) fail(400, `Please enter a name for this ${type} before saving.`);
            if (!isLine(line, 50)) fail(400, 'A name is one line of at most 50 characters.');
            if (type !== 'task' && !tags.fromName(line)) fail(400, 'Use at least one letter or digit in the name.');
            const clean = cleanTags(list);
            if (!clean) fail(400, 'tags must be a list of text.');
            if (clean.length > 30) fail(400, 'An item can have at most 30 tags.');
            if (!fields || typeof fields !== 'object' || Array.isArray(fields)) fail(400, 'fields must be an object holding the item\'s text.');
            const text = {};
            types[type].fields.forEach(({ key }) => {
                const value = fields[key] ?? '';
                if (typeof value !== 'string' || value.length > MAX_FIELD) fail(400, 'Each field is text of at most 100,000 characters.');
                text[key] = value;
            });
            return { name: line, tags: clean, fields: text };
        }
        function projectIn(userId, projectId, spaceId) {
            if (!hasText(projectId)) return '';
            const project = findItem(userId, projectId, 'project');
            if (!project || project.spaceId !== spaceId) fail(400, 'Project not found.');
            return project.id;
        }
        // Limits only apply to new items. Each space has its own count under its own plan.
        function checkLimits(userId, space, type, parent) {
            const plan = spacePlan(space);
            if (!plan) return;
            const label = `${space.isTeam ? 'The team\'s' : 'Your'} ${plan.name} plan`;
            const more = 'Change plans in My Subscription for more.';
            const held = items.filter(i => i.spaceId === space.id && i.type === type);
            const mine = held.filter(i => i.userId === userId).length;
            if (type === 'task' && over(plan.tasksPerUser, mine)) fail(403, `${label} allows ${plan.tasksPerUser} tasks${space.isTeam ? ' per person' : ''}. ${more}`);
            if (type === 'project' && over(plan.projects, held.length)) fail(403, `${label} allows ${plan.projects} projects. ${more}`);
            if (type === 'problem' && over(plan.problems, mine)) fail(403, `${label} allows ${plan.problems} problems per person. ${more}`);
            if (type === 'solution' && over(plan.solutionsPerProblem, children(parent.id).length)) fail(403, `${label} allows ${plan.solutionsPerProblem} solutions for each problem. ${more}`);
        }
        function insert(values) {
            const { spaceId, type } = values;
            const last = items.filter(i => i.spaceId === spaceId && i.type === type).reduce((most, i) => Math.max(most, i.sortOrder), 0);
            const item = Object.assign({ id: webui.uuid(), parentId: '', projectId: '', status: '', publishedBy: '', created: now(), updated: now(), sortOrder: last + 1, ownerChanges: [] }, values);
            if (!('createdBy' in values)) item.createdBy = item.userId;
            items.push(item);
            return item;
        }
        function create(userId, type, link, body) {
            let space = currentSpace(userId);
            let parent = null;
            let projectId = '';
            if (type === 'solution') {
                parent = findItem(userId, link, 'problem') || fail(400, 'A solution belongs to a problem. Open the problem, then propose the solution there.');
            } else if (type === 'task') {
                parent = findItem(userId, link, 'solution') || fail(400, 'A task belongs to a solution. Open the solution, then add the task there.');
                if (isFinished(parent.status)) fail(409, `This solution is ${parent.status}, so it takes no new tasks.`);
            } else if (type === 'problem') {
                projectId = projectIn(userId, link, space.id);
            }
            if (parent) space = spaceOf(parent);
            const clean = checkItem(type, body);
            // Tasks are your own, so a team that is read only doesn't stop them.
            if (type !== 'task') requireActive(space);
            checkLimits(userId, space, type, parent);
            return view(insert(Object.assign(clean, { spaceId: space.id, type, userId, parentId: parent ? parent.id : '', projectId, status: types[type].firstStatus || '' })), userId);
        }
        // Takes what belongs to it too: a problem's solutions, and their tasks. A project's problems stay.
        function remove(item) {
            children(item.id).forEach(remove);
            items = items.filter(i => i.id !== item.id);
            items.filter(i => i.projectId === item.id).forEach(i => { i.projectId = ''; });
        }
        // A plan hides the stories older than it keeps. A team without a plan keeps showing what a Team plan does.
        function visible(userId, space, type) {
            const days = (spacePlan(space) || plans.find(isTeamPlan)).storyRetentionDays;
            const from = days ? Date.now() - days * DAY : 0;
            return inOrder(items.filter(i => i.spaceId === space.id && (!type || i.type === type)
                && (i.type !== 'task' || i.userId === userId) && (i.type !== 'story' || Date.parse(i.created) >= from)));
        }
        function requireType(type) {
            if (!types[type]) fail(400, 'type must be project, problem, solution, task, or story.');
        }
        function storyOf(problem, userId) {
            const solutions = children(problem.id).map(s => view(s, userId));
            const shown = view(problem, userId);
            const written = status => solutions.filter(s => s.status === status).map(s => toMarkdown('solution', s, true)).join('\n\n');
            return {
                name: problem.name,
                tags: Array.from(new Set(shown.tags.concat(...solutions.map(s => s.tags)))),
                fields: { problem: toMarkdown('problem', shown, true), integratedSolutions: written('done'), droppedSolutions: written('cancelled') },
            };
        }

        // The endpoints: the fields each one needs, and what it does with them for the account asking.
        const itemFields = ['name', 'tags', 'fields'];
        const routes = {
            'GET plans': [[], () => plans.map(plan => ({ ...plan, forSale: isSelling && !!plan.key }))],
            'GET session': [[], me => {
                claimSeats(me);
                useSeats(me);
                return sessionView(me);
            }],
            'POST session': [['teamId'], (me, { teamId }) => {
                const { profile } = users.get(me);
                if (!profile) fail(409, 'Choose your Task Story name first.');
                if (hasText(teamId) && !canUse(me, spaces.find(s => s.id === teamId && s.isTeam))) fail(403, 'You are not a member of that team.');
                profile.teamId = teamId;
                return sessionView(me);
            }],
            'POST profile': [['name', 'saveMode'], (me, body) => {
                const name = `${body.name}`.trim();
                if (!isLine(name, 50) || !tags.fromName(name)) fail(400, 'Enter a name of at most 50 characters, with at least one letter or digit.');
                if (!['auto', 'explicit'].includes(body.saveMode)) fail(400, 'saveMode must be auto or explicit.');
                const user = users.get(me);
                user.profile = Object.assign({ teamId: '' }, user.profile, { name, saveMode: body.saveMode });
                if (!ownSpace(me, false)) addSpace(me, false, '');
                useSeats(me);
                return sessionView(me);
            }],
            'GET teams': [[], me => teamList(me)],
            'POST teams/create': [['name'], (me, body) => {
                const name = teamName(body.name);
                if (!users.get(me).profile) fail(409, 'Choose your Task Story name first.');
                if (!isTeamPlan(planOf(me))) fail(403, 'A team needs a Team plan.');
                if (ownTeams(me).length >= 25) fail(403, 'You can own up to 25 teams.');
                addSpace(me, true, name);
                return teamList(me);
            }],
            'POST teams/rename': [['teamId', 'name'], (me, body) => {
                const name = teamName(body.name);
                ownTeam(me, body.teamId).name = name;
                return teamList(me);
            }],
            'DELETE team': [['teamId'], (me, { teamId }) => {
                const space = ownTeam(me, teamId);
                spaces.splice(spaces.indexOf(space), 1);
                for (let at = items.length - 1; at >= 0; at--) if (items[at].spaceId === space.id) items.splice(at, 1);
                for (let at = seats.length - 1; at >= 0; at--) if (seats[at].spaceId === space.id) seats.splice(at, 1);
                users.forEach(user => { if (user.profile?.teamId === space.id) user.profile.teamId = ''; });
                return teamList(me);
            }],
            'POST teams/transfer': [['teamId', 'seatId'], (me, { teamId, seatId }) => {
                const space = ownTeam(me, teamId);
                let member = 0;
                if (hasText(seatId)) {
                    member = seats.find(s => s.id === seatId && s.spaceId === space.id)?.userId;
                    if (!member) fail(409, 'Only a member who has joined the team can take it over.');
                }
                space.transferTo = member;
                return teamList(me);
            }],
            'GET teams/accept': [['teamId'], (me, { teamId }) => {
                const { added, plan, sub } = takeOver(me, teamId, false);
                const seatPrice = plan.yearlyChargePerUser;
                const daysLeft = sub ? Math.max(0, (new Date(sub.nextAt) - Date.now()) / DAY) : 0;
                // A plan with no teammates moves from its owner-only price, and what is left of that comes off.
                const credit = sub && sub.quantity === 0 && added > 0 ? plan.yearlyCharge : 0;
                return { seatsAdded: added, seatPrice, charge: Math.round(Math.max(0, added * seatPrice - credit) * Math.min(1, daysLeft / 365) * 100) / 100, renewsAt: sub ? sub.nextAt : null };
            }],
            'POST teams/accept': [['teamId'], (me, { teamId, seats: agreedSeats, seatPrice }) => {
                takeOver(me, teamId, true, agreedSeats, seatPrice);
                return teamList(me);
            }],

            'GET subscription': [[], me => subscriptionView(me)],
            'GET subscription/seats': [['teamId'], (me, { teamId }) => seatList(ownTeam(me, teamId))],
            'POST subscription/seat/create': [['teamId', 'name', 'email'], (me, body) => {
                const plan = planOf(me);
                const name = `${body.name}`.trim();
                const email = lower(body.email);
                if (!isTeamPlan(plan)) fail(403, 'Seats are only available on Team plans.');
                const space = ownTeam(me, body.teamId);
                if (!name || !isLine(name, 50)) fail(400, 'Please enter a name of at most 50 characters for this seat.');
                if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'An email is required.');
                // A seat is also found by the account that claimed it: the owner before a team was handed over has one with no address.
                const taken = seats.some(s => s.spaceId === space.id && (s.email === email || (s.userId && lower(users.get(s.userId).email) === email)));
                if (taken || lower(users.get(me).email) === email) fail(409, 'That email already has a seat.');
                if (over(plan.teamSize, 1 + seats.filter(s => s.spaceId === space.id).length)) fail(403, `Your plan allows ${plan.teamSize} seats.`);
                seats.push({ id: webui.uuid(), spaceId: space.id, name, email, userId: 0 });
                chargeYearlySeats(me);
                return seatList(space);
            }],
            'DELETE subscription/seat': [['seatId'], (me, { seatId }) => {
                const at = seats.findIndex(s => s.id === seatId && ownTeams(me).some(space => space.id === s.spaceId));
                if (at < 0) fail(404, 'Seat not found.');
                const [seat] = seats.splice(at, 1);
                const space = spaces.find(s => s.id === seat.spaceId);
                const profile = users.get(seat.userId)?.profile;
                if (profile?.teamId === space.id) profile.teamId = '';
                // Someone who left can't take the team over.
                if (seat.userId && space.transferTo === seat.userId) space.transferTo = 0;
                return seatList(space);
            }],

            'GET billing': [[], me => billingView(me)],
            'POST billing/checkout': [['plan', 'interval'], (me, { plan, interval }) => {
                if (!isSelling) fail(403, 'Paid plans are not for sale yet.');
                if (users.get(me).sub) fail(409, 'You already have a plan. Change it instead.');
                const { quantity } = priced(me, plan, interval);
                const id = webui.uuid();
                checkouts.set(id, { me, plan, interval, quantity });
                // Paddle's quantity is at least 1: a Team plan with no teammates is 1 of its owner-only price.
                return { priceId: `pri_${plan}_${interval}${quantity ? '' : '_owner'}`, quantity: Math.max(1, quantity), trialDays: users.get(me).hadTrial ? 0 : TRIAL_DAYS, customData: { myfi_checkout: id }, customerId: '' };
            }],
            'POST billing/change/preview': [['plan', 'interval'], (me, body) => {
                const { when, quantity, total, dueNow, nextAt, at } = planChange(me, body);
                if (when !== 'now') return { when, at, seats: quantity };
                return { when, currency: 'USD', dueNow: `${dueNow}`, nextTotal: `${total}`, nextAt, seats: quantity };
            }],
            'POST billing/change': [['plan', 'interval'], (me, body) => {
                const { when, quantity, nextAt, dueNow } = planChange(me, body);
                const user = users.get(me);
                if (when === 'end') user.sub.switchesTo = { plan: body.plan, interval: body.interval };
                if (when !== 'now') {
                    if (when === 'stay') user.sub.switchesTo = null;
                    return { done: true };
                }
                Object.assign(user.sub, { plan: body.plan, interval: body.interval, quantity, nextAt, switchesTo: null });
                charge(user.sub, dueNow);
                user.plan = { key: body.plan, expires: '' };
                return { done: true };
            }],
            'POST billing/cancel/preview': [[], me => {
                const sub = subscribed(me);
                const isTrial = sub.status === 'trialing';
                const left = Math.max(0, (Date.parse(sub.nextAt) - Date.now()) / (daysOf(sub.interval) * DAY));
                const isFullRefund = !!sub.firstChargedAt && Date.now() - sub.firstChargedAt < 60 * DAY;
                const refund = isFullRefund ? sub.paid : Math.floor(priced(me, sub.plan, sub.interval).total * left);
                return { isTrial, endsAt: sub.nextAt, refund: `${isTrial ? 0 : refund}`, isFullRefund, currency: 'USD' };
            }],
            'POST billing/cancel': [['when'], (me, { when }) => {
                const user = users.get(me);
                const sub = subscribed(me);
                if (!['now', 'end'].includes(when)) fail(400, 'Choose when your plan ends.');
                if (when === 'end') {
                    sub.isEnding = true;
                    user.plan.expires = sub.nextAt;
                } else {
                    Object.assign(user, { sub: null, plan: { key: '', expires: '' } });
                }
                return { done: true };
            }],
            'POST billing/keep': [[], me => {
                const sub = subscribed(me);
                if (!sub.isEnding) fail(409, 'Your plan is not set to end.');
                sub.isEnding = false;
                users.get(me).plan.expires = '';
                return { done: true };
            }],
            'POST billing/card': [[], me => {
                subscribed(me);
                return { transactionId: 'txn_simulated' };
            }],
            'POST billing/portal': [[], me => {
                subscribed(me);
                return { url: '/account/subscription' };
            }],

            'GET tags': [[], me => Array.from(new Set(visible(me, currentSpace(me)).flatMap(tagsOf))).sort()],
            'GET quicktags': [[], me => currentSpace(me).quickTags],
            'POST quicktags': [['tags'], (me, body) => {
                const space = currentSpace(me);
                const list = cleanTags(body.tags);
                if (!list || list.length > 30) fail(400, 'tags must be a list of at most 30 tags.');
                requireActive(space);
                space.quickTags = list;
                return list;
            }],
            'POST items/query': [['type', 'tags', 'statuses'], (me, body) => {
                const space = currentSpace(me);
                requireType(body.type);
                const wanted = cleanTags(body.tags, true);
                if (!wanted || !Array.isArray(body.statuses)) fail(400, 'tags and statuses must be lists.');
                return visible(me, space, body.type)
                    .filter(i => !i.status || !body.statuses.length || body.statuses.includes(i.status))
                    .map(i => view(i, me))
                    .filter(i => wanted.every(tag => i.tags.includes(tag)));
            }],
            'POST items/sort': [['type', 'ids'], (me, { type, ids }) => {
                const space = currentSpace(me);
                requireType(type);
                if (!Array.isArray(ids)) fail(400, 'ids must be a list.');
                if (type !== 'task') requireActive(space);
                const listed = inOrder(items.filter(i => i.spaceId === space.id && i.type === type && (type !== 'task' || i.userId === me)));
                // A filtered list only sends what it shows, so those trade places among themselves and the rest stay put.
                const sent = Array.from(new Set(ids)).map(id => listed.find(i => i.id === id)).filter(Boolean);
                let next = 0;
                listed.map(i => sent.includes(i) ? sent[next++] : i).forEach((item, i) => { item.sortOrder = i + 1; });
                return true;
            }],

            'GET item': [['itemId'], (me, { itemId }) => view(requireItem(me, itemId), me)],
            'POST project/create': [itemFields, (me, body) => create(me, 'project', '', body)],
            'POST problem/create': [['projectId', ...itemFields], (me, body) => create(me, 'problem', body.projectId, body)],
            'POST solution/create': [['problemId', ...itemFields], (me, body) => create(me, 'solution', body.problemId, body)],
            'POST task/create': [['solutionId', ...itemFields], (me, body) => create(me, 'task', body.solutionId, body)],
            'PATCH item': [['itemId', 'projectId', ...itemFields], (me, body) => {
                const item = requireItem(me, body.itemId);
                if (item.type === 'story') fail(400, 'Stories can\'t be changed after publishing.');
                if (item.type !== 'project') requireOwner(item, me, 'change');
                const clean = checkItem(item.type, body);
                if (item.type !== 'task') requireActive(spaceOf(item));
                const projectId = item.type === 'problem' ? projectIn(me, body.projectId, item.spaceId) : '';
                return view(Object.assign(item, clean, { projectId, updated: now() }), me);
            }],
            'DELETE item': [['itemId'], (me, { itemId }) => {
                const item = requireItem(me, itemId);
                if (types[item.type].ownerOnly) requireOwner(item, me, 'delete');
                remove(item);
                return true;
            }],
            'PATCH item/status': [['itemId', 'status'], (me, { itemId, status }) => {
                const item = requireItem(me, itemId);
                if (!item.status) fail(400, 'Only solutions and tasks have a status.');
                if (!types[item.type].statuses.includes(status)) fail(400, `A ${item.type} can't have that status.`);
                if (item.type === 'solution') {
                    // The problem's owner makes the final decisions on its solutions.
                    if (byId(item.parentId).userId !== me) requireOwner(item, me, 'set the status of');
                    requireActive(spaceOf(item));
                }
                return view(Object.assign(item, { status, updated: now() }), me);
            }],
            'POST item/own': [['itemId'], (me, { itemId }) => {
                const item = requireItem(me, itemId);
                if (!types[item.type].ownerOnly) fail(400, 'Only problems and solutions have an owner to change.');
                requireActive(spaceOf(item));
                if (item.userId !== me) changeOwner(item, item.userId, me, 'took');
                return view(item, me);
            }],
            // Gives a problem or solution back to whoever owned it before.
            'POST item/return': [['itemId'], (me, { itemId }) => {
                const item = requireItem(me, itemId);
                if (!types[item.type].ownerOnly) fail(400, 'Only problems and solutions have an owner to change.');
                if (item.userId !== me) fail(403, `Only the owner can return this ${item.type}.`);
                requireActive(spaceOf(item));
                const to = returnTo(item) || fail(409, `There is no one to return this ${item.type} to. Nobody else owned it before you, or they have left this team.`);
                changeOwner(item, me, to, 'returned');
                return view(item, me);
            }],
            // Chooses the solution to build: it is planned, and the problem's other proposals are cancelled.
            'POST solution/choose': [['solutionId'], (me, { solutionId }) => {
                const item = requireItem(me, solutionId, 'solution');
                if (byId(item.parentId).userId !== me) fail(403, 'Only the owner can choose a solution for this problem. Take ownership of it first.');
                requireActive(spaceOf(item));
                if (item.status !== 'concept') fail(409, 'This solution is no longer a concept, so it can\'t be chosen.');
                children(item.parentId).filter(s => s.status === 'concept').forEach(s => { Object.assign(s, { status: s === item ? 'planned' : 'cancelled', updated: now() }); });
                return view(item, me);
            }],
            'GET story/preview': [['problemId'], (me, { problemId }) => {
                const problem = requireItem(me, problemId, 'problem');
                const { name, tags: list, fields } = storyOf(problem, me);
                return { story: Object.assign({ id: '', type: 'story', name, tags: list, publishedOwner: personTag(me), created: now() }, fields), state: storyState(problem, me) };
            }],
            'POST story/publish': [['problemId'], (me, { problemId }) => {
                const problem = requireItem(me, problemId, 'problem');
                requireOwner(problem, me, 'publish');
                requireActive(spaceOf(problem));
                if (!storyState(problem, me).ready) fail(409, 'Finish or cancel every solution and task of this problem before publishing it.');
                const story = insert(Object.assign(storyOf(problem, me), { spaceId: problem.spaceId, type: 'story', userId: me, publishedBy: personTag(me) }));
                remove(problem);
                return { story: view(story, me) };
            }],
        };

        /** Answers a request at once. Nothing it answers with is shared with what the server holds. */
        function call(userId, method, path, body) {
            const route = routes[`${method} ${path}`] || fail(404, `No simulated endpoint for ${method} ${path}.`);
            const [needed, handler] = route;
            if (path !== 'plans' && !users.has(userId)) fail(401, 'Please sign in.');
            const sent = JSON.parse(JSON.stringify(body || {}));
            const missing = needed.filter(key => sent[key] === undefined);
            if (missing.length) fail(400, `Missing ${missing.join(', ')}.`);
            return JSON.parse(JSON.stringify(handler(userId, sent)));
        }

        return {
            addUser({ name, email }) {
                const id = nextUser++;
                users.set(id, { name, email, profile: null, plan: { key: '', expires: '' }, sub: null, hadTrial: false });
                return id;
            },
            setPlan(userId, key, expires = '') { users.get(userId).plan = { key, expires }; },
            sellPlans() { isSelling = true; },
            pay(checkoutId) {
                const { me, plan, interval, quantity } = checkouts.get(checkoutId);
                const user = users.get(me);
                const isTrial = !user.hadTrial;
                user.sub = { plan, interval, quantity, status: isTrial ? 'trialing' : 'active', nextAt: inDays(isTrial ? TRIAL_DAYS : daysOf(interval)), isEnding: false };
                if (!isTrial) charge(user.sub, priced(me, plan, interval).total);
                Object.assign(user, { hadTrial: true, plan: { key: plan, expires: '' } });
            },
            endTrial(userId) {
                const sub = users.get(userId).sub;
                Object.assign(sub, { status: 'active', nextAt: inDays(daysOf(sub.interval)) });
                charge(sub, priced(userId, sub.plan, sub.interval).total);
            },
            as(userId) {
                return {
                    call: (method, path, body) => call(userId, method, path, body),
                    async request(method, path, body) { return call(userId, method, path, body); },
                };
            },
        };
    }

    window.taskStorySimulated = { createServer };
    webui.define('app-simulated-api', { preload: 'app:store' });
}
