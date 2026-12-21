/* My Subscription: the plan you are on, and for a Team plan its name and seats, then every plan to compare.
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
                const [plans, status, seats, billing] = await Promise.all(['plans', 'subscription', 'subscription/seats', 'billing'].map(path => ts.api.request('GET', path)));
                if (load !== t._load) return;
                Object.assign(t, { _plans: plans, _plan: plans.find(p => p.key === status.currentKey), _status: status, _seats: seats, _billing: billing });
            } catch (ex) {
                if (load === t._load) t.replaceChildren(webui.create('webui-alert', { variant: 'danger', show: '', text: ts.message(ex) }));
                return;
            }
            t._name ??= t._status.name;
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
            if (window.taskStory.isTeamPlan(plan)) {
                // Seats are added to a team, which is made by naming it.
                frag.append(...(status.name ? [t.seatsPanel(), t.namePanel()] : [t.namePanel()]));
            }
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
        namePanel() {
            const t = this;
            const ts = window.taskStory;
            const paper = webui.create('webui-paper', { elevation: '5', class: 'pa-3 mt-3' });
            const col = webui.create('webui-flex', { column: '', gap: '2' });
            if (!t._status.name) col.append(webui.create('h2', { class: 'my-0', text: 'Name Your Team' }), webui.create('p', { text: 'Your plan includes a team. Name it to start adding seats.' }));
            const row = webui.create('webui-flex', { gap: '3', align: 'center', wrap: '' });
            const name = webui.create('webui-input-text', { label: 'Company | Team', maxlength: '100', helper: 'Everyone with a seat sees this as the team name.' });
            name.value = t._name;
            name.addEventListener('input', () => { t._name = name.value; });
            const save = webui.create('webui-button', { theme: 'primary', 'start-icon': 'save', text: 'Save Name' });
            save.addEventListener('click', () => t.act(() => ts.api.request('POST', 'subscription/name', { name: t._name }), 'Team name saved.'));
            row.append(name, save);
            col.append(row);
            paper.appendChild(col);
            return paper;
        },
        seatsPanel() {
            const t = this;
            const ts = window.taskStory;
            const used = t._status.currentSeats;
            const paper = webui.create('webui-paper', { elevation: '5', class: 'pa-3 mt-3' });
            const col = webui.create('webui-flex', { column: '', gap: '2' });
            col.appendChild(webui.create('h2', { class: 'my-0', text: 'Seats' }));
            col.appendChild(webui.create('p', { class: 'f-small', text: `${used} seat${used === 1 ? '' : 's'} used this month. Each seat is one person, who joins your team the next time they open Task Story. They need a Stoic Dreams account with the email you add here. The address itself is not kept, so it shows masked.` }));
            const sub = t._billing.subscription;
            if (sub?.interval === 'year' && sub.status === 'active' && !sub.endsAt) {
                col.appendChild(webui.create('p', { class: 'f-small', text: 'Your yearly plan is paid for the seats in it, used or not. Adding a seat you haven\'t paid for charges you for it for the rest of the year, usually within a few minutes.' }));
            }
            const row = webui.create('webui-flex', { gap: '3', align: 'flex-end', wrap: '' });
            const name = webui.create('webui-input-text', { label: 'Seat name', maxlength: '50', helper: 'Name of the person this seat belongs to.' });
            const email = webui.create('webui-input-text', { label: 'Seat email', maxlength: '300', type: 'email', helper: 'Must match the email they use for their Stoic Dreams account.' });
            const add = webui.create('webui-button', { theme: 'primary', 'start-icon': 'plus', text: 'Add Seat' });
            add.addEventListener('click', () => t.act(() => ts.api.request('POST', 'subscription/seat/create', { name: name.value, email: email.value }), 'Seat added.'));
            row.append(name, email, add);
            col.appendChild(row);
            // One row per seat that wraps on narrow screens, instead of a table that is cut off on a phone.
            const list = webui.create('webui-flex', { column: '', gap: '1', role: 'list', 'aria-label': 'Seats' });
            t._seats.forEach(seat => {
                const row = webui.create('webui-flex', { role: 'listitem', wrap: '', gap: '2', align: 'center', class: 'pa-1' });
                row.style.borderBottom = '1px solid color-mix(in srgb, currentColor 20%, transparent)';
                const who = webui.create('webui-flex', { column: '', grow: '', align: 'flex-start' });
                Object.assign(who.style, { alignItems: 'flex-start', textAlign: 'start' });
                who.append(webui.create('strong', { text: seat.name }), webui.create('span', { class: 'f-small', text: seat.email || 'You' }));
                row.append(who, webui.create('span', { class: 'f-small', text: seat.isActive ? 'Used this month' : 'Not used this month' }));
                if (seat.isRemoveable) {
                    const remove = webui.create('webui-button', { theme: 'danger', 'start-icon': 'trash', text: 'Remove', 'aria-label': `Remove ${seat.name} from your seats` });
                    remove.addEventListener('click', () => webui.dialog.confirm(webui.escapeHtml(`Remove ${seat.name} from your team? Their private tasks in it stay, but they can't open them unless you add them again.`),
                        () => { t.act(() => ts.api.request('DELETE', 'subscription/seat', { seatId: seat.seatId }), `${seat.name} was removed.`); }));
                    row.appendChild(remove);
                } else {
                    row.appendChild(webui.create('span', { class: 'f-small', text: 'Owner' }));
                }
                list.appendChild(row);
            });
            col.appendChild(list);
            paper.appendChild(col);
            return paper;
        }
    });
}
