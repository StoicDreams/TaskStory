/* My Subscription: the plan you are on, and for a Team plan how many teams and people it covers, then every plan to compare.
 * Teams and their seats are managed on Profile and Teams (app-teams).
 * Paid plans are bought, changed, and cancelled with app-billing.
 */
"use strict"
{
    webui.define('app-subscription', {
        preload: 'app:store app:plans app:billing button flex paper quote input-text alert',
        constructor() {
            this._unsubs = [];
        },
        connected() {
            this.listen();
            this.load();
        },
        reconnected() {
            this.listen();
            this.load();
        },
        disconnected() {
            this._unsubs.forEach(fn => { fn(); });
            this._unsubs = [];
        },
        listen() {
            const t = this;
            t._unsubs.forEach(fn => { fn(); });
            t._unsubs = [window.taskStory.on('session', () => t.load())];
        },
        async load() {
            const t = this;
            const ts = window.taskStory;
            const load = t._load = {};
            try {
                const [plans, status, billing] = await Promise.all(['plans', 'subscription', 'billing'].map(path => ts.api.request('GET', path)));
                if (load !== t._load) return;
                Object.assign(t, { _plans: plans, _plan: plans.find(p => p.key === status.currentKey), _status: status, _billing: billing });
            } catch (ex) {
                if (load === t._load) t.replaceChildren(webui.create('webui-alert', { variant: 'danger', show: '', text: ts.message(ex) }));
                return;
            }
            t.render();
        },
        // Runs an API call, then tells everything that the teams may have changed, which loads this page again.
        async act(handler, success) {
            const t = this;
            const ts = window.taskStory;
            t._error.removeAttribute('show');
            try {
                await handler();
                webui.alert(webui.escapeHtml(success), 'success');
                await ts.sessionChanged();
            } catch (ex) {
                t._error.innerText = ts.message(ex);
                t._error.setAttribute('show', '');
            }
        },
        // What an owner comes for first: where the plan stands, then seats.
        render() {
            const t = this;
            const { _status: status, _plan: plan } = t;
            const frag = document.createDocumentFragment();
            const until = status.currentExpiration ? ` It is on until ${new Date(status.currentExpiration).toLocaleDateString()}.` : '';
            frag.appendChild(webui.create('webui-quote', { theme: until ? 'info' : 'success', class: 'pa-3', text: `You are on the ${plan.key ? '' : 'free '}${plan.name} plan.${until}` }));
            t._error = webui.create('webui-alert', { variant: 'danger' });
            frag.appendChild(t._error);
            const billing = webui.create('app-billing');
            billing.plans = t._plans;
            billing.state = t._billing;
            frag.appendChild(billing);
            if (window.taskStory.isTeamPlan(plan)) frag.appendChild(t.teamsPanel());
            const paper = webui.create('webui-paper', { elevation: '5', class: 'pa-3 mt-3' });
            const col = webui.create('webui-flex', { column: '', gap: '2' });
            const plans = webui.create('app-plans');
            plans.current = status.currentKey;
            plans.billing = t._billing;
            plans.addEventListener('choose', ev => billing.choose(ev.detail));
            col.append(webui.create('h2', { class: 'my-0', text: 'Plans' }), plans);
            paper.appendChild(col);
            frag.appendChild(paper);
            t.replaceChildren(frag);
        },
        // What the Team plan covers. Teams and seats are managed on Profile and Teams.
        teamsPanel() {
            const t = this;
            const { _status: status, _billing: billing } = t;
            const paper = webui.create('webui-paper', { elevation: '5', class: 'pa-3 mt-3' });
            const col = webui.create('webui-flex', { column: '', gap: '2' });
            const teams = `${status.teams} team${status.teams === 1 ? '' : 's'}`;
            const people = status.currentSeats ? `${status.currentSeats} ${status.currentSeats === 1 ? 'teammate' : 'teammates'} besides you` : 'No teammates';
            col.append(
                webui.create('h2', { class: 'my-0', text: 'Teams and Seats' }),
                webui.create('p', { class: 'my-0', text: status.teams
                    ? `Your Team plan covers your ${teams}. ${people} used a seat this month, each counted once however many of your teams they are in. With none, your plan costs the same as Single Developer Pro.`
                    : 'Your Team plan covers every team you make. Make your first one in Profile and Teams, then add seats to it.' }),
            );
            const sub = billing?.subscription;
            if (sub?.interval === 'year' && sub.status === 'active' && !sub.endsAt) {
                col.appendChild(webui.create('p', { class: 'f-small my-0', text: 'Your yearly plan is paid for the people besides you with a seat in your teams, used or not. Adding someone you haven\'t paid for charges you for them for the rest of the year, usually within a few minutes.' }));
            }
            const row = webui.create('webui-flex', { gap: '2', wrap: '' });
            row.appendChild(webui.create('webui-button', { theme: 'primary', 'start-icon': 'users', text: 'Manage Teams and Seats', href: '/account#teams' }));
            col.appendChild(row);
            paper.appendChild(col);
            return paper;
        }
    });
}
