/* Profile and team settings: your teams (app-teams), and beside them the name teammates see, how changes are saved, and
 * making a team (app-new-team). The team you work in is chosen in the title bar (app-team-select).
 */
"use strict"
{
    webui.define('app-account', {
        preload: 'app:store app:teams app:new-team app:panel app:form-row button input-text switch alert',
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
        // Each change answers with the new session, which updates the page.
        async act(change, success) {
            const t = this;
            try {
                await change();
                webui.alert(webui.escapeHtml(success), 'success');
            } catch (ex) {
                webui.alert(webui.escapeHtml(window.taskStory.message(ex)), 'danger');
                t._sentName = null;
                t.showSaveMode();
            }
        },
        // Built once and then only updated, so a change made anywhere on the page never clears what is being typed.
        async render() {
            const t = this;
            const ts = window.taskStory;
            const render = t._render = {};
            let session;
            try {
                session = await ts.session();
                if (!session.profile) return;
            } catch (ex) {
                if (render !== t._render) return;
                t._mine = null;
                t.replaceChildren(webui.create('webui-alert', { variant: 'danger', show: '', text: ts.message(ex) }));
                return;
            }
            if (render !== t._render) return;
            const before = t._me;
            t._me = session.profile;
            if (!t._mine) t.build();
            else if (t._name.value.trim() === before.name || t._name.value === t._sentName) t._name.value = t._me.name;
            t._sentName = null;
            t._mine.setAttribute('note', `Your owner tag is ${t._me.ownerTag}.`);
            t.showSaveMode();
        },
        showSaveMode() {
            this._saveMode.value = this._me.saveMode === 'auto' ? 'Save automatically' : 'Save explicitly';
        },
        build() {
            const t = this;
            const ts = window.taskStory;
            t._mine = webui.create('app-panel', { slot: 'side', heading: 'My Profile' });
            t._name = webui.create('webui-input-text', { label: 'Display name', maxlength: '50', compact: '' });
            t._name.value = t._me.name;
            const rename = webui.create('webui-button', { theme: 'primary', text: 'Save Name' });
            rename.addEventListener('click', () => {
                t._sentName = t._name.value;
                t.act(() => ts.saveProfile({ name: t._name.value, saveMode: t._me.saveMode }), 'Name saved.');
            });
            const nameRow = webui.create('app-form-row');
            nameRow.append(t._name, rename);
            t._saveMode = webui.create('webui-switch', { label: 'Saving', options: 'Save explicitly|Save automatically', theme: 'info' });
            t._saveMode.addEventListener('change', () => {
                const mode = t._saveMode.value === 'Save automatically' ? 'auto' : 'explicit';
                if (mode === t._me.saveMode) return;
                t.act(() => ts.saveProfile({ name: t._me.name, saveMode: mode }), mode === 'auto' ? 'Changes now save automatically.' : 'Changes now save when you click Save.');
            });
            const saving = webui.create('div');
            saving.append(webui.create('p', { class: 'app-field-label', text: 'How your changes save' }), t._saveMode);
            t._mine.append(nameRow, webui.create('p', { class: 'app-note', text: 'Your teammates see this name. Changing it also changes the owner tag on the items you own.' }), saving);

            const teams = webui.create('section', { id: 'teams', 'aria-label': 'Teams' });
            teams.appendChild(webui.create('app-teams'));
            t.replaceChildren(teams, t._mine, webui.create('app-new-team', { slot: 'side' }));
        },
        // Your teams, with your profile and making a team to their right, or under them without the room.
        shadowTemplate: `
<div class="columns"><slot></slot><div class="side"><slot name="side"></slot></div></div>
<style type="text/css">
:host { display:block; container-type:inline-size; }
.columns { display:grid; grid-template-columns:minmax(0, 1fr); gap:1.25rem; align-items:start; }
.side { display:flex; flex-direction:column; gap:1.25rem; }
@container (min-width: 60rem) {
.columns { grid-template-columns:minmax(0, 2fr) minmax(23rem, 1fr); }
}
</style>
`
    });
}
