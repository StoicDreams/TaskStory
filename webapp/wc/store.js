/* Task Story's data layer.
 * Defines window.taskStory: the API, the item types, the workflow's rules, tag rules, and the shared tag filter.
 * The app uses MyFi (taskstory/* on api.myfi.ws), which keeps everyone's work and enforces every rule. The endpoints are
 * documented with their SQL functions, in the Databases repo.
 *
 * Demo mode (useDemo) uses the simulated API instead (app-simulated-api), with sample data in this page's memory, so it
 * never sends a request and never saves anything. So does the app on localhost, which MyFi does not answer.
 *
 * How items are linked: a solution is made from a problem, and a task from a solution. The API keeps those links, the
 * project, and the owner by id, and writes the tags that show them (problem:, solution:, project:, person:) itself, so
 * they follow every rename. People only type the other tags.
 */
"use strict"
{
    const TAG_MAX = 30;

    const whFields = (prompts) => [
        { key: 'summary', label: 'Summary', prompt: prompts.summary },
        { key: 'who', label: 'Who', prompt: prompts.who },
        { key: 'what', label: 'What', prompt: prompts.what },
        { key: 'where', label: 'Where', prompt: prompts.where },
        { key: 'when', label: 'When', prompt: prompts.when },
        { key: 'why', label: 'Why', prompt: prompts.why },
        { key: 'how', label: 'How', prompt: prompts.how },
    ];

    // Statuses, in the order work moves through them. Only solutions and tasks have one: a problem's is its solutions'.
    const statuses = [
        { key: 'concept', label: 'Concept', theme: 'secondary' },
        { key: 'planned', label: 'Planned', theme: 'info' },
        { key: 'in-progress', label: 'In Progress', theme: 'primary' },
        { key: 'qa-ready', label: 'QA Ready', theme: 'warning' },
        { key: 'in-review', label: 'In Review', theme: 'warning' },
        { key: 'done', label: 'Done', theme: 'success' },
        { key: 'cancelled', label: 'Cancelled', theme: 'tertiary' },
    ];
    const statusOf = key => statuses.find(s => s.key === key);
    const isFinished = key => key === 'done' || key === 'cancelled';
    const solutionStatuses = statuses.map(s => s.key);
    // A task is work already decided on, so it is never a concept.
    const taskStatuses = solutionStatuses.filter(key => key !== 'concept');

    const types = {
        problem: {
            key: 'problem', label: 'Problem', plural: 'Problems', icon: 'bullseye', prefix: 'problem:', shared: true, ownerOnly: true,
            fields: whFields({
                summary: 'Summarize the problem: something people struggle with, or a feature or goal the project should reach. Describe it from the user\'s side, never as the fix.',
                who: 'Who is having this problem?',
                what: 'What is the problem?',
                where: 'Where is this problem occurring?',
                when: 'When does this problem occur?',
                why: 'Why is this a problem?',
                how: 'How can this problem be replicated?',
            })
        },
        solution: {
            key: 'solution', label: 'Solution', plural: 'Solutions', icon: 'lightbulb', prefix: 'solution:', shared: true, ownerOnly: true, parent: 'problem',
            statuses: solutionStatuses, firstStatus: 'concept',
            fields: [
                { key: 'summary', label: 'Summary', prompt: 'Summarize your findings and progress here as you work through the solution.' },
                { key: 'investigation', label: 'Investigation', prompt: 'Use this space to provide notes and findings from any investigations into this solution.' },
                { key: 'testing', label: 'Testing', prompt: 'Document notes and results on any prototyping, testing, and benchmarking performed here.' },
                { key: 'devNotes', label: 'Notes', heading: 'Development Notes', prompt: 'Use this space to detail any developer specific notes.' },
            ]
        },
        task: {
            key: 'task', label: 'Task', plural: 'Tasks', icon: 'clipboard-check', prefix: '', shared: false, parent: 'solution',
            statuses: taskStatuses, firstStatus: 'planned',
            fields: [{ key: 'details', label: 'Details', prompt: 'Tasks are only visible to you, so write as little or as much as you need.' }]
        },
        project: {
            key: 'project', label: 'Project', plural: 'Projects', icon: 'folder', prefix: 'project:', shared: true,
            fields: whFields({
                summary: 'Summarize project details here. Flesh out more details in the Who, What, Where, When, Why and How tabs.',
                who: 'Who will benefit from this project?',
                what: 'What is this project? What is the product it represents?',
                where: 'Where is the product used?',
                when: 'When is the product used? When is it needed?',
                why: 'Why is there a need for this project? Why will people use this product?',
                how: 'How will users discover the product? How will it be used?',
            })
        },
        story: {
            key: 'story', label: 'Story', plural: 'Stories', icon: 'book-open', prefix: '', shared: true, readOnly: true,
            fields: [
                { key: 'problem', label: 'Problem', prompt: '' },
                { key: 'integratedSolutions', label: 'Shipped Solutions', prompt: '' },
                { key: 'droppedSolutions', label: 'Dropped Solutions', prompt: '' },
            ]
        },
    };

    // The prefixes the API writes itself, from an item's name, its links, and its owner.
    const autoPrefixes = ['project:', 'problem:', 'solution:', 'person:'];

    const isTeamPlan = plan => !!plan && plan.monthlyChargePerUser > 0;

    // Tag rules from the legacy TaggedItemValidation: keep letters and digits, keep : - _ . unless repeated, drop the rest.
    const tags = {
        max: TAG_MAX,
        filterName(name) {
            let tag = '';
            let last = '-';
            for (const c of `${name || ''}`) {
                if (/[\p{L}\p{N}]/u.test(c)) {
                    tag += c;
                    last = c;
                    continue;
                }
                if (c === last) continue;
                if (':-_.'.includes(c)) {
                    tag += c;
                    last = c;
                }
            }
            return tag.toLowerCase().substring(0, TAG_MAX);
        },
        fromName(name, prefix) {
            const tag = tags.filterName(name);
            // Marks a tag can hold, such as the dots in "...", are not enough to name something.
            if (!/[\p{L}\p{N}]/u.test(tag)) return '';
            return tags.filterName(`${prefix || ''}${tag}`);
        },
        prefixOf(tag) {
            const i = `${tag}`.indexOf(':');
            return i === -1 ? '' : tag.substring(0, i + 1);
        },
        theme(tag) {
            if (tag.startsWith('project:')) return 'primary';
            if (tag.startsWith('team:')) return 'warning';
            if (tag.startsWith('problem:')) return 'secondary';
            if (tag.startsWith('solution:')) return 'tertiary';
            if (tag.startsWith('blocked') || tag.startsWith('bug')) return 'danger';
            if (tag.startsWith('person:')) return 'success';
            return 'shade';
        },
        // Tags the API writes itself, so people never add or remove them.
        isAuto(tag) {
            return autoPrefixes.includes(tags.prefixOf(tag));
        },
        owner(list) {
            return (list || []).find(t => t.startsWith('person:')) || '';
        },
    };

    class ApiError extends Error {
        constructor(status, message) { super(message); this.status = status; }
    }

    // Markdown export, from the legacy GetMarkdown methods.
    // A story leaves out empty fields (skipEmpty), so it reads as a short document rather than a list of blank headings.
    function toMarkdown(type, item, skipEmpty) {
        const config = types[type];
        const date = v => v ? new Date(v).toDateString() : '';
        const title = type === 'story' ? `${item.name} - Published by ${item.publishedOwner}` : item.name;
        const lines = [
            `# ${title}`, '', '## Base Details', '',
            '| Name | Details |', '| --- | --- |',
            `| Name | ${item.name} |`,
            ...(type === 'task' ? [] : [`| Owner | ${tags.owner(item.tags) || 'None'} |`]),
            ...(type === 'problem' || type === 'solution' ? [`| Created By | ${item.createdBy || 'None'} |`] : []),
            ...(item.status ? [`| Status | ${statusOf(item.status).label} |`] : []),
            `| Tags | ${(item.tags || []).join(', ')} |`,
            `| Created | ${date(item.created)} |`,
            `| Last Update | ${date(item.updated)} |`,
        ];
        config.fields.forEach(f => {
            const text = `${item[f.key] || ''}`;
            if (skipEmpty && !text.trim()) return;
            lines.push('', `## ${f.heading || f.label}`, '', text);
        });
        return lines.join('\n').trim();
    }

    // Item text is user content that teammates also see, so the rendered HTML is sanitized, and custom elements,
    // form controls, styles, and data-* attributes are removed so it can't drive Web UI components or data binding.
    function renderMarkdown(text) {
        if (!text || !`${text}`.trim()) return '';
        if (!webui.markdown) return webui.escapeHtml(`${text}`);
        const html = webui.sanitize(webui.parseMarkdown(`${text}`));
        const template = document.createElement('template');
        template.innerHTML = html;
        // Fenced code arrives as <webui-code>, which is removed below, so it is kept as plain preformatted text.
        template.content.querySelectorAll('webui-code').forEach(el => {
            const pre = document.createElement('pre');
            const code = document.createElement('code');
            code.textContent = el.textContent.replace(/^\n/, '').trimEnd();
            pre.append(code);
            el.replaceWith(pre);
        });
        template.content.querySelectorAll('*').forEach(el => {
            if (el.localName.includes('-') || ['form', 'input', 'button', 'textarea', 'select', 'svg', 'math', 'template', 'slot'].includes(el.localName)) {
                el.replaceWith(document.createTextNode(el.textContent));
                return;
            }
            Array.from(el.attributes).forEach(attr => {
                if (attr.name.startsWith('data-') || ['style', 'slot', 'id', 'class', 'is'].includes(attr.name)) el.removeAttribute(attr.name);
            });
            if (el.localName === 'a') {
                el.setAttribute('rel', 'noopener noreferrer');
                el.setAttribute('target', '_blank');
            }
        });
        return template.innerHTML;
    }

    // Events -------------------------------------------------------------------
    const bus = new EventTarget();
    function emit(name, detail) { bus.dispatchEvent(new CustomEvent(name, { detail })); }
    function on(name, handler) {
        const fn = ev => handler(ev.detail);
        bus.addEventListener(name, fn);
        return () => bus.removeEventListener(name, fn);
    }

    // MyFi -----------------------------------------------------------------------
    // Sends one request and answers with the text of its response. The API wants every field an endpoint takes, even empty.
    async function send(method, path, body) {
        const query = method === 'GET' && body ? `?${new URLSearchParams(body)}` : '';
        let response, text;
        try {
            response = await webui.fetchApi(`taskstory/${path}${query}`, Object.assign({}, body), method);
            text = await response.text();
        } catch {
            throw new ApiError(0, 'Could not reach Task Story. Check your connection, then try again.');
        }
        if (response.ok) return text;
        if (response.status === 401) throw new ApiError(401, 'Your sign-in has ended. Please sign in again.');
        throw new ApiError(response.status, response.status < 500 && text || 'Something went wrong. Please try again.');
    }
    // Boards and items ask for the same lists at the same time, so a request already on its way is shared. A change starts
    // over, since a list asked for before it can be missing it.
    const reads = new Map();
    function read(method, path, body) {
        const key = JSON.stringify([method, path, body]);
        if (!reads.has(key)) {
            const request = send(method, path, body).finally(() => { if (reads.get(key) === request) reads.delete(key); });
            reads.set(key, request);
        }
        return reads.get(key);
    }
    const myfi = {
        async request(method, path, body) {
            let text;
            if (method === 'GET' || path === 'items/query') {
                text = await read(method, path, body);
            } else {
                reads.clear();
                try {
                    text = await send(method, path, body);
                } finally {
                    reads.clear();
                }
            }
            try {
                return JSON.parse(text);
            } catch {
                throw new ApiError(502, 'Something went wrong. Please try again.');
            }
        }
    };

    // The app and Demo mode -------------------------------------------------------
    // Each has its own API, session, and kept choices, so nothing crosses between them. The app's choices are saved for the
    // browser session. Demo mode's are plain page data, which is never saved and is cleared on leaving the page.
    function createMode(api, prefix) {
        return { api, prefix, session: null };
    }
    // The simulated API, signed in as Alex on a sample team. It is only downloaded once something is asked of it.
    function sampleApi() {
        let ready;
        const start = async () => {
            const loader = webui.create('app-demo-data', { hidden: '' });
            document.body.appendChild(loader);
            await Promise.all(['app-demo-data', 'app-simulated-api'].map(name => customElements.whenDefined(name)));
            loader.remove();
            const server = window.taskStorySimulated.createServer();
            return server.as(window.taskStoryDemo.seed(server));
        };
        return {
            async request(method, path, body) {
                ready ??= start();
                return (await ready).request(method, path, body);
            }
        };
    }
    const createDemo = () => createMode(sampleApi(), 'ts-demo-');
    const appMode = createMode(window.webuiLocal ? sampleApi() : myfi, 'session-ts-');
    let demoMode = null;
    let mode = appMode;
    // Changes who or where you are, with a request that answers with the new session.
    async function changeSession(path, body) {
        const at = mode;
        const session = await at.api.request('POST', path, body);
        at.session = Promise.resolve(session);
        emit('session', session);
        return session;
    }

    // Choices a page keeps, such as the tab shown.
    const keep = {
        get(name) { return webui.getData(`${mode.prefix}${name}`); },
        set(name, value) { webui.setData(`${mode.prefix}${name}`, value); },
    };

    // Tag filter shared by every list on a page, kept in session data like the legacy session state.
    const filter = {
        get() {
            const value = keep.get('filter');
            return Array.isArray(value) ? value.slice() : [];
        },
        set(list) {
            const next = Array.from(new Set((list || []).map(t => tags.filterName(t)).filter(Boolean)));
            if (webui.isEqual(next, filter.get())) return;
            keep.set('filter', next);
            emit('filter', next);
        },
        add(tag) {
            tag = tags.filterName(tag);
            if (!tag) return;
            let list = filter.get();
            const prefix = tags.prefixOf(tag);
            if (prefix) list = list.filter(t => !t.startsWith(prefix));
            else if (list.includes(tag)) return;
            list.push(tag);
            filter.set(list);
        },
        remove(tag) { filter.set(filter.get().filter(t => t !== tag)); },
        toggle(tag) { filter.get().includes(tag) ? filter.remove(tag) : filter.add(tag); },
        has(tag) { return filter.get().includes(tag); },
    };

    const taskStory = {
        types, statuses, statusOf, isFinished, tags, isTeamPlan, filter, keep, on, emit, toMarkdown, renderMarkdown, ApiError, myfi,
        /** The session of the app page open now, for the title bar's team picker, or null on other pages. */
        workspace: null,
        /** Tells the title bar and pages which page is open, with its session, or null when none is. */
        setWorkspace(session) {
            taskStory.workspace = session || null;
            emit('workspace', taskStory.workspace);
        },
        // The API in use. Components keep the one they started with, so a late save never lands in the other mode.
        get api() { return mode.api; },
        get isDemo() { return mode !== appMode; },
        /** Switches between the app and Demo mode, which keeps its changes until the page is reloaded. */
        useDemo(on) {
            if (on) demoMode ??= createDemo();
            mode = on ? demoMode : appMode;
        },
        /** Starts Demo mode over with fresh sample data. */
        async resetDemo() {
            demoMode = createDemo();
            mode = demoMode;
            filter.set([]);
            emit('session', await taskStory.session());
        },
        async session(refresh) {
            const at = mode;
            if (!at.session || refresh) at.session = at.api.request('GET', 'session');
            try {
                return await at.session;
            } catch (ex) {
                at.session = null;
                throw ex;
            }
        },
        /** Works in a team, or in your personal space with an empty teamId. */
        setSession({ teamId }) { return changeSession('session', { teamId }); },
        /** Sets the name teammates see, and whether changes save by themselves ('auto') or with Save ('explicit'). */
        saveProfile({ name, saveMode }) { return changeSession('profile', { name, saveMode }); },
        /** Forgets who was signed in to the app, so the next person never sees their session. */
        signedOut() { appMode.session = null; },
        /** Runs the app on another API, such as a simulated one with data made for a test. */
        useApi(api) {
            Object.assign(appMode, { api, session: null });
            return taskStory.sessionChanged();
        },
        sessionChanged() {
            return taskStory.session(true).then(session => { emit('session', session); return session; });
        },
        // Turns API errors into a readable message for alerts.
        message(ex, fallback) {
            if (ex?.message) return ex.message;
            return fallback || 'Something went wrong.';
        },
    };
    window.taskStory = taskStory;

    webui.define('app-store', {
        connected() {
            this.style.display = 'none';
        }
    });
}
