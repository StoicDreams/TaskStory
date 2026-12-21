/* Profile and team settings: the name teammates see, how changes are saved, and your teams (app-teams). The team you
 * work in is chosen in the title bar (app-team-select).
 */
"use strict"
{
    webui.define('app-account', {
        preload: 'app:store app:teams button flex paper input-text switch alert link',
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
            let session;
            try {
                session = await ts.session();
                if (!session.profile) return;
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

            // Teams
            const [teamsBox, teamsCol] = t.section('Teams', 'Projects, problems, solutions, and stories belong to the team you work in, which you choose at the top of the page. Tasks always stay private to you.');
            teamsBox.id = 'teams';
            teamsCol.appendChild(webui.create('app-teams'));
            frag.appendChild(teamsBox);

            t.replaceChildren(frag);
        }
    });
}
