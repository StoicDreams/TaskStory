/* Profile and team settings: the name teammates see, how changes are saved, and your teams (app-teams). The team you
 * work in is chosen in the title bar (app-team-select).
 */
"use strict"
{
    webui.define('app-account', {
        preload: 'app:store app:teams app:panel app:form-row button input-text switch alert',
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
            const mine = webui.create('app-panel', { heading: 'My Profile', note: `Your owner tag is ${me.ownerTag}.` });
            const name = webui.create('webui-input-text', { label: 'Display name', maxlength: '50', compact: '' });
            name.value = me.name;
            const rename = webui.create('webui-button', { theme: 'primary', text: 'Save Name' });
            rename.addEventListener('click', () => t.act(() => ts.saveProfile({ name: name.value, saveMode: me.saveMode }), 'Name saved.'));
            const nameRow = webui.create('app-form-row');
            nameRow.append(name, rename);
            const saveMode = webui.create('webui-switch', { label: 'Saving', options: 'Save explicitly|Save automatically', value: me.saveMode === 'auto' ? 'Save automatically' : 'Save explicitly', theme: 'info' });
            saveMode.addEventListener('change', () => {
                const mode = saveMode.value === 'Save automatically' ? 'auto' : 'explicit';
                if (mode === me.saveMode) return;
                t.act(() => ts.saveProfile({ name: me.name, saveMode: mode }), mode === 'auto' ? 'Changes now save automatically.' : 'Changes now save when you click Save.');
            });
            const saving = webui.create('div');
            saving.append(webui.create('p', { class: 'app-field-label', text: 'How your changes save' }), saveMode);
            mine.append(nameRow, webui.create('p', { class: 'app-note', text: 'Your teammates see this name. Changing it also changes the owner tag on the items you own.' }), saving);

            // Teams
            const teams = webui.create('section', { id: 'teams', 'aria-label': 'Teams' });
            teams.appendChild(webui.create('app-teams'));
            frag.append(mine, teams);

            t.replaceChildren(frag);
        },
        // Your profile beside your teams, and above them without the room.
        shadowTemplate: `
<div class="columns"><slot></slot></div>
<style type="text/css">
:host { display:block; container-type:inline-size; }
.columns { display:grid; grid-template-columns:minmax(0, 1fr); gap:1.25rem; align-items:start; }
@container (min-width: 68rem) {
.columns { grid-template-columns:minmax(20rem, 1fr) minmax(0, 2fr); }
}
</style>
`
    });
}
