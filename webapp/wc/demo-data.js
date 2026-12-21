/* Sample data for Demo mode, for the app on localhost, and for the site's screenshots: a team called Acme Web, with Alex
 * signed in, and work at every step of the workflow. Defines window.taskStoryDemo. The live app never downloads this file.
 * seed(server) adds it through the simulated API (app-simulated-api), so it follows the same rules as anyone's work.
 */
"use strict"
{
    const people = [
        { name: 'Alex', email: 'alex@example.com' },
        { name: 'Sam', email: 'sam@example.com' },
        { name: 'Priya', email: 'priya@example.com' },
    ];
    const projects = [
        { key: 'portal', name: 'Customer Portal', summary: 'The web portal where customers place and track orders.', who: 'Customers who order online, and the support team that helps them.' },
        { key: 'mobile', name: 'Mobile App', summary: 'The iOS and Android apps for repeat customers.', who: 'Customers who order at least once a month.' },
    ];
    // In priority order. A solution's status is set after its tasks are added, as it would be in real work.
    const problems = [
        {
            by: 'Alex', project: 'portal', name: 'Checkout Timeouts', tags: ['bug'],
            summary: 'Checkout sometimes takes more than 30 seconds and times out, so **customers abandon their orders**.',
            who: 'Customers with large carts, mostly business accounts.',
            what: 'The checkout request times out before the order is placed.',
            where: 'The final step of checkout in the customer portal.',
            when: 'During weekday mornings, when order volume peaks.',
            why: 'Each timeout is a lost or duplicated order, and support has to sort it out by hand.',
            how: '1. Add 40 or more items to a cart.\n2. Check out between 9 and 11 AM.\n3. Watch the request in the browser tools.',
            solutions: [
                {
                    by: 'Alex', name: 'Cache Cart Totals', status: 'in-progress',
                    summary: 'Work out the totals as the cart changes, so checkout only confirms them.',
                    investigation: 'Totals take about 70% of the checkout time for large carts.',
                    testing: 'A prototype on the staging site confirmed a 60 item cart in under two seconds.',
                    tasks: [
                        { name: 'Load test checkout', status: 'done', details: 'Simulate 200 orders a minute with large carts.' },
                        { name: 'Update totals when the cart changes', status: 'in-progress', details: '- [x] Adding an item\n- [x] Removing an item\n- [ ] Changing a quantity' },
                        { name: 'Compare totals at checkout', details: 'Log any order whose cached total differs from a fresh one.' },
                    ],
                },
                { by: 'Alex', name: 'Queue Tax Lookups', status: 'cancelled', summary: 'Look up tax in the background and confirm the order once it returns.', investigation: 'Tax is only 10% of the time, and customers would see their total change after ordering.' },
                { by: 'Alex', name: 'Upgrade Payment SDK', status: 'cancelled', summary: 'The newer SDK reuses connections, which may save a second per order.' },
            ],
        },
        {
            by: 'Alex', project: 'portal', name: 'Carts Are Lost Between Visits',
            summary: 'Customers building a large order over several days have to start again each time they come back.',
            who: 'Buyers who need someone else to approve an order first.',
            why: 'They keep their list in a spreadsheet instead, and some order elsewhere.',
            solutions: [
                { by: 'Alex', name: 'Save Carts To The Account', summary: 'Keep the cart with the account, so it is there on any device.', investigation: 'Needs a new table, and a rule for items that sell out.' },
                { by: 'Sam', name: 'Email A Cart Link', summary: 'Send a link that rebuilds the cart, which also works for whoever approves the order.' },
            ],
        },
        {
            by: 'Alex', project: 'mobile', name: 'Order Status Is Hard To Find',
            summary: 'Customers call support to ask where their order is, because the app shows it four taps deep.',
            who: 'Customers waiting for a delivery.',
            solutions: [
                { by: 'Alex', name: 'Show Status On The Home Screen', status: 'done', summary: 'The latest order and its status are the first thing the app shows.', testing: 'Five customers found their order status without help.' },
                { by: 'Priya', name: 'Add A Status Widget', status: 'cancelled', summary: 'Dropped: few customers add widgets, and it would need separate work for iOS and Android.' },
            ],
        },
        {
            by: 'Sam', project: 'portal', name: 'Slow Search Results', tags: ['bug'],
            summary: 'Search takes several seconds when a customer has many past orders.',
            solutions: [{ by: 'Sam', name: 'Index Order History', status: 'in-review', summary: 'Add an index on customer and order date.' }],
        },
        {
            by: 'Priya', project: 'mobile', name: 'Notifications Are Ignored', tags: ['blocked'],
            summary: 'Few customers open our notifications, and some turn them off. We are waiting for the survey results to learn why.',
            solutions: [],
        },
    ];
    const published = {
        by: 'Alex', project: 'portal', name: 'Login Emails Arrive Late',
        summary: 'Sign-in emails can take several minutes to arrive, so customers give up and call support.',
        solutions: [
            { by: 'Alex', name: 'Send From Background Job', status: 'done', summary: 'Queue the email and return at once. The job sends it within seconds.' },
            { by: 'Alex', name: 'Switch Email Provider', status: 'cancelled', summary: 'Dropped: the delay was in our own request, not at the provider.' },
        ],
    };

    /** Adds the sample team to a simulated server, and answers the id of Alex, who it is shown to. */
    function seed(server) {
        const on = {};
        people.forEach(person => { on[person.name] = server.addUser(person); });
        const as = name => server.as(on[name]);
        server.setPlan(on.Alex, 'team');
        people.forEach(({ name }) => { as(name).call('POST', 'profile', { name, saveMode: 'explicit' }); });
        as('Alex').call('POST', 'subscription/name', { name: 'Acme Web' });
        people.slice(1).forEach(person => { as('Alex').call('POST', 'subscription/seat/create', person); });
        const teamId = as('Alex').call('GET', 'teams')[0].id;
        people.forEach(({ name }) => {
            // Opening the app is what gives someone their seat.
            as(name).call('GET', 'session');
            as(name).call('POST', 'session', { teamId });
        });
        const add = (by, type, item, link) => as(by).call('POST', `${type}/create`, Object.assign({ name: item.name, tags: item.tags || [], fields: item }, link)).id;
        const setStatus = (by, itemId, status) => status && as(by).call('PATCH', 'item/status', { itemId, status });
        const projectIds = {};
        projects.forEach(project => { projectIds[project.key] = add('Alex', 'project', project); });
        const addProblem = problem => {
            const problemId = add(problem.by, 'problem', problem, { projectId: projectIds[problem.project] });
            problem.solutions.forEach(solution => {
                const solutionId = add(solution.by, 'solution', solution, { problemId });
                (solution.tasks || []).forEach(task => { setStatus(solution.by, add(solution.by, 'task', task, { solutionId }), task.status); });
                setStatus(solution.by, solutionId, solution.status);
            });
            return problemId;
        };
        as('Alex').call('POST', 'story/publish', { problemId: addProblem(published) });
        problems.forEach(addProblem);
        return on.Alex;
    }

    window.taskStoryDemo = { seed };
    webui.define('app-demo-data', { preload: 'app:simulated-api' });
}
