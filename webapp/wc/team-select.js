/* The team you are working in, in the title bar: your personal space and each team you own or have a seat in.
 * Shown on the app's pages once you are signed in and have chosen your name, and in the demo, never on public pages.
 * Choosing another one changes it for the whole app.
 */
"use strict"
{
    const PERSONAL = { id: '', display: 'Personal space' };
    webui.define('app-team-select', {
        preload: 'app:store dropdown',
        constructor() {
            this._unsubs = [];
        },
        connected() {
            const t = this;
            t._select = webui.create('webui-dropdown', { 'aria-label': 'Team you are working in', title: 'Team you are working in' });
            t._select.addEventListener('change', () => t.choose(t._select.value));
            t.appendChild(t._select);
            t.listen();
            t.refresh();
        },
        reconnected() {
            this.listen();
            this.refresh();
        },
        disconnected() {
            this._unsubs.forEach(fn => { fn(); });
            this._unsubs = [];
        },
        listen() {
            const t = this;
            const ts = window.taskStory;
            t._unsubs.forEach(fn => { fn(); });
            t._unsubs = [ts.on('workspace', () => t.refresh()), ts.on('session', () => t.refresh()), ts.on('teams', () => t.refresh())];
        },
        // Lists the teams for the page's workspace, or hides when there is none.
        async refresh() {
            const t = this;
            const ts = window.taskStory;
            const run = t._run = {};
            const session = ts.workspace;
            if (!session?.profile) {
                t.hidden = true;
                return;
            }
            let teams;
            try {
                teams = await ts.api.request('GET', 'teams');
            } catch {
                if (run === t._run) t.hidden = true;
                return;
            }
            if (run !== t._run) return;
            const current = (await ts.session().catch(() => session)).team?.id || '';
            if (run !== t._run) return;
            t._select.setOptions([PERSONAL].concat(teams.map(team => ({ id: team.id, display: team.name }))));
            // While a change is saving, the picker keeps showing the latest choice.
            if (!t._saving) {
                t._current = current;
                t._select.value = current;
            }
            t.hidden = false;
        },
        // Changes are saved one at a time, and the latest choice is the one kept, however quickly they come.
        async choose(teamId) {
            const t = this;
            const ts = window.taskStory;
            t._wanted = teamId || '';
            if (t._saving) return;
            t._saving = true;
            try {
                while (t._wanted !== t._current) {
                    const want = t._wanted;
                    try {
                        await ts.setSession({ teamId: want });
                        t._current = want;
                    } catch (ex) {
                        webui.alert(webui.escapeHtml(ts.message(ex)), 'danger');
                        t._wanted = t._current;
                    }
                }
            } finally {
                t._saving = false;
                t.refresh();
            }
        },
    });
}
