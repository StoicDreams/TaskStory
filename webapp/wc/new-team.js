/* Making a team, on Profile and Teams, for anyone on a Team plan. The team it makes opens in app-teams.
 */
"use strict"
{
    webui.define('app-new-team', {
        preload: 'app:store app:panel app:form-row button input-text alert link',
        constructor() {
            this._unsubs = [];
            this._teams = [];
        },
        connected() {
            const t = this;
            t.build();
            t.listen();
            t.load();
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
        // Built once, so loading again never clears a name being typed.
        build() {
            const t = this;
            t._panel = webui.create('app-panel', { heading: 'New Team', note: 'One Team plan covers all of your teams, and each person counts once however many of them they are in.' });
            t._error = webui.create('webui-alert', { variant: 'danger' });
            t._name = webui.create('webui-input-text', { label: 'Company | Team', compact: '', maxlength: '100' });
            const create = webui.create('webui-button', { theme: 'primary', 'start-icon': 'plus', text: 'Create Team' });
            create.addEventListener('click', () => t.create());
            t._form = webui.create('app-form-row');
            t._form.append(t._name, create);
            t._needsPlan = [webui.create('p', { text: 'Making a team needs a Team plan.' }), webui.create('webui-link', { href: '/account/subscription', text: 'See the plans in My Subscription' })];
            t._panel.appendChild(t._error);
            t.replaceChildren(t._panel);
        },
        async load() {
            const t = this;
            const ts = window.taskStory;
            const load = t._load = {};
            let teams, plans, status;
            try {
                [teams, plans, status] = await Promise.all(['teams', 'plans', 'subscription'].map(path => ts.api.request('GET', path)));
            } catch (ex) {
                if (load === t._load) t.showError(ex);
                return;
            }
            if (load !== t._load) return;
            t._teams = teams;
            const canCreate = ts.isTeamPlan(plans.find(p => p.key === status.currentKey));
            if (canCreate === t._canCreate) return;
            t._canCreate = canCreate;
            t._error.removeAttribute('show');
            t._form.remove();
            t._needsPlan.forEach(el => { el.remove(); });
            t._panel.append(...(canCreate ? [t._form] : t._needsPlan));
        },
        showError(ex) {
            this._error.innerText = window.taskStory.message(ex);
            this._error.setAttribute('show', '');
        },
        // A second click while the first is on its way makes no second team.
        async create() {
            const t = this;
            const ts = window.taskStory;
            if (t._creating) return;
            t._creating = true;
            t._error.removeAttribute('show');
            const name = t._name.value;
            const before = t._teams.map(team => team.id);
            try {
                const teams = await ts.api.request('POST', 'teams/create', { name });
                if (t._name.value === name) t._name.value = '';
                const made = teams.find(team => team.isOwner && !before.includes(team.id));
                if (made) ts.keep.set('account-team', made.id);
                webui.alert('Team created.', 'success');
                ts.emit('teams');
                await ts.sessionChanged();
            } catch (ex) {
                t.showError(ex);
            } finally {
                t._creating = false;
            }
        },
    });
}
