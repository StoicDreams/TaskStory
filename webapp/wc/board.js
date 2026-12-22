/* A list of items beside the one chosen, with the toggles that narrow the list.
 * <app-board></app-board> switches between Problems, Solutions, and Tasks. <app-board type="project"> shows one type.
 * Only problems and projects are started here. Solutions and tasks are started from the item they belong to (app-item).
 * The tag filter is shared by every board, and each choice is kept for the browser session.
 */
"use strict"
{
    // The narrowest the list and the item can be side by side, in pixels. Below that they show one at a time.
    const PANE_MIN = 300;
    const work = ['problem', 'solution', 'task'];
    const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
    const day = value => new Date(value).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

    webui.define('app-board', {
        preload: 'app:store app:tag-input app:sortable-list app:item button flex alert switch select toggle-icon split-panes input-text',
        attr: ['type'],
        constructor() {
            const t = this;
            t._items = [];
            t._projects = [];
            t._unsubs = [];
        },
        connected() {
            const t = this;
            t._api = window.taskStory.api;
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
            const ts = window.taskStory;
            t._unsubs.forEach(fn => { fn(); });
            t._unsubs = [
                ts.on('filter', () => t.load()),
                ts.on('items', () => t.load()),
                ts.on('quick-tags', () => t.load()),
                ts.on('session', () => { t._api = ts.api; t._opened = false; t.load(); }),
            ];
        },
        fixedType() {
            const type = this.getAttribute('type');
            return window.taskStory.types[type] ? type : '';
        },
        shownType() {
            const kept = window.taskStory.keep.get('show');
            return this.fixedType() || (work.includes(kept) ? kept : work[0]);
        },
        config() { return window.taskStory.types[this.shownType()]; },
        // The statuses chosen, of the ones the type shown has.
        shownStatuses() {
            const kept = window.taskStory.keep.get('statuses');
            const offered = this.config().statuses || [];
            return Array.isArray(kept) ? kept.filter(key => offered.includes(key)) : [];
        },

        build() {
            const t = this;
            const ts = window.taskStory;
            const fixed = t.fixedType();
            const frag = document.createDocumentFragment();
            const bar = webui.create('webui-flex', { wrap: '', align: 'center', class: 'app-board-bar mb-2' });
            if (!fixed) {
                t._show = webui.create('webui-switch', { label: 'Show', options: work.map(key => ts.types[key].plural).join('|'), value: t.config().plural, theme: 'info' });
                t._show.addEventListener('change', () => {
                    const type = work.find(key => ts.types[key].plural === t._show.value);
                    if (type === t.shownType()) return;
                    ts.keep.set('show', type);
                    t.load();
                });
                const show = t.box('Show', t._show);
                show.classList.add('app-board-show');
                bar.append(show);
            }
            if (fixed !== 'project') {
                t._project = webui.create('webui-select', { title: 'Project' });
                t._project.style.minWidth = '12em';
                t._project.addEventListener('change', () => {
                    const project = t._projects.find(p => p.id === t._project.value);
                    const list = ts.filter.get().filter(tag => !tag.startsWith('project:'));
                    ts.filter.set(project ? list.concat(t.projectTag(project)) : list);
                });
                bar.append(t.box('Project', t._project));
            }
            // On a phone the filters are folded behind this button, so the list isn't pushed off the screen (app.css).
            const filters = webui.create('webui-button', { theme: 'shade', 'start-icon': 'filter', text: 'Filters', class: 'app-board-filters', 'aria-expanded': 'false' });
            filters.addEventListener('click', () => { filters.setAttribute('aria-expanded', `${bar.classList.toggle('open')}`); });
            t._statusRow = webui.create('webui-flex', { wrap: '', align: 'center', role: 'group', 'aria-label': 'Show only these statuses' });
            t._statusBox = t.box('Status', t._statusRow);
            t._quickRow = webui.create('webui-flex', { wrap: '', align: 'center', role: 'group', 'aria-label': 'Show only items with these tags' });
            const edit = webui.create('webui-button', { theme: 'shade', 'start-icon': 'tag', text: 'Quick Tags' });
            edit.addEventListener('click', () => t.editQuickTags());
            t._tagged = webui.create('app-tag-input', { placeholder: 'Any other tag' });
            t._tagged.style.maxWidth = '14em';
            t._tagged.addEventListener('tag-add', ev => { ev.preventDefault(); ts.filter.add(ev.detail.tag); });
            t._tagged.addEventListener('tag-remove', ev => { ev.preventDefault(); ts.filter.remove(ev.detail.tag); });
            bar.append(filters, t._statusBox, t.box('Tags', t._quickRow, edit), t.box('Tagged', t._tagged));
            if (fixed === 'story') {
                t._find = webui.create('webui-input-text', { label: 'Find a story' });
                t._find.style.flex = '1 1 14em';
                t._find.style.width = 'auto';
                t._find.style.maxWidth = '24em';
                t._find.addEventListener('input', () => t.renderList());
                bar.append(t._find);
            }
            if (!fixed || fixed === 'problem' || fixed === 'project') {
                const type = fixed || 'problem';
                const add = webui.create('webui-button', { theme: 'primary', 'start-icon': 'plus', text: `New ${ts.types[type].label}` });
                add.style.alignSelf = 'center';
                // On the right, also when it wraps to a line of its own.
                add.style.marginInlineStart = 'auto';
                add.addEventListener('click', () => t.add(type));
                bar.append(add);
            }
            frag.append(bar);

            t._panes = webui.create('webui-split-panes', { fill: '', min: `${PANE_MIN}`, ratio: `${ts.keep.get('ratio') || 0.34}`, show: 'start', 'start-label': 'List', 'end-label': 'Item' });
            // On a phone or in a short window, little is left below the toggles, so the page scrolls instead.
            t._panes.style.minHeight = 'min(80vh, 32em)';
            t._panes.addEventListener('change', ev => { if (ev.target === t._panes && ev.detail) ts.keep.set('ratio', ev.detail.ratio); });
            const start = webui.create('webui-flex', { slot: 'start', column: '', gap: '2', class: 'pa-1' });
            t._error = webui.create('webui-alert', { variant: 'danger' });
            t._list = webui.create('app-sortable-list');
            t._list.addEventListener('select', ev => t.open(t._listType, ev.detail.id));
            t._list.addEventListener('reorder', ev => t.reorder(ev.detail.ids));
            start.append(t._error, t._list);
            t._item = webui.create('app-item', { slot: 'end' });
            t._item.addEventListener('item', ev => {
                t._openId = ev.detail.id;
                t._list.selected = t._openId;
                t._panes.setAttribute('show', 'end');
            });
            t._panes.append(start, t._item);
            frag.append(t._panes);
            t.append(frag);
            // The toggles wrap to more lines as they load and as the window narrows, which moves where the panes start.
            t._barObserver = new ResizeObserver(() => t.fit());
            t._barObserver.observe(bar);
        },
        /** The panes fill what is below them, so they are measured again when what is above them changes. */
        fit() {
            requestAnimationFrame(() => this._panes?.fitHeight?.());
        },
        // A labeled group of toggles, in one row of the toolbar.
        box(label, ...content) {
            const row = webui.create('webui-flex', { align: 'center', class: 'app-board-group' });
            row.append(webui.create('span', { class: 'f-small app-board-label', text: label }), ...content);
            return row;
        },
        projectTag(project) {
            const { tags } = window.taskStory;
            return tags.fromName(project.name, 'project:');
        },
        async load() {
            const t = this;
            const ts = window.taskStory;
            const load = t._load = {};
            const type = t.shownType();
            try {
                const session = await ts.session();
                if (!session.profile) return;
                const [items, projects, quick, tags] = await Promise.all([
                    t._api.request('POST', 'items/query', { type, tags: ts.filter.get(), statuses: t.shownStatuses() }),
                    t._api.request('POST', 'items/query', { type: 'project', tags: [], statuses: [] }),
                    t._api.request('GET', 'quicktags'),
                    t._api.request('GET', 'tags'),
                ]);
                if (load !== t._load) return;
                Object.assign(t, { _items: items, _listType: type, _projects: projects, _quick: quick, _tags: tags });
                t._error.removeAttribute('show');
                t.renderBar();
                t.renderList();
                t.openFirst();
            } catch (ex) {
                if (load !== t._load) return;
                t.showError(ts.message(ex, 'Could not load the list.'));
            }
        },
        // The first item shows with the list when there is room for both, rather than half a page of nothing. Only once, and
        // never over an item that was asked for.
        openFirst() {
            const t = this;
            if (t._opened) return;
            t._opened = true;
            const first = t._items[0];
            if (!first || t._item._item || t._item._opening || t._panes.clientWidth < 2 * PANE_MIN) return;
            t._item.open(t._listType, first.id);
        },
        renderBar() {
            const t = this;
            const ts = window.taskStory;
            const tags = ts.filter.get();
            const offered = t.config().statuses;
            t._statusBox.style.display = offered ? '' : 'none';
            const statuses = t.shownStatuses();
            t.toggles(t._statusRow, (offered || []).map(key => ({ key, label: ts.statusOf(key).label, theme: ts.statusOf(key).theme, on: statuses.includes(key) })), key => {
                const list = t.shownStatuses();
                ts.keep.set('statuses', list.includes(key) ? list.filter(x => x !== key) : list.concat(key));
                t.load();
            });
            t.toggles(t._quickRow, t._quick.map(tag => ({ key: tag, label: tag, theme: ts.tags.theme(tag), on: tags.includes(tag) })), tag => ts.filter.toggle(tag));
            t._tagged.suggestions = t._tags.filter(tag => !tags.includes(tag) && !t._quick.includes(tag));
            // The project and quick tags show in their own boxes, unless the project's tag is not in the list.
            const project = t._projects.find(p => tags.includes(t.projectTag(p)));
            t._tagged.tags = tags.filter(tag => !t._quick.includes(tag) && !(t._project && project && tag === t.projectTag(project)));
            if (t._project) {
                customElements.whenDefined('webui-select').then(() => {
                    t._project.setOptions([{ id: '', display: 'All projects' }].concat(t._projects.map(p => ({ id: p.id, display: p.name }))));
                    t._project.value = project ? project.id : '';
                });
            }
        },
        // Keeps the toggles on the page while only their state changes, so one that was just used keeps focus.
        toggles(row, options, choose) {
            const key = JSON.stringify(options.map(o => o.key));
            if (row._key !== key) {
                row._key = key;
                row.replaceChildren(...options.map(option => {
                    const el = webui.create('webui-toggle-icon', { label: webui.escapeHtml(option.label), 'icon-on': 'check', 'icon-off': 'circle', 'theme-on': option.theme, 'theme-off': 'shade', title: `Show ${option.label}` });
                    el._on = option.on;
                    if (option.on) el.setAttribute('enabled', '');
                    el.addEventListener('change', () => {
                        // Setting its state from here fires change too.
                        if (el.value === el._on) return;
                        el._on = el.value;
                        choose(option.key);
                    });
                    return el;
                }));
                return;
            }
            options.forEach((option, i) => {
                const el = row.children[i];
                if (el._on === option.on) return;
                el._on = option.on;
                el.value = option.on;
            });
        },
        renderList() {
            const t = this;
            const ts = window.taskStory;
            const type = t._listType;
            const c = ts.types[type];
            const find = t._find ? t._find.value.trim().toLowerCase() : '';
            const items = !find ? t._items : t._items.filter(i => [i.name, ...c.fields.map(f => i[f.key])].join('\n').toLowerCase().includes(find));
            const owner = i => `Owner: ${(i.owner || '').replace('person:', '') || 'None'}`;
            const detail = {
                project: i => plural(i.problems.length, 'open problem'),
                problem: i => {
                    const left = i.story.left.length + i.story.othersLeft;
                    const state = i.story.ready ? 'Story ready' : i.solutions.length ? `${plural(i.solutions.length, 'solution')}, ${left} left to finish` : 'No solutions yet';
                    return [i.project?.name, state, owner(i)].filter(Boolean).join(' · ');
                },
                solution: i => [i.problem.name, i.tasks.length && plural(i.tasks.length, 'task'), owner(i)].filter(Boolean).join(' · '),
                task: i => `${i.solution.name} · ${i.problem.name}`,
                story: i => `${day(i.created)} · ${(i.publishedOwner || '').replace('person:', '')}`,
            }[type];
            t._list.setAttribute('label', c.plural);
            t._list.toggleAttribute('nosort', !!c.readOnly || !!find);
            t._list.setAttribute('empty', t.emptyText(c, !!find));
            t._list.items = items.map(i => Object.assign({ id: i.id, label: i.name, detail: detail(i), mark: ts.isFinished(i.status) ? 'done' : i.tags.includes('bug') ? 'bug' : '' },
                i.status ? { badge: ts.statusOf(i.status).label, theme: ts.statusOf(i.status).theme } : {}));
            t._list.selected = t._openId || '';
        },
        emptyText(c, finding) {
            if (finding || window.taskStory.filter.get().length || this.shownStatuses().length) return `No ${c.plural.toLowerCase()} match what is chosen above.`;
            return {
                project: 'No projects yet. Projects are optional, and group the problems of one product.',
                problem: 'No problems yet. Everything starts with one: click New Problem.',
                solution: 'No solutions yet. Open a problem, then propose a solution there.',
                task: 'No tasks yet. Open a solution, then add a task there. Only you see your tasks.',
                story: 'No stories yet. Publish a problem once its solutions are finished.',
            }[c.key];
        },
        open(type, id) {
            const t = this;
            return t._item.open(type, id).then(opened => {
                if (opened) t._panes.setAttribute('show', 'end');
                else t._list.selected = t._openId || '';
            });
        },
        add(type) {
            const t = this;
            const ts = window.taskStory;
            const tags = ts.filter.get();
            const project = t._projects.find(p => tags.includes(t.projectTag(p)));
            // It starts with what the list is showing, so it shows in the list once added.
            t._item.draft(type, { tags: tags.filter(tag => !ts.tags.isAuto(tag)), projectId: type === 'problem' && project ? project.id : '' });
        },
        async reorder(ids) {
            const t = this;
            const ts = window.taskStory;
            try {
                await t._api.request('POST', 'items/sort', { type: t._listType, ids });
                ts.emit('items', { source: t._item });
            } catch (ex) {
                // Back to the order it has.
                t.renderList();
                t.showError(ts.message(ex, 'Could not save the new order.'));
            }
        },
        editQuickTags() {
            const t = this;
            const ts = window.taskStory;
            const input = webui.create('app-tag-input', { label: 'New quick tag', placeholder: 'Type a tag, then press Enter', helper: 'Quick tags are offered above the list and on every item, for everyone in this space.' });
            input.tags = t._quick;
            webui.dialog({
                title: 'Quick Tags',
                content: input,
                confirm: 'Save Quick Tags',
                cancel: 'Cancel',
                onconfirm: async () => {
                    try {
                        await t._api.request('POST', 'quicktags', { tags: input.tags });
                        ts.emit('quick-tags');
                        return true;
                    } catch (ex) {
                        t.showError(ts.message(ex, 'Could not save the quick tags.'));
                        return true;
                    }
                },
            }).catch(() => { });
        },
        showError(message) {
            const t = this;
            t._error.innerText = message;
            t._error.setAttribute('show', '');
        }
    });
}
