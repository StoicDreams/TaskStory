/* Profile and team settings: the name teammates see, how changes are saved, and the team worked in.
 * Teams come from Team plans (see app-subscription): the account whose email has a seat is a member.
 */
"use strict"
{
    webui.define('app-account', {
        preload: 'app:store button flex paper input-text switch alert link',
        constructor() {
            this._unsubs = [];
        },
        connected() {
            const t = this;
            t.listen();
            t.render();
        },
        reconnected() {
            this.listen();
            this.render();
        },
        disconnected() {
            this._unsubs.forEach(fn => { fn(); });
            this._unsubs = [];
        },
        listen() {
            const t = this;
            t._unsubs.forEach(fn => { fn(); });
            t._unsubs = [window.taskStory.on('session', () => t.render())];
        },
        // Each change answers with the new session, which shows the page again.
        async act(change, success) {
            try {
                await change();
                webui.alert(webui.escapeHtml(success), 'success');
            } catch (ex) {
                webui.alert(webui.escapeHtml(window.taskStory.message(ex)), 'danger');
                this.render();
            }
        },
        section(title, note) {
            const paper = webui.create('webui-paper', { elevation: '5', class: 'pa-3 mb-3' });
            const col = webui.create('webui-flex', { column: '', gap: '2' });
            col.appendChild(webui.create('h2', { class: 'my-0', text: title }));
            if (note) col.appendChild(webui.create('p', { class: 'f-small', text: note }));
            paper.appendChild(col);
            return [paper, col];
        },
        async render() {
            const t = this;
            const ts = window.taskStory;
            const render = t._render = {};
            let session, teams;
            try {
                session = await ts.session();
                if (!session.profile) return;
                teams = await ts.api.request('GET', 'teams');
            } catch (ex) {
                if (render === t._render) t.replaceChildren(webui.create('webui-alert', { variant: 'danger', show: '', text: ts.message(ex) }));
                return;
            }
            if (render !== t._render) return;
            const me = session.profile;
            const frag = document.createDocumentFragment();

            // My profile
            const [mine, mineCol] = t.section('My Profile', `Your owner tag is ${me.ownerTag}.`);
            const nameRow = webui.create('webui-flex', { gap: '2', align: 'flex-end', wrap: '' });
            const name = webui.create('webui-input-text', { label: 'Display name', maxlength: '50' });
            name.value = me.name;
            const rename = webui.create('webui-button', { theme: 'primary', text: 'Save Name' });
            rename.addEventListener('click', () => t.act(() => ts.saveProfile({ name: name.value, saveMode: me.saveMode }), 'Name saved.'));
            nameRow.append(name, rename);
            mineCol.appendChild(nameRow);
            mineCol.appendChild(webui.create('p', { class: 'f-small', text: 'Your teammates see this name. Changing it also changes the owner tag on the items you own.' }));
            const saveRow = webui.create('webui-flex', { gap: '2', align: 'center', wrap: '' });
            saveRow.appendChild(webui.create('span', { text: 'Saving:' }));
            const saveMode = webui.create('webui-switch', { label: 'Saving', options: 'Save explicitly|Save automatically', value: me.saveMode === 'auto' ? 'Save automatically' : 'Save explicitly', theme: 'secondary' });
            saveMode.addEventListener('change', () => {
                const mode = saveMode.value === 'Save automatically' ? 'auto' : 'explicit';
                if (mode === me.saveMode) return;
                t.act(() => ts.saveProfile({ name: me.name, saveMode: mode }), mode === 'auto' ? 'Changes now save automatically.' : 'Changes now save when you click Save.');
            });
            saveRow.appendChild(saveMode);
            mineCol.appendChild(saveRow);
            frag.appendChild(mine);

            // Current team
            const [current, currentCol] = t.section('Current Team', 'Projects, problems, solutions, and stories belong to the current team. Tasks always stay private to you.');
            const select = document.createElement('select');
            select.setAttribute('aria-label', 'Current team');
            // Full-size, in the page's font and colors, rather than a small browser default.
            Object.assign(select.style, { font: 'inherit', fontSize: '1rem', color: 'inherit', background: 'var(--color-background)', border: '1px solid currentColor', borderRadius: '4px', padding: '0.35em 0.5em', maxWidth: '24rem' });
            [{ id: '', name: 'Personal space (no team)' }].concat(teams).forEach(team => {
                const o = document.createElement('option');
                o.value = team.id;
                o.innerText = team.name;
                select.appendChild(o);
            });
            select.value = session.team ? session.team.id : '';
            select.addEventListener('change', () => t.act(() => ts.setSession({ teamId: select.value }), 'Current team changed.'));
            currentCol.appendChild(select);
            frag.appendChild(current);

            // Teams
            const [teamsBox, teamsCol] = t.section('Teams', 'Teams come from Team plans. The owner adds a seat for the email of your Stoic Dreams account, and you join the next time you open Task Story.');
            if (!teams.length) teamsCol.appendChild(webui.create('p', { text: 'You are not on a team yet.' }));
            teams.forEach(team => { teamsCol.appendChild(t.teamCard(team)); });
            teamsCol.appendChild(webui.create('webui-link', { href: '/account/subscription', text: 'See your plan and seats in My Subscription' }));
            frag.appendChild(teamsBox);

            t.replaceChildren(frag);
        },
        teamCard(team) {
            const card = webui.create('webui-paper', { elevation: '10', class: 'pa-2' });
            const col = webui.create('webui-flex', { column: '', gap: '1' });
            col.appendChild(webui.create('h3', { class: 'my-0', text: team.name }));
            const who = team.isOwner ? 'You own this team' : `Owner: ${team.ownerName || 'unknown'}`;
            col.appendChild(webui.create('span', { class: 'f-small', text: `${who} · ${team.members} member${team.members === 1 ? '' : 's'}` }));
            if (!team.active) col.appendChild(webui.create('span', { class: 'f-small', text: 'The Team plan is not active, so the team\'s items are read only until it is.' }));
            card.appendChild(col);
            return card;
        }
    });
}
