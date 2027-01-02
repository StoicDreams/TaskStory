/* One item: reading it, editing it, and the next step for it.
 * open(type, id) shows an item, draft(type, details) starts a new one, and clear() shows the empty message.
 * A solution is drafted from its problem and a task from its solution, by the buttons of the Next Step box, so links are
 * made here and never by hand. Fires "item" (detail.type and detail.id) when it shows another item.
 * Text, tags, and the project are saved with Save, or automatically, depending on the profile. A status is saved at once.
 * Requests that change the item go one at a time, so a slow answer never puts back what a later one changed.
 */
"use strict"
{
    const AUTOSAVE_DELAY = 1200;
    const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
    // The name in a person: tag, such as alex from person:alex. Empty for no one.
    const personName = tag => (tag || '').replace('person:', '');
    const views = { Editor: 'editor', Both: 'both', Rendered: 'rendered' };

    webui.define('app-item', {
        preload: 'app:store app:tag-input app:markdown-editor app:sortable-list app:story-publisher button flex alert tabs input-text switch select toggle-icon icon',
        constructor() {
            const t = this;
            t._item = null;
            t._savedJson = '';
            t._quick = [];
            t._unsubs = [];
            // An item can be asked for before connected has run, which waits for the components this one uses.
            t._whenReady = new Promise(resolve => { t._ready = resolve; });
        },
        connected() {
            const t = this;
            t._api = window.taskStory.api;
            t.listen();
            if (!t._item) t.clear();
            t._ready();
        },
        reconnected() {
            this.listen();
            this.refresh();
        },
        disconnected() {
            const t = this;
            t._unsubs.forEach(fn => { fn(); });
            t._unsubs = [];
            // Leaving the page keeps what autosave had not saved yet.
            if (t._autosaveTimer) t.save(true);
        },
        listen() {
            const t = this;
            const ts = window.taskStory;
            t._unsubs.forEach(fn => { fn(); });
            t._unsubs = [
                ts.on('items', detail => { if (!detail || detail.source !== t) t.refresh(); }),
                ts.on('quick-tags', () => t.refresh()),
                ts.on('filter', () => t.renderFilter()),
                ts.on('session', () => { t._api = ts.api; t._opening = null; t.clear(); }),
            ];
        },

        // Showing items ---------------------------------------------------------
        async open(type, id) {
            const t = this;
            if (t._item && t._item.id === id) {
                t._opening = null;
                return true;
            }
            const item = await t.replace(type, () => t._api.request('GET', 'item', { itemId: id }), 'Could not open this item.');
            if (item) t.show(item);
            return !!item;
        },
        /**
         * Reads what is needed to show another item, and answers with what load does. Answers null when it should not be
         * shown: the person is keeping their changes to this one, another was asked for meanwhile, or it could not be read.
         */
        async replace(type, load, fallback) {
            const t = this;
            const ts = window.taskStory;
            const opening = t._opening = {};
            await t._whenReady;
            if (!(await t.leave())) return null;
            const left = t._item && t.json();
            try {
                const [item, session, quick, projects] = await Promise.all([load(), ts.session(), t._api.request('GET', 'quicktags'), t.loadProjects(type)]);
                // Anything written while this was on its way is asked about too.
                if (t._opening === opening && t._item && t.json() !== left && !(await t.leave())) return null;
                if (t._opening !== opening) return null;
                Object.assign(t, { _session: session, _quick: quick, _projects: projects });
                return item;
            } catch (ex) {
                if (t._opening === opening) t.clear(ts.message(ex, fallback));
                return null;
            }
        },
        /** Starts a new item. details: problem for a solution, solution for a task, and tags or project for a problem. */
        async draft(type, details = {}) {
            const t = this;
            const ts = window.taskStory;
            if (!(await t.replace(type, () => true, 'Could not start a new item.'))) return false;
            const item = Object.assign({ id: '', type, name: '', tags: [], canEdit: true, status: ts.types[type].firstStatus || '' }, details);
            ts.types[type].fields.forEach(f => { item[f.key] = ''; });
            t.show(item);
            // The component itself takes no focus, so its text box gets it.
            t._name.shadowRoot?.querySelector('input')?.focus();
            return true;
        },
        show(item) {
            const t = this;
            t._item = t.working(item);
            t._savedJson = t.json();
            t.build();
            t.render(true);
            t.dispatchEvent(new CustomEvent('item', { bubbles: true, detail: { type: item.type, id: item.id } }));
        },
        loadProjects(type) {
            return type === 'problem' ? this._api.request('POST', 'items/query', { type: 'project', tags: [], statuses: [] }) : Promise.resolve(null);
        },
        clear(message) {
            const t = this;
            clearTimeout(t._autosaveTimer);
            t._autosaveTimer = 0;
            t._item = null;
            t._savedJson = '';
            const empty = webui.create('div', { class: 'app-empty' });
            empty.append(webui.create('webui-icon', { icon: 'list' }), webui.create('p', { class: 'my-0', text: message || 'Choose an item to see it here.' }));
            t.replaceChildren(empty);
        },
        /** Reads the item again after something else changed, keeping any text not saved yet. */
        async refresh() {
            const t = this;
            const { _item: item } = t;
            if (!item?.id) return;
            try {
                const [latest, quick, projects] = await Promise.all([t._api.request('GET', 'item', { itemId: item.id }), t._api.request('GET', 'quicktags'), t.loadProjects(item.type)]);
                if (t._item !== item) return;
                t._quick = quick;
                t._projects = projects;
                t.take(latest);
            } catch (ex) {
                if (t._item !== item) return;
                // What is written here is kept when the item could not be read, such as while offline.
                if (ex.status === 404) t.clear('This item was deleted or published.');
                else t.showError(window.taskStory.message(ex));
            }
        },
        // Takes what the API answered, without losing edits made since it was asked.
        take(latest) {
            const t = this;
            const edits = t.isPending() ? t.snapshot() : null;
            t._item = t.working(latest);
            t._savedJson = t.json();
            if (edits) t.apply(edits);
            t.render(!edits);
        },
        // The item being edited keeps its own tags apart from the ones the API writes.
        working(item) {
            const { tags } = window.taskStory;
            return Object.assign({}, item, {
                labels: item.type === 'story' ? [] : item.tags.filter(tag => !tags.isAuto(tag)),
                projectId: item.projectId || (item.project ? item.project.id : ''),
            });
        },
        snapshot() {
            const item = this._item;
            const copy = { id: item.id, name: item.name, tags: item.labels.slice(), projectId: item.projectId };
            this.config().fields.forEach(f => { copy[f.key] = item[f.key] || ''; });
            return copy;
        },
        apply(edits) {
            const { tags, ...rest } = edits;
            Object.assign(this._item, rest, { labels: tags });
        },
        json() { return JSON.stringify(this.snapshot()); },
        config() { return window.taskStory.types[this._item.type]; },
        isPending() { return !!this._item && this._item.type !== 'story' && this.json() !== this._savedJson; },
        isAuto() { return !!this._session && !!this._session.profile && this._session.profile.saveMode === 'auto'; },
        /** True once the item can be replaced: its changes are saved, or the person agreed to lose them. */
        async leave() {
            const t = this;
            if (!t.isPending()) return true;
            if (t.isAuto() && t._item.id) {
                await t.save(true);
                if (!t.isPending()) return true;
            }
            return new Promise(resolve => {
                webui.dialog.confirm(`You have unsaved changes to this ${t.config().label.toLowerCase()}. Discard them?`, () => { resolve(true); }, () => resolve(false));
            });
        },

        // Building --------------------------------------------------------------
        build() {
            const t = this;
            const c = t.config();
            t._editors = {};
            t._error = webui.create('webui-alert', { variant: 'danger' });
            const col = webui.create('webui-flex', { column: '', gap: '12', class: 'pa-2' });
            if (c.readOnly) col.append(t.buildTitle(c), t._error, t.buildStory());
            else {
                t._next = webui.create('div', { role: 'region', 'aria-label': 'Next step' });
                t._place = webui.create('webui-flex', { wrap: '' });
                t._linked = webui.create('div');
                col.append(t.buildName(c), t._error, t._place, t._next, t.buildDetails(c), t._linked, t.buildFields(c));
            }
            col.append(t.buildActions(c));
            t.replaceChildren(col);
        },
        buildTitle(c) {
            const t = this;
            const row = webui.create('webui-flex', { wrap: '', align: 'center' });
            row.append(webui.create('webui-icon', { icon: c.icon }), webui.create('h2', { class: 'my-0', text: t._item.name }), webui.create('webui-flex', { grow: '' }));
            row.append(webui.create('span', { class: 'f-small', text: `Published by ${(t._item.publishedOwner || '').replace('person:', '')}, ${new Date(t._item.created).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}` }));
            return row;
        },
        buildName(c) {
            const t = this;
            const row = webui.create('webui-flex', { wrap: '', align: 'center' });
            const box = webui.create('webui-flex', { grow: '', column: '' });
            box.style.minWidth = 'min(100%, 220px)';
            t._name = webui.create('webui-input-text', { label: `${c.label} name`, maxlength: '200', 'start-icon': c.icon });
            t._name.addEventListener('input', () => {
                t._item.name = t._name.value;
                t.changed();
            });
            box.append(t._name);
            t._status = webui.create('span', { class: 'f-small', role: 'status' });
            t._undoBtn = t.button('Undo', { theme: 'warning', 'start-icon': 'undo' }, () => t.undo());
            t._saveBtn = t.button(t._item.id ? `Save ${c.label}` : `Add ${c.label}`, { 'end-icon': 'save' }, () => t.save());
            row.append(box, t._status, t._undoBtn, t._saveBtn);
            return row;
        },
        // Status, project, tags, and owner, side by side and wrapping.
        buildDetails(c) {
            const t = this;
            const ts = window.taskStory;
            const row = webui.create('webui-flex', { wrap: '', align: 'flex-end' });
            if (c.statuses) {
                t._statusSelect = webui.create('webui-select', { label: 'Status', title: 'Status' });
                t._statusSelect.setOptions?.(t.statusOptions(c));
                t._statusSelect.addEventListener('change', () => t.setStatus(t._statusSelect.value));
                row.append(t._statusSelect);
            }
            if (c.key === 'problem') {
                t._projectSelect = webui.create('webui-select', { label: 'Project', title: 'Project' });
                t._projectSelect.addEventListener('change', () => {
                    if (t._projectSelect.value === t._item.projectId) return;
                    t._item.projectId = t._projectSelect.value;
                    t.changed();
                });
                row.append(t._projectSelect);
            }
            t._quickRow = webui.create('webui-flex', { wrap: '', align: 'center', role: 'group', 'aria-label': 'Quick tags' });
            t._tagInput = webui.create('app-tag-input', { label: 'Tags', placeholder: 'Type a tag, then press Enter' });
            t._tagInput.style.flex = '1 1 260px';
            t._tagInput.addEventListener('tag-add', ev => {
                ev.preventDefault();
                const { tag } = ev.detail;
                if (ts.tags.isAuto(tag)) {
                    t.showError(`Task Story sets ${ts.tags.prefixOf(tag)} tags for you, from the item's links and owner.`);
                    return;
                }
                t.setLabels(t._item.labels.filter(x => x !== tag).concat(tag));
            });
            t._tagInput.addEventListener('tag-remove', ev => {
                ev.preventDefault();
                t.setLabels(t._item.labels.filter(x => x !== ev.detail.tag));
            });
            row.append(t._quickRow, t._tagInput);
            t._owner = webui.create('webui-flex', { wrap: '', align: 'center' });
            // Outlined, so the two read as separate labels.
            t._ownerText = webui.create('webui-badge', { outlined: '' });
            t._createdText = webui.create('webui-badge', { outlined: '' });
            t._takeBtn = t.button('Take Ownership', { theme: 'info', 'start-icon': 'user-check' }, () => t.act(() => t._api.request('POST', 'item/own', { itemId: t._item.id })));
            t._returnBtn = t.button('Return Ownership', { theme: 'info', 'start-icon': 'reply' }, () => t.act(() => t._api.request('POST', 'item/return', { itemId: t._item.id })));
            t._owner.append(t._ownerText, t._createdText, t._takeBtn, t._returnBtn);
            row.append(t._owner);
            return row;
        },
        statusOptions(c) {
            const ts = window.taskStory;
            return c.statuses.map(key => ({ id: key, display: ts.statusOf(key).label }));
        },
        buildFields(c) {
            const t = this;
            const editor = f => {
                const content = webui.create('webui-flex', { column: '', gap: '2' });
                content.append(webui.create('span', { class: 'f-small', text: f.prompt }));
                const ed = webui.create('app-markdown-editor', { label: f.label, placeholder: 'Supports Markdown', view: t.view() });
                ed.addEventListener('input', () => {
                    t._item[f.key] = ed.value;
                    t.changed();
                });
                t._editors[f.key] = ed;
                content.append(ed);
                return content;
            };
            if (c.fields.length === 1) {
                t._overview = null;
                return editor(c.fields[0]);
            }
            // An item with something written opens on everything it says, and a new one on its first field.
            const written = c.fields.some(f => `${t._item[f.key] || ''}`.trim());
            const tabs = webui.create('webui-tabs', { theme: 'shade', 'tab-display': 'label', index: written ? '0' : '1' });
            t._overview = webui.create('div', { slot: 'content', class: 'markdown' });
            tabs.append(webui.create('webui-button', { slot: 'tabs', text: 'Overview' }), t._overview);
            c.fields.forEach(f => {
                const content = editor(f);
                content.setAttribute('slot', 'content');
                tabs.append(webui.create('webui-button', { slot: 'tabs', text: f.label }), content);
            });
            return tabs;
        },
        buildStory() {
            const t = this;
            const ts = window.taskStory;
            const col = webui.create('webui-flex', { column: '', gap: '2' });
            const tags = webui.create('app-tag-input', { label: 'Tags', readonly: '' });
            tags.tags = t._item.tags;
            col.append(tags);
            t.config().fields.forEach(f => {
                const body = webui.create('div', { class: 'markdown' });
                body.innerHTML = ts.renderMarkdown(t._item[f.key]) || '<p>None</p>';
                col.append(webui.create('h3', { class: 'my-1', text: f.label }), body);
            });
            return col;
        },
        buildActions(c) {
            const t = this;
            const ts = window.taskStory;
            const row = webui.create('webui-flex', { wrap: '', align: 'center' });
            if (!c.readOnly) {
                const view = webui.create('webui-switch', { label: 'View', options: Object.keys(views).join('|'), value: Object.keys(views).find(key => views[key] === t.view()), theme: 'secondary' });
                view.addEventListener('change', () => {
                    ts.keep.set('view', views[view.value]);
                    Object.values(t._editors).forEach(ed => { ed.setAttribute('view', t.view()); });
                });
                row.append(view);
            }
            row.append(webui.create('webui-flex', { grow: '' }));
            t._saved = [
                t.button('Copy Markdown', { theme: 'shade', 'start-icon': 'code' }, () => t.copy(false)),
                t.button('Copy HTML', { theme: 'shade', 'start-icon': 'copy' }, () => t.copy(true)),
            ];
            if (c.prefix) {
                // Narrows every list to what belongs to this item.
                t._filterToggle = webui.create('webui-toggle-icon', { label: 'Show only its items', 'icon-on': 'filter|fill', 'icon-off': 'filter', 'theme-on': 'info', 'theme-off': 'shade' });
                t._filterToggle.addEventListener('change', () => {
                    if (t._filterToggle.value !== ts.filter.has(t.ownTag())) ts.filter.toggle(t.ownTag());
                });
                t._saved.unshift(t._filterToggle);
            }
            t._deleteBtn = t.button('Delete', { theme: 'danger', 'start-icon': 'trash' }, () => t.deleteItem());
            row.append(...t._saved, t._deleteBtn);
            return row;
        },
        button(text, attributes, handler) {
            const btn = webui.create('webui-button', Object.assign({ text }, attributes));
            btn.addEventListener('click', handler);
            return btn;
        },
        view() { return window.taskStory.keep.get('view') || 'both'; },
        // The tag of the saved name, since that is the one other items carry.
        ownTag() {
            const item = this._item;
            const prefix = this.config().prefix;
            return prefix ? item.tags.find(tag => tag.startsWith(prefix)) || '' : '';
        },

        // Rendering -------------------------------------------------------------
        render(fillText) {
            const t = this;
            const item = t._item;
            const c = t.config();
            const show = (el, on) => { el.style.display = on ? '' : 'none'; };
            t._saved.forEach(el => { show(el, !!item.id); });
            show(t._deleteBtn, !!item.id && item.canEdit !== false);
            t.renderFilter();
            if (c.readOnly) return;
            if (fillText) {
                t._name.value = item.name;
                c.fields.forEach(f => { t._editors[f.key].value = item[f.key] || ''; });
            }
            t.renderPlace();
            t.renderNext();
            t.renderLinked();
            if (c.statuses) {
                show(t._statusSelect, !!item.id);
                t.whenReady('webui-select', () => {
                    if (!t._statusSelect._options?.length) t._statusSelect.setOptions(t.statusOptions(c));
                    if (t._statusSelect.value !== item.status) t._statusSelect.value = item.status;
                    t._statusSelect.toggleAttribute('disabled', !item.canEdit && !item.canChoose);
                });
            }
            if (t._projectSelect && c.key === 'problem') {
                t.whenReady('webui-select', () => {
                    t._projectSelect.setOptions([{ id: '', display: 'No project' }].concat((t._projects || []).map(p => ({ id: p.id, display: p.name }))));
                    t._projectSelect.value = item.projectId;
                });
            }
            if (c.shared) t._ownerText.innerText = !item.id ? 'You will be its owner' : `Owner: ${personName(item.owner) || 'None'}`;
            else t._ownerText.innerText = 'Private to you';
            t._createdText.innerText = c.ownerOnly && item.id ? `Created by: ${personName(item.createdBy) || 'a deleted account'}` : '';
            show(t._createdText, !!c.ownerOnly && !!item.id);
            show(t._takeBtn, !!item.id && !item.canEdit);
            show(t._returnBtn, !!item.returnTo);
            // The label is shown as HTML, so the name is escaped.
            if (item.returnTo) t._returnBtn.setAttribute('label', webui.escapeHtml(`Return to ${personName(item.returnTo)}`));
            t.renderTags();
            t.renderOverview();
            t.renderState();
        },
        whenReady(tag, run) {
            const item = this._item;
            if (customElements.get(tag)) run();
            else customElements.whenDefined(tag).then(() => { if (this._item === item) run(); });
        },
        // What typing changes: whether there is something to save.
        renderState() {
            const t = this;
            const pending = t.isPending();
            const isNew = !t._item.id;
            t._undoBtn.style.display = pending && !isNew ? '' : 'none';
            t._saveBtn.style.display = !t._item.canEdit || (t.isAuto() && !isNew) ? 'none' : '';
            t._saveBtn.setAttribute('theme', isNew || pending ? 'primary' : 'shade');
            if (!t._busy && !t.isAuto()) t._status.innerText = pending && !isNew ? 'Unsaved changes' : '';
        },
        renderTags() {
            const t = this;
            const { labels } = t._item;
            const quick = t._quick;
            t._tagInput.tags = labels.filter(tag => !quick.includes(tag));
            t._quickRow.replaceChildren(...quick.map(tag => {
                const toggle = webui.create('webui-toggle-icon', { label: webui.escapeHtml(tag), 'icon-on': 'check', 'icon-off': 'tag', 'theme-on': window.taskStory.tags.theme(tag), 'theme-off': 'shade', title: `Tag as ${tag}` });
                if (labels.includes(tag)) toggle.setAttribute('enabled', '');
                toggle.addEventListener('change', () => {
                    if (toggle.value === t._item.labels.includes(tag)) return;
                    t.setLabels(toggle.value ? t._item.labels.concat(tag) : t._item.labels.filter(x => x !== tag));
                });
                return toggle;
            }));
        },
        renderFilter() {
            const t = this;
            if (!t._item || !t.config().prefix || !t._filterToggle) return;
            const tag = t.ownTag();
            const on = !!tag && window.taskStory.filter.has(tag);
            t._filterToggle.setAttribute('title', `Show only items tagged ${tag}`);
            t.whenReady('webui-toggle-icon', () => { if (t._filterToggle.value !== on) t._filterToggle.value = on; });
        },
        renderOverview() {
            const t = this;
            if (!t._overview) return;
            const frag = document.createDocumentFragment();
            t.config().fields.forEach(f => {
                const html = window.taskStory.renderMarkdown(t._item[f.key]);
                if (!html) return;
                const body = webui.create('div');
                body.innerHTML = html;
                frag.append(webui.create('h3', { class: 'my-1', text: f.label }), body);
            });
            if (!frag.childNodes.length) frag.append(webui.create('p', { class: 'f-small', text: 'Nothing written yet. Each tab asks a question to answer.' }));
            t._overview.replaceChildren(frag);
        },
        // Where a solution or task belongs: its problem, then its solution, each with its summary.
        renderPlace() {
            const t = this;
            const ts = window.taskStory;
            const parents = [t._item.type !== 'problem' && t._item.problem, t._item.solution].filter(Boolean);
            t._place.style.display = parents.length ? '' : 'none';
            t._place.replaceChildren(...parents.map(parent => {
                const c = ts.types[parent.type];
                const paper = webui.create('div', { class: 'app-card' });
                paper.style.flex = '1 1 240px';
                const row = webui.create('webui-flex', { wrap: '', align: 'center' });
                row.append(t.button(parent.name, { theme: 'shade', 'start-icon': c.icon, 'aria-label': `Open the ${c.label.toLowerCase()} ${parent.name}` }, () => t.open(parent.type, parent.id)));
                if (parent.status) row.append(webui.create('webui-badge', { theme: ts.statusOf(parent.status).theme, text: ts.statusOf(parent.status).label }));
                const summary = webui.create('div', { class: 'markdown f-small' });
                summary.innerHTML = ts.renderMarkdown(parent.summary);
                paper.append(row, summary);
                return paper;
            }));
        },
        // The items under or beside this one.
        renderLinked() {
            const t = this;
            const ts = window.taskStory;
            const item = t._item;
            const groups = !item.id ? [] : {
                project: [['Problems', item.problems]],
                problem: [['Solutions', item.solutions]],
                solution: [['Your tasks', item.tasks], ['Other solutions to this problem', item.others]],
                task: [['Your other tasks for this solution', item.others]],
            }[item.type];
            const frag = document.createDocumentFragment();
            groups.filter(([, items]) => items?.length).forEach(([title, items]) => {
                const list = webui.create('app-sortable-list', { label: title, nosort: '' });
                list.items = items.map(i => Object.assign({ id: i.id, label: i.name, mark: i.status === 'cancelled' ? 'done' : '', detail: i.type === 'task' ? '' : personName(i.owner) },
                    i.status ? { badge: ts.statusOf(i.status).label, theme: ts.statusOf(i.status).theme } : {}));
                list.addEventListener('select', ev => {
                    ev.stopPropagation();
                    const chosen = items.find(i => i.id === ev.detail.id);
                    t.open(chosen.type, chosen.id);
                });
                const section = webui.create('section', { class: 'app-section' });
                section.append(webui.create('h3', { class: 'app-section-title', text: title }), list);
                frag.append(section);
            });
            const history = item.ownerHistory || [];
            if (history.length) {
                const when = v => new Date(v).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
                const who = tag => personName(tag) || 'a deleted account';
                const lines = webui.create('webui-flex', { column: '', gap: '1', role: 'list', 'aria-label': 'Owner history' });
                lines.append(...history.map(h => webui.create('span', {
                    role: 'listitem', class: 'f-small',
                    text: `${when(h.changed)}: ${h.action === 'returned' ? `${who(h.from)} returned it to ${who(h.owner)}` : h.from ? `${who(h.owner)} took it over from ${who(h.from)}` : `${who(h.owner)} took it over`}`,
                })));
                const section = webui.create('section', { class: 'app-section' });
                section.append(webui.create('h3', { class: 'app-section-title', text: 'Owner history' }), lines);
                frag.append(section);
            }
            t._linked.replaceChildren(frag);
        },
        /** What the workflow asks next for this item: { text, steps: [{ label, icon, theme, run }] }. */
        nextStep() {
            const t = this;
            const item = t._item;
            const ts = window.taskStory;
            if (!item.id) {
                return {
                    project: { text: 'Name the project and add it. Its problems go under it.' },
                    problem: { text: 'Name the problem and describe it. Solutions come after, once it is added.' },
                    solution: { text: 'Name the idea and add it. It starts as a Concept, and you can propose more than one.' },
                    task: { text: 'Name the piece of work and add it. Only you see your tasks.' },
                }[item.type];
            }
            const propose = { label: 'Propose a Solution', icon: 'lightbulb', run: () => t.draft('solution', { problem: t.asParent(), problemId: item.id }) };
            const addTask = { label: 'Add Task', icon: 'plus', run: () => t.draft('task', { solution: t.asParent(), problem: item.problem, solutionId: item.id }) };
            if (item.type === 'project') {
                return { text: 'Add a problem for anything this project needs solved, or any goal it should reach.', steps: [{ label: 'Add Problem', icon: 'plus', run: () => t.draft('problem', { projectId: item.id }) }] };
            }
            if (item.type === 'problem') {
                const { story, solutions } = item;
                const concepts = solutions.filter(s => s.status === 'concept').length;
                if (!solutions.length) return { text: 'Propose a solution. You can propose more than one, compare them, and then choose.', steps: [propose] };
                if (story.ready) {
                    if (!item.canEdit) return { text: 'Every solution is finished. Its owner can publish its story.' };
                    return { text: 'Every solution is finished. Publish the story to close this problem and keep what was learned.', steps: [{ label: 'Publish Story', icon: 'book-open', theme: 'success', run: () => t.publish() }, propose] };
                }
                if (concepts && solutions.every(s => s.status === 'concept' || s.status === 'cancelled')) {
                    return { text: `Choose one of its ${plural(concepts, 'proposal')}: open it and choose it there, or propose another.`, steps: [propose] };
                }
                return { text: `Before its story can be published: ${t.leftText(story)}.`, steps: [propose] };
            }
            if (item.type === 'solution') {
                const left = item.tasks.filter(i => !ts.isFinished(i.status)).length;
                if (item.status === 'concept') {
                    if (!item.canChoose) return { text: 'A proposal. The problem\'s owner chooses which solution to build.', steps: [addTask] };
                    return { text: 'A proposal. Research it and compare it, then choose the one to build. Choosing it cancels the other proposals.', steps: [{ label: 'Choose This Solution', icon: 'check', theme: 'success', run: () => t.act(() => t._api.request('POST', 'solution/choose', { solutionId: item.id })) }, addTask] };
                }
                if (ts.isFinished(item.status)) {
                    return { text: item.story.ready ? 'Finished, and so is everything else for its problem. Open the problem to publish its story.' : 'Finished. Its problem can be published once its other work is too.' };
                }
                if (!item.tasks.length) return { text: 'Add a task for each piece of work, as you get to it.', steps: [addTask] };
                if (left) return { text: `${item.tasks.length - left} of ${plural(item.tasks.length, 'task')} finished.`, steps: [addTask] };
                return { text: 'Your tasks are finished. Mark this solution done once it has shipped.', steps: [{ label: 'Mark Done', icon: 'check', theme: 'success', run: () => t.setStatus('done') }, addTask] };
            }
            if (ts.isFinished(item.status)) return { text: 'Finished. Open its solution to see what is left.' };
            if (item.status === 'planned') return { text: 'Start it when you begin the work.', steps: [{ label: 'Start Task', icon: 'play', run: () => t.setStatus('in-progress') }, { label: 'Mark Done', icon: 'check', theme: 'success', run: () => t.setStatus('done') }] };
            return { text: 'Mark it done when the work is finished.', steps: [{ label: 'Mark Done', icon: 'check', theme: 'success', run: () => t.setStatus('done') }] };
        },
        // This item, as something made from it shows it.
        asParent() {
            const { id, type, name, status, summary } = this._item;
            return { id, type, name, status, summary };
        },
        leftText(story) {
            const parts = story.left.map(i => i.name);
            if (story.othersLeft) parts.push(`${plural(story.othersLeft, 'task')} of teammates`);
            const shown = parts.slice(0, 4).join(', ');
            return parts.length > 4 ? `${shown}, and ${parts.length - 4} more` : shown;
        },
        renderNext() {
            const t = this;
            const next = t.nextStep();
            const quote = webui.create('div', { class: 'app-next-step' });
            const row = webui.create('webui-flex', { wrap: '', align: 'center' });
            row.append(webui.create('webui-icon', { icon: 'arrow', class: 'app-next-step-icon' }));
            const text = webui.create('span');
            text.style.flex = '1 1 240px';
            text.style.textAlign = 'start';
            text.append(webui.create('strong', { text: 'Next step: ' }), next.text);
            row.append(text, ...(next.steps || []).map((step, i) => t.button(step.label, { theme: step.theme || (i ? 'shade' : 'primary'), 'start-icon': step.icon }, step.run)));
            quote.append(row);
            t._next.replaceChildren(quote);
        },

        // Changing --------------------------------------------------------------
        setLabels(list) {
            this._item.labels = list;
            this.renderTags();
            this.changed();
        },
        changed() {
            const t = this;
            t.clearError();
            t.renderState();
            if (!t._overviewQueued) {
                t._overviewQueued = true;
                requestAnimationFrame(() => {
                    t._overviewQueued = false;
                    if (t._item && t._item.type !== 'story') t.renderOverview();
                });
            }
            clearTimeout(t._autosaveTimer);
            t._autosaveTimer = 0;
            // A new item is added when its person says so, not halfway through its name.
            if (t.isAuto() && t._item.id && t._item.canEdit && t.isPending()) {
                t._status.innerText = '';
                t._autosaveTimer = setTimeout(() => t.save(true), AUTOSAVE_DELAY);
            }
        },
        async save(isAuto) {
            const t = this;
            const ts = window.taskStory;
            clearTimeout(t._autosaveTimer);
            t._autosaveTimer = 0;
            // One save at a time: a second waits for the first, then sends what changed since.
            while (t._busy) await t._busy;
            const item = t._item;
            if (!item || item.type === 'story' || (item.id && !t.isPending())) return;
            const sent = t.snapshot();
            const sentJson = JSON.stringify(sent);
            const { name, tags, projectId } = sent;
            const fields = Object.fromEntries(t.config().fields.map(f => [f.key, sent[f.key]]));
            const link = { problem: { projectId }, solution: { problemId: item.problemId }, task: { solutionId: item.solutionId } }[item.type];
            if (isAuto) t._status.innerText = 'Saving...';
            const work = (async () => {
                try {
                    const saved = item.id
                        ? await t._api.request('PATCH', 'item', { itemId: item.id, projectId, name, tags, fields })
                        : await t._api.request('POST', `${item.type}/create`, Object.assign({ name, tags, fields }, link));
                    if (t._item === item) {
                        const edits = t.json() === sentJson ? null : Object.assign(t.snapshot(), { id: saved.id });
                        if (!item.id) {
                            t.show(saved);
                            if (edits) { t.apply(edits); t.render(true); }
                        } else {
                            t._item = t.working(saved);
                            t._savedJson = t.json();
                            if (edits) t.apply(edits);
                            t.render(!edits);
                        }
                    }
                    if (!isAuto) webui.alert(webui.escapeHtml(`Saved ${saved.name}.`), 'success');
                    ts.emit('items', { source: t });
                    return isAuto ? 'Saved' : '';
                } catch (ex) {
                    t.showError(ts.message(ex, 'Could not save this item.'));
                    return '';
                }
            })();
            t._busy = work;
            const status = await work;
            t._busy = null;
            if (t._item && t._item.type !== 'story') {
                t._status.innerText = status;
                t.renderState();
            }
        },
        // Changes that are saved at once, apart from any text still being written.
        async act(send) {
            const t = this;
            const ts = window.taskStory;
            const { id } = t._item;
            const isShown = () => !!t._item && t._item.id === id;
            // Until it answers, the next step shown is the one just taken.
            const next = t._next;
            next.inert = true;
            while (t._busy) await t._busy;
            const work = (async () => {
                if (!isShown()) return;
                try {
                    const latest = await send();
                    if (isShown()) {
                        t.clearError();
                        t.take(latest);
                    }
                    ts.emit('items', { source: t });
                } catch (ex) {
                    if (!isShown()) return;
                    t.showError(ts.message(ex));
                    t.render(false);
                }
            })();
            t._busy = work;
            await work;
            t._busy = null;
            next.inert = false;
            if (isShown()) t.renderState();
        },
        setStatus(status) {
            const t = this;
            if (!t._item.id || status === t._item.status) return;
            const itemId = t._item.id;
            t.act(() => t._api.request('PATCH', 'item/status', { itemId, status }));
        },
        undo() {
            const t = this;
            clearTimeout(t._autosaveTimer);
            t._autosaveTimer = 0;
            t.apply(JSON.parse(t._savedJson));
            t.clearError();
            t.render(true);
        },
        deleteItem() {
            const t = this;
            const ts = window.taskStory;
            const item = t._item;
            const label = t.config().label.toLowerCase();
            const under = {
                project: item.problems?.length ? ' Its problems are kept, without a project.' : '',
                problem: item.solutions?.length ? ` Its ${plural(item.solutions.length, 'solution')} and all their tasks are deleted too.` : '',
                solution: ' Its tasks are deleted too, including any your teammates added.',
            }[item.type] || '';
            webui.dialog.confirm(webui.escapeHtml(`Delete the ${label} "${item.name}"?${under} This cannot be undone.`), async () => {
                try {
                    // Nothing is left to save once it is deleted.
                    clearTimeout(t._autosaveTimer);
                    t._autosaveTimer = 0;
                    while (t._busy) await t._busy;
                    await t._api.request('DELETE', 'item', { itemId: item.id });
                    if (t._item && t._item.id === item.id) t.clear();
                    webui.alert(webui.escapeHtml(`Deleted ${item.name}.`), 'success');
                    ts.emit('items', { source: t });
                } catch (ex) {
                    t.showError(ts.message(ex, `Could not delete this ${label}.`));
                }
            });
        },
        async copy(asHtml) {
            const t = this;
            const ts = window.taskStory;
            const md = ts.toMarkdown(t._item.type, t._item);
            await webui.copyToClipboard(asHtml ? ts.renderMarkdown(md) : md);
            webui.alert(webui.escapeHtml(`${asHtml ? 'HTML' : 'Markdown'} for ${t._item.name} copied to clipboard.`), 'info');
        },
        publish() {
            const t = this;
            if (t.isPending()) {
                t.showError('Save your changes to this problem before publishing it.');
                return;
            }
            const publisher = document.createElement('app-story-publisher');
            publisher.setAttribute('problem-id', t._item.id);
            webui.dialog({
                title: 'Publish Story',
                content: publisher,
                confirm: 'Publish',
                cancel: 'Cancel',
                minWidth: '80%',
                onconfirm: async () => {
                    const published = await publisher.publish();
                    if (published) t.open('story', publisher.published.id);
                    return published;
                },
            }).catch(() => { });
        },
        showError(message) {
            const t = this;
            if (!t._error) return;
            t._error.innerText = message;
            t._error.setAttribute('show', '');
        },
        clearError() {
            const t = this;
            if (!t._error?.hasAttribute('show')) return;
            t._error.removeAttribute('show');
            t._error.innerText = '';
        }
    });
}
