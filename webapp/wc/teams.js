/* Your teams, on Profile and Teams: teams offered to you, the teams you own with a tab each for their seats and settings,
 * and the teams you are in. app-new-team makes one. One Team plan covers every team its owner has, and each person counts
 * once however many they are in.
 * Handing a team to a member takes two steps: its owner offers it, and the member accepts, which needs their own Team plan.
 */
"use strict"
{
    const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
    webui.define('app-teams', {
        preload: 'app:store app:panel app:form-row button flex badge input-text alert dropdown tabs toggle-icon',
        constructor() {
            this._unsubs = [];
            // What was typed and not sent yet, which showing the teams again keeps.
            this._drafts = new Map();
            this._fields = new Map();
            this._sending = new Set();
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
            this._wrapObserver?.disconnect();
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
            let teams, plans, status, seats, billing;
            try {
                [teams, plans, status, billing] = await Promise.all(['teams', 'plans', 'subscription', 'billing'].map(path => ts.api.request('GET', path)));
                const owned = teams.filter(team => team.isOwner);
                seats = await Promise.all(owned.map(team => ts.api.request('GET', 'subscription/seats', { teamId: team.id })));
                seats = new Map(owned.map((team, at) => [team.id, seats[at]]));
            } catch (ex) {
                if (load === t._load) t.replaceChildren(webui.create('webui-alert', { variant: 'danger', show: '', text: ts.message(ex) }));
                return;
            }
            if (load !== t._load) return;
            // A yearly plan paid ahead charges for people added beyond those it was paid for.
            const sub = billing?.subscription;
            t._yearly = sub?.interval === 'year' && sub.status === 'active' && !sub.endsAt ? sub : null;
            const plan = plans.find(p => p.key === status.currentKey);
            t._seatPrice = plan?.yearlyChargePerUser ?? 0;
            t._ownerPrice = plan?.yearlyCharge ?? 0;
            t.render(teams, seats, ts.isTeamPlan(plans.find(p => p.key === status.currentKey)));
        },
        // Sends a change, as [method, path, body], then tells the app the teams changed, which loads this list and the title
        // bar's again. A second click while it is on its way sends nothing. fields are the keys of what was typed for it,
        // cleared once it is saved, unless more was typed since. handled, when given, can take an error itself, answering true
        // when it did.
        async act(call, success, { fields = [], handled = () => false } = {}) {
            const t = this;
            const ts = window.taskStory;
            const sending = JSON.stringify(call);
            if (t._sending.has(sending)) return;
            t._sending.add(sending);
            t._error.removeAttribute('show');
            const sent = fields.map(key => t._drafts.get(key));
            try {
                await ts.api.request(...call);
                fields.forEach((key, at) => { if (t._drafts.get(key) === sent[at]) t.clearField(key); });
                webui.alert(webui.escapeHtml(success), 'success');
                ts.emit('teams');
                await ts.sessionChanged();
            } catch (ex) {
                if (!handled(ex)) t.showError(ex);
            } finally {
                t._sending.delete(sending);
            }
        },
        // A field that keeps what is typed in it when the teams are shown again, until it is sent.
        field(key, value, attributes) {
            const t = this;
            const input = webui.create('webui-input-text', { compact: '', ...attributes });
            input._saved = value;
            input.value = t._drafts.get(key) ?? value;
            input.addEventListener('input', () => {
                if (input.value === value) t._drafts.delete(key);
                else t._drafts.set(key, input.value);
            });
            t._fields.set(key, input);
            return input;
        },
        clearField(key) {
            this._drafts.delete(key);
            const input = this._fields.get(key);
            if (input) input.value = input._saved;
        },
        // Shows new content, with the cursor left where it was typing.
        show(frag) {
            const t = this;
            const inner = input => input?.shadowRoot?.querySelector('input');
            const typing = [...t._shownFields || []].find(([, input]) => input === document.activeElement);
            const at = inner(typing?.[1])?.selectionStart;
            t.replaceChildren(frag);
            t._shownFields = t._fields;
            const next = typing && inner(t._fields.get(typing[0]));
            if (!next) return;
            next.focus();
            // An email field has no selection to read or set.
            if (typeof at === 'number') next.setSelectionRange(at, at);
        },
        showError(ex) {
            const t = this;
            t._error.innerText = window.taskStory.message(ex);
            t._error.setAttribute('show', '');
            t._error.scrollIntoView?.({ block: 'nearest' });
        },
        button(text, theme, icon, handler, label) {
            const button = webui.create('webui-button', { theme, 'start-icon': icon, text, ...(label ? { 'aria-label': label } : {}) });
            button.addEventListener('click', handler);
            return button;
        },
        card(heading, note = '') {
            return webui.create('app-panel', { heading, note });
        },
        note(text) {
            return webui.create('p', { class: 'app-note', text });
        },
        // A titled part of a team's panel.
        block(title, ...content) {
            const part = webui.create('section', { class: 'app-part' });
            part.append(webui.create('h3', { text: title }), ...content);
            return part;
        },
        render(teams, seats, hasTeamPlan) {
            const t = this;
            const frag = document.createDocumentFragment();
            t._fields = new Map();
            t._error = webui.create('webui-alert', { variant: 'danger' });
            frag.appendChild(t._error);
            teams.filter(team => team.offeredToMe).forEach(team => { frag.appendChild(t.offer(team, hasTeamPlan)); });
            const owned = teams.filter(team => team.isOwner);
            if (owned.length) frag.appendChild(t.tabs(owned, seats));
            const joined = teams.filter(team => !team.isOwner);
            if (joined.length) {
                const card = t.card('Teams You Are In');
                joined.forEach(team => {
                    const row = webui.create('div', { class: 'app-part' });
                    row.append(webui.create('strong', { text: team.name }), t.note(`Owner: ${team.ownerName || 'unknown'} · ${plural(team.members, 'member')}`));
                    if (!team.active) row.append(t.note('Its Team plan is not active, so its items are read only until it is.'));
                    card.appendChild(row);
                });
                frag.appendChild(card);
            }
            if (!teams.length) {
                const card = t.card('Your Teams');
                card.appendChild(t.note('You are not on a team yet. A team\'s owner adds a seat for the email of your Stoic Dreams account, and you join the next time you open Task Story.'));
                frag.appendChild(card);
            }
            t.show(frag);
        },
        // The teams you own, with a tab each. The one shown stays shown, and a team just made opens (app-new-team). A toggle
        // moves the tabs between the top and the side, and the choice is kept. Narrow windows only have room for the top.
        tabs(owned, seats) {
            const t = this;
            const ts = window.taskStory;
            const shown = Math.max(0, owned.findIndex(team => team.id === ts.keep.get('account-team')));
            const tabs = webui.create('webui-tabs', { theme: 'shade', 'tab-display': 'label', index: `${shown}` });
            const vertical = ts.keep.get('account-tabs-vertical') === true;
            tabs.toggleAttribute('vertical', vertical);
            const toggle = webui.create('webui-toggle-icon', {
                slot: 'label', 'icon-on': 'drawer|rotate:180', 'icon-off': 'drawer|rotate:90',
                'title-on': 'Show teams across the top', 'title-off': 'Show teams down the side', ...(vertical ? { enabled: 'true' } : {}),
            });
            toggle.addEventListener('change', () => {
                // It also reports the state it starts in.
                if (tabs.hasAttribute('vertical') === toggle.value) return;
                tabs.setVertical(toggle.value);
                ts.keep.set('account-tabs-vertical', toggle.value);
            });
            tabs.append(toggle);
            owned.forEach(team => {
                const tab = webui.create('webui-button', { slot: 'tabs', text: team.name });
                tab.addEventListener('click', () => ts.keep.set('account-team', team.id));
                const content = t.owned(team, seats.get(team.id) || []);
                content.setAttribute('slot', 'content');
                tabs.append(tab, content);
            });
            // Tabs on more than one row can't all join the panel, so app.css shows those another way.
            t._wrapObserver?.disconnect();
            t._wrapObserver = new ResizeObserver(() => {
                const across = !tabs.hasAttribute('vertical') || tabs.hasAttribute('narrow');
                const tops = across && tabs.tabButtons?.().map(tab => tab.offsetTop) || [];
                const wrapped = tops.some(top => top !== tops[0]);
                requestAnimationFrame(() => tabs.toggleAttribute('wrapped', wrapped));
            });
            t._wrapObserver.observe(tabs);
            return tabs;
        },
        // A team its owner offered to you: accepting makes it yours, paid for by your Team plan.
        offer(team, hasTeamPlan) {
            const t = this;
            const card = t.card(`${team.name}, offered to you`);
            card.appendChild(webui.create('p', { text: `${team.ownerName || 'Its owner'} offered you this team. Accept it to become its owner. Your Team plan then pays for its seats, along with your other teams, and ${team.ownerName || 'its owner'} keeps a seat in it.` }));
            const row = webui.create('webui-flex', { wrap: '', align: 'center' });
            if (hasTeamPlan) {
                row.appendChild(t.button('Accept Team', 'primary', 'check', () => t.accept(team), `Accept ${team.name}`));
            } else {
                card.appendChild(webui.create('p', { class: 'app-note', text: 'Taking over a team needs your own Team plan. Start one in My Subscription, then come back to accept it.' }));
                row.appendChild(webui.create('webui-button', { theme: 'primary', 'start-icon': 'credit-card', text: 'Start a Team Plan', href: '/account/subscription' }));
            }
            card.appendChild(row);
            return card;
        },
        // A yearly plan is paid for its seats, so when the team adds people to it, the API says how many first, and the team is
        // only taken over once they agree.
        async accept(team) {
            const t = this;
            const ts = window.taskStory;
            const money = value => `$${Number(value).toFixed(2)}`;
            const accept = quote => {
                ts.keep.set('account-team', team.id);
                return t.act(['POST', 'teams/accept', { teamId: team.id, seats: `${quote.seatsAdded}`, seatPrice: `${quote.seatPrice}` }], `You now own ${team.name}.`, {
                    handled: ex => {
                        // The seats it adds changed since they were shown, so show them again.
                        if (ex?.status !== 409) return false;
                        review();
                        return true;
                    }
                });
            };
            const review = async () => {
                let quote;
                try {
                    quote = await ts.api.request('GET', 'teams/accept', { teamId: team.id });
                } catch (ex) {
                    t.showError(ex);
                    return;
                }
                if (!quote.seatsAdded) {
                    accept(quote);
                    return;
                }
                const seats = `${quote.seatsAdded} ${quote.seatsAdded === 1 ? 'seat' : 'seats'}`;
                const until = quote.renewsAt ? ` until it renews on ${new Date(quote.renewsAt).toLocaleDateString()}` : '';
                webui.dialog.confirm(webui.escapeHtml(`Taking over ${team.name} adds ${seats} to your yearly plan, at ${money(quote.seatPrice)} a year each. About ${money(quote.charge)} is charged now for the rest of the year${until}.`), () => { accept(quote); });
            };
            await review();
        },
        // A team you own: its name, seats, handing it to a member, and deleting it.
        owned(team, seats) {
            const t = this;
            const card = webui.create('section', { class: 'app-team', 'aria-label': team.name });
            card.appendChild(t.note(`You own this team · ${plural(team.members, 'member')}`));
            if (!team.active) card.appendChild(t.note('Your Team plan is not active, so this team\'s items are read only until it is.'));

            card.appendChild(t.block('Seats', t.seatList(team, seats)));
            const addRow = webui.create('app-form-row');
            const seatName = t.field(`${team.id} seat name`, '', { label: 'Seat name', maxlength: '50', helper: 'Name of the person this seat belongs to.' });
            const email = t.field(`${team.id} seat email`, '', { label: 'Seat email', maxlength: '300', type: 'email', helper: 'Must match the email they use for their Stoic Dreams account.' });
            const addSeat = () => t.act(['POST', 'subscription/seat/create', { teamId: team.id, name: seatName.value, email: email.value }], 'Seat added.', { fields: [`${team.id} seat name`, `${team.id} seat email`] });
            addRow.append(seatName, email, t.button('Add Seat', 'primary', 'plus', () => {
                // Every seat beyond those a yearly plan was paid for is charged at once, so that is agreed to first. Someone
                // already in another of your teams adds nothing.
                const yearly = t._yearly;
                if (!yearly || yearly.nextSeats < yearly.paidSeats) {
                    addSeat();
                    return;
                }
                const who = seatName.value.trim() || 'this person';
                const price = `$${Number(t._seatPrice).toFixed(2)}`;
                // With no teammates, the plan is at Single Developer Pro's price, and the first one moves it to a seat each.
                webui.dialog.confirm(webui.escapeHtml(yearly.paidSeats
                    ? `Your yearly plan is paid for ${yearly.paidSeats} ${yearly.paidSeats === 1 ? 'teammate' : 'teammates'}, and all of them are taken. Unless ${who} is already in one of your teams, adding them charges ${price} a year for one more seat, for the rest of the year, within a few minutes.`
                    : `Your yearly plan has no teammates, so it costs $${Number(t._ownerPrice).toFixed(2)} a year. Adding ${who} makes it ${price} a year for each teammate, charged for the rest of the year less what is left of what you paid, within a few minutes.`), () => { addSeat(); });
            }, `Add a seat to ${team.name}`));
            const add = t.block('Add a Seat', addRow, t.note('Use the email of their Stoic Dreams account. They join the next time they open Task Story.'));
            if (t._yearly) add.appendChild(t.note(t._yearly.paidSeats
                ? `Your yearly plan is paid for ${t._yearly.paidSeats} ${t._yearly.paidSeats === 1 ? 'teammate' : 'teammates'} across your teams, ${t._yearly.nextSeats} taken. You aren't counted. Adding someone beyond those charges you for them for the rest of the year, usually within a few minutes.`
                : 'Your yearly plan has no teammates, so it costs the same as Single Developer Pro. Adding someone charges you for them for the rest of the year, less what is left of what you paid, usually within a few minutes.'));
            card.appendChild(add);

            const nameRow = webui.create('app-form-row');
            const name = t.field(`${team.id} name`, team.name, { label: 'Team name', maxlength: '100' });
            nameRow.append(name, t.button('Save Name', 'shade', 'save', () => t.act(['POST', 'teams/rename', { teamId: team.id, name: name.value }], 'Team name saved.', { fields: [`${team.id} name`] }), `Save the name of ${team.name}`));
            card.appendChild(t.block('Name', nameRow));

            card.appendChild(t.block('Hand Over', t.handOver(team, seats)));

            const del = t.button('Delete Team', 'danger', 'trash', () => webui.dialog.confirm(
                webui.escapeHtml(`Delete ${team.name}? Its projects, problems, solutions, and stories are deleted, with its members' tasks in it. This can't be undone.`),
                () => { t.act(['DELETE', 'team', { teamId: team.id }], `${team.name} was deleted.`); }), `Delete ${team.name}`);
            const end = webui.create('div', { class: 'app-split' });
            end.append(t.note('Deletes its projects, problems, solutions, and stories, with its members\' tasks in it.'), del);
            card.appendChild(t.block('Delete', end));
            return card;
        },
        // One row per seat that wraps on narrow screens, instead of a table that is cut off on a phone.
        seatList(team, seats) {
            const t = this;
            const list = webui.create('div', { class: 'app-seats', role: 'list', 'aria-label': `Seats in ${team.name}` });
            seats.forEach(seat => {
                const row = webui.create('div', { class: 'app-seat', role: 'listitem' });
                const who = webui.create('div', { class: 'app-seat-who' });
                const note = seat.isRemoveable ? (seat.hasJoined ? seat.email || 'Joined' : `${seat.email} · not joined yet`) : 'You';
                who.append(webui.create('strong', { text: seat.name }), webui.create('span', { class: 'app-note', text: note }));
                row.append(
                    webui.create('span', { class: 'app-seat-initial', 'aria-hidden': 'true', text: (seat.name || '?').trim().charAt(0).toUpperCase() }),
                    who,
                    webui.create('span', { class: seat.isActive ? 'app-pill on' : 'app-pill', text: seat.isActive ? 'Used this month' : 'Not used this month' }),
                );
                if (seat.isRemoveable) {
                    row.appendChild(t.button('Remove', 'shade', 'trash', () => webui.dialog.confirm(
                        webui.escapeHtml(`Remove ${seat.name} from ${team.name}? Their private tasks in it stay, but they can't open them unless you add them again.`),
                        () => { t.act(['DELETE', 'subscription/seat', { seatId: seat.seatId }], `${seat.name} was removed.`); }), `Remove ${seat.name} from ${team.name}`));
                } else {
                    row.appendChild(webui.create('span', { class: 'app-pill', text: 'Owner' }));
                }
                list.appendChild(row);
            });
            return list;
        },
        // Offers the team to a member who has joined, or takes the offer back. Nothing changes until they accept.
        handOver(team, seats) {
            const t = this;
            const col = webui.create('div', { class: 'app-part-body' });
            if (team.transferTo) {
                col.appendChild(webui.create('p', { class: 'app-note', text: `You offered this team to ${team.transferTo}. It stays yours until they accept, which needs their own Team plan.` }));
                col.appendChild(t.button('Take Offer Back', 'shade', 'undo', () => t.act(['POST', 'teams/transfer', { teamId: team.id, seatId: '' }], 'The offer was taken back.'), `Take back the offer of ${team.name}`));
                return col;
            }
            const members = seats.filter(seat => seat.isRemoveable && seat.hasJoined);
            if (!members.length) {
                col.appendChild(webui.create('p', { class: 'app-note', text: 'You can hand this team to a member once someone has joined it.' }));
                return col;
            }
            col.appendChild(webui.create('p', { class: 'app-note', text: 'Offer this team to a member. Once they accept, they own it and pay for it on their Team plan, and you keep a seat in it.' }));
            const row = webui.create('app-form-row');
            const pick = webui.create('webui-dropdown', { label: 'New owner', options: JSON.stringify(members.map(seat => ({ id: seat.seatId, display: seat.name }))), value: members[0].seatId });
            row.append(pick, t.button('Offer Team', 'warning', 'share', () => {
                const seat = members.find(m => m.seatId === pick.value) || members[0];
                webui.dialog.confirm(webui.escapeHtml(`Offer ${team.name} to ${seat.name}? Once they accept, they own it and pay for it, and you can't undo that.`),
                    () => { t.act(['POST', 'teams/transfer', { teamId: team.id, seatId: seat.seatId }], `${team.name} was offered to ${seat.name}.`); });
            }, `Offer ${team.name} to a member`));
            col.appendChild(row);
            return col;
        },
    });
}
