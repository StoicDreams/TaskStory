/* Your teams, on Profile and Teams: teams offered to you, the teams you own with their seats, the teams you are in, and
 * making a new one. One Team plan covers every team its owner has, and each person counts once however many they are in.
 * Handing a team to a member takes two steps: its owner offers it, and the member accepts, which needs their own Team plan.
 */
"use strict"
{
    const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
    webui.define('app-teams', {
        preload: 'app:store button flex paper input-text alert link dropdown',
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
        // Runs an API call, then tells the app the teams changed, which loads this list and the title bar's again.
        // handled, when given, can take an error itself, answering true when it did.
        async act(request, success, done = () => true, handled = () => false) {
            const t = this;
            const ts = window.taskStory;
            t._error.removeAttribute('show');
            try {
                await request();
                if (!done()) return;
                webui.alert(webui.escapeHtml(success), 'success');
                ts.emit('teams');
                await ts.sessionChanged();
            } catch (ex) {
                if (!handled(ex)) t.showError(ex);
            }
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
        card(title) {
            const paper = webui.create('webui-paper', { elevation: '10', class: 'pa-2' });
            const col = webui.create('webui-flex', { column: '' });
            if (title) col.appendChild(webui.create('h3', { class: 'my-0', text: title }));
            paper.appendChild(col);
            return [paper, col];
        },
        render(teams, seats, hasTeamPlan) {
            const t = this;
            const frag = document.createDocumentFragment();
            t._error = webui.create('webui-alert', { variant: 'danger' });
            frag.appendChild(t._error);
            teams.filter(team => team.offeredToMe).forEach(team => frag.appendChild(t.offer(team, hasTeamPlan)));
            teams.filter(team => team.isOwner).forEach(team => frag.appendChild(t.owned(team, seats.get(team.id) || [])));
            const joined = teams.filter(team => !team.isOwner);
            if (joined.length) {
                const [paper, col] = t.card('Teams You Are In');
                joined.forEach(team => {
                    col.appendChild(webui.create('strong', { text: team.name }));
                    col.appendChild(webui.create('span', { class: 'f-small', text: `Owner: ${team.ownerName || 'unknown'} · ${plural(team.members, 'member')}` }));
                    if (!team.active) col.appendChild(webui.create('span', { class: 'f-small', text: 'Its Team plan is not active, so its items are read only until it is.' }));
                });
                frag.appendChild(paper);
            }
            if (!teams.length) frag.appendChild(webui.create('p', { class: 'my-0', text: 'You are not on a team yet. A team\'s owner adds a seat for the email of your Stoic Dreams account, and you join the next time you open Task Story.' }));
            frag.appendChild(t.create(hasTeamPlan));
            t.replaceChildren(frag);
        },
        // A team its owner offered to you: accepting makes it yours, paid for by your Team plan.
        offer(team, hasTeamPlan) {
            const t = this;
            const ts = window.taskStory;
            const [paper, col] = t.card(`${team.name}, offered to you`);
            col.appendChild(webui.create('p', { class: 'my-0', text: `${team.ownerName || 'Its owner'} offered you this team. Accept it to become its owner. Your Team plan then pays for its seats, along with your other teams, and ${team.ownerName || 'its owner'} keeps a seat in it.` }));
            const row = webui.create('webui-flex', { wrap: '', align: 'center' });
            if (hasTeamPlan) {
                row.appendChild(t.button('Accept Team', 'primary', 'check', () => t.accept(team), `Accept ${team.name}`));
            } else {
                col.appendChild(webui.create('p', { class: 'my-0 f-small', text: 'Taking over a team needs your own Team plan. Start one in My Subscription, then come back to accept it.' }));
                row.appendChild(webui.create('webui-button', { theme: 'primary', 'start-icon': 'credit-card', text: 'Start a Team Plan', href: '/account/subscription' }));
            }
            col.appendChild(row);
            return paper;
        },
        // A yearly plan is paid for its seats, so when the team adds people to it, the API says how many first, and the team is
        // only taken over once they agree.
        async accept(team) {
            const t = this;
            const ts = window.taskStory;
            const money = value => `$${Number(value).toFixed(2)}`;
            const accept = quote => t.act(() => ts.api.request('POST', 'teams/accept', { teamId: team.id, seats: `${quote.seatsAdded}`, seatPrice: `${quote.seatPrice}` }), `You now own ${team.name}.`, () => true, ex => {
                // The seats it adds changed since they were shown, so show them again.
                if (ex?.status !== 409) return false;
                review();
                return true;
            });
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
            const ts = window.taskStory;
            const [paper, col] = t.card(team.name);
            col.appendChild(webui.create('span', { class: 'f-small', text: `You own this team · ${plural(team.members, 'member')}` }));
            if (!team.active) col.appendChild(webui.create('span', { class: 'f-small', text: 'Your Team plan is not active, so this team\'s items are read only until it is.' }));

            const nameRow = webui.create('webui-flex', { align: 'flex-end', wrap: '' });
            const name = webui.create('webui-input-text', { label: 'Team name', maxlength: '100', helper: 'Everyone with a seat sees this name.' });
            name.value = team.name;
            nameRow.append(name, t.button('Save Name', 'shade', 'save', () => t.act(() => ts.api.request('POST', 'teams/rename', { teamId: team.id, name: name.value }), 'Team name saved.'), `Save the name of ${team.name}`));
            col.appendChild(nameRow);

            col.appendChild(webui.create('h4', { class: 'my-0', text: 'Seats' }));
            col.appendChild(t.seatList(team, seats));
            const addRow = webui.create('webui-flex', { align: 'flex-end', wrap: '' });
            const seatName = webui.create('webui-input-text', { label: 'Seat name', maxlength: '50', helper: 'Name of the person this seat belongs to.' });
            const email = webui.create('webui-input-text', { label: 'Seat email', maxlength: '300', type: 'email', helper: 'Must match the email they use for their Stoic Dreams account.' });
            const addSeat = () => t.act(() => ts.api.request('POST', 'subscription/seat/create', { teamId: team.id, name: seatName.value, email: email.value }), 'Seat added.');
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
            col.appendChild(addRow);
            if (t._yearly) col.appendChild(webui.create('p', { class: 'my-0 f-small', text: t._yearly.paidSeats
                ? `Your yearly plan is paid for ${t._yearly.paidSeats} ${t._yearly.paidSeats === 1 ? 'teammate' : 'teammates'} across your teams, ${t._yearly.nextSeats} taken. You aren't counted. Adding someone beyond those charges you for them for the rest of the year, usually within a few minutes.`
                : 'Your yearly plan has no teammates, so it costs the same as Single Developer Pro. Adding someone charges you for them for the rest of the year, less what is left of what you paid, usually within a few minutes.' }));

            col.appendChild(webui.create('h4', { class: 'my-0', text: 'Hand Over' }));
            col.appendChild(t.handOver(team, seats));

            const del = t.button('Delete Team', 'danger', 'trash', () => webui.dialog.confirm(
                webui.escapeHtml(`Delete ${team.name}? Its projects, problems, solutions, and stories are deleted, with its members' tasks in it. This can't be undone.`),
                () => { t.act(() => ts.api.request('DELETE', 'team', { teamId: team.id }), `${team.name} was deleted.`); }), `Delete ${team.name}`);
            const end = webui.create('webui-flex', { justify: 'flex-end' });
            end.appendChild(del);
            col.appendChild(end);
            return paper;
        },
        // One row per seat that wraps on narrow screens, instead of a table that is cut off on a phone.
        seatList(team, seats) {
            const t = this;
            const ts = window.taskStory;
            const list = webui.create('webui-flex', { column: '', role: 'list', 'aria-label': `Seats in ${team.name}` });
            seats.forEach(seat => {
                const row = webui.create('webui-flex', { role: 'listitem', wrap: '', align: 'center', class: 'pa-1' });
                row.style.borderBottom = '1px solid color-mix(in srgb, currentColor 20%, transparent)';
                const who = webui.create('webui-flex', { column: '', grow: '', align: 'flex-start' });
                Object.assign(who.style, { alignItems: 'flex-start', textAlign: 'start' });
                const note = seat.isRemoveable ? (seat.hasJoined ? seat.email || 'Joined' : `${seat.email} · not joined yet`) : 'You';
                who.append(webui.create('strong', { text: seat.name }), webui.create('span', { class: 'f-small', text: note }));
                row.append(who, webui.create('span', { class: 'f-small', text: seat.isActive ? 'Used this month' : 'Not used this month' }));
                if (seat.isRemoveable) {
                    row.appendChild(t.button('Remove', 'danger', 'trash', () => webui.dialog.confirm(
                        webui.escapeHtml(`Remove ${seat.name} from ${team.name}? Their private tasks in it stay, but they can't open them unless you add them again.`),
                        () => { t.act(() => ts.api.request('DELETE', 'subscription/seat', { seatId: seat.seatId }), `${seat.name} was removed.`); }), `Remove ${seat.name} from ${team.name}`));
                } else {
                    row.appendChild(webui.create('span', { class: 'f-small', text: 'Owner' }));
                }
                list.appendChild(row);
            });
            return list;
        },
        // Offers the team to a member who has joined, or takes the offer back. Nothing changes until they accept.
        handOver(team, seats) {
            const t = this;
            const ts = window.taskStory;
            const col = webui.create('webui-flex', { column: '' });
            if (team.transferTo) {
                col.appendChild(webui.create('p', { class: 'my-0 f-small', text: `You offered this team to ${team.transferTo}. It stays yours until they accept, which needs their own Team plan.` }));
                col.appendChild(t.button('Take Offer Back', 'shade', 'undo', () => t.act(() => ts.api.request('POST', 'teams/transfer', { teamId: team.id, seatId: '' }), 'The offer was taken back.'), `Take back the offer of ${team.name}`));
                return col;
            }
            const members = seats.filter(seat => seat.isRemoveable && seat.hasJoined);
            if (!members.length) {
                col.appendChild(webui.create('p', { class: 'my-0 f-small', text: 'You can hand this team to a member once someone has joined it.' }));
                return col;
            }
            col.appendChild(webui.create('p', { class: 'my-0 f-small', text: 'Offer this team to a member. Once they accept, they own it and pay for it on their Team plan, and you keep a seat in it.' }));
            const row = webui.create('webui-flex', { align: 'flex-end', wrap: '' });
            const pick = webui.create('webui-dropdown', { label: 'New owner', options: JSON.stringify(members.map(seat => ({ id: seat.seatId, display: seat.name }))), value: members[0].seatId });
            row.append(pick, t.button('Offer Team', 'warning', 'share', () => {
                const seat = members.find(m => m.seatId === pick.value) || members[0];
                webui.dialog.confirm(webui.escapeHtml(`Offer ${team.name} to ${seat.name}? Once they accept, they own it and pay for it, and you can't undo that.`),
                    () => { t.act(() => ts.api.request('POST', 'teams/transfer', { teamId: team.id, seatId: seat.seatId }), `${team.name} was offered to ${seat.name}.`); });
            }, `Offer ${team.name} to a member`));
            col.appendChild(row);
            return col;
        },
        // Making a team, for anyone on a Team plan.
        create(hasTeamPlan) {
            const t = this;
            const ts = window.taskStory;
            const [paper, col] = t.card('New Team');
            if (!hasTeamPlan) {
                col.appendChild(webui.create('p', { class: 'my-0', text: 'Making a team needs a Team plan, which covers all of your teams. Each person is counted once, however many of them they are in.' }));
                col.appendChild(webui.create('webui-link', { href: '/account/subscription', text: 'See the plans in My Subscription' }));
                return paper;
            }
            col.appendChild(webui.create('p', { class: 'my-0 f-small', text: 'Your Team plan covers all of your teams, and each person counts once however many of them they are in.' }));
            const row = webui.create('webui-flex', { align: 'flex-end', wrap: '' });
            const name = webui.create('webui-input-text', { label: 'Company | Team', maxlength: '100', helper: 'Everyone with a seat sees this name.' });
            row.append(name, t.button('Create Team', 'primary', 'plus', () => t.act(() => ts.api.request('POST', 'teams/create', { name: name.value }), 'Team created.')));
            col.appendChild(row);
            return paper;
        },
    });
}
