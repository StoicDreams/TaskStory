/* The dashboard, modeled on Task Proxy's Tasks page: how the work moves, then a tab each for the work (problems, solutions,
 * and tasks), the projects, and the published stories.
 */
"use strict"
{
    const tabs = [
        { key: 'work', label: 'Work' },
        { key: 'project', label: 'Projects' },
        { key: 'story', label: 'Stories' },
    ];
    const steps = [
        ['Define the problem.', 'A problem is anything that needs solving: something people struggle with, or a feature or goal the project should reach.'],
        ['Propose solutions.', 'Add each idea as a solution to the problem. Research and compare them, then choose the one to build. Choosing it cancels the others.'],
        ['Track the work in tasks.', 'Add a task to the chosen solution for each piece of work you are doing. Only you see your tasks.'],
        ['Publish the story.', 'Once every solution is finished, publish the problem. The story keeps what shipped, what was dropped, and why.'],
    ];
    webui.define('app-dashboard', {
        preload: 'app:store app:board switch',
        connected() {
            const t = this;
            const ts = window.taskStory;
            t._boards = {};
            // The work comes first. How it moves is there for everyone to open, and stays as they leave it.
            const { opener, panel } = t.buildHow();
            t._switch = webui.create('webui-switch', { label: 'Dashboard', tabs: '', theme: 'info', options: tabs.map(tab => tab.label).join('|'), value: t.shown().label });
            t._switch.addEventListener('change', () => {
                const tab = tabs.find(x => x.label === t._switch.value);
                if (tab === t.shown()) return;
                ts.keep.set('tab', tab.key);
                t.render();
            });
            t._body = webui.create('div');
            t.append(t._switch, opener, panel, t._body);
            t.observeHow();
            t.render();
        },
        reconnected() {
            // A move disconnects the observer, and connected does not run again.
            this.observeHow();
        },
        disconnected() {
            this._howObserver?.disconnect();
        },
        // The boards fill what is below the panel, so they are measured again as it opens and closes.
        observeHow() {
            const t = this;
            t._howObserver ??= new ResizeObserver(() => { Object.values(t._boards).forEach(board => { board.fit?.(); }); });
            if (t._how) t._howObserver.observe(t._how);
        },
        /**
         * How work moves: a title at the end of the tabs' line. Opening it, the title slides down behind the line, then the
         * panel slides down from under it with the title and steps. Closing does the reverse. app.css has the animation.
         */
        buildHow() {
            const t = this;
            const { keep } = window.taskStory;
            const title = 'How work moves through Task Story';
            const panel = t._how = webui.create('div', { class: 'app-how-panel', id: `how-${webui.uuid()}` });
            const opener = webui.create('div', { class: 'app-how-opener' });
            const button = expanded => webui.create('button', { type: 'button', class: 'app-how-title', 'aria-expanded': expanded, 'aria-controls': panel.id, text: title });
            const open = button('false');
            const close = button('true');
            const show = isOpen => {
                opener.classList.toggle('open', isOpen);
                panel.classList.toggle('open', isOpen);
            };
            const change = isOpen => {
                keep.set('how', isOpen ? 'open' : 'closed');
                show(isOpen);
                // The title that was clicked is hidden now, so focus goes to the one in its place.
                (isOpen ? close : open).focus({ preventScroll: true });
            };
            open.addEventListener('click', () => change(true));
            close.addEventListener('click', () => change(false));
            const list = webui.create('ol');
            steps.forEach(([name, text]) => {
                const li = webui.create('li');
                li.append(webui.create('strong', { text: name }), ` ${text}`);
                list.append(li);
            });
            const content = webui.create('div', { class: 'app-how-content' });
            content.append(close, list);
            const clip = webui.create('div', { class: 'app-how-clip' });
            clip.append(content);
            panel.append(clip);
            opener.append(open);
            show(keep.get('how') === 'open');
            return { opener, panel };
        },
        shown() {
            const kept = window.taskStory.keep.get('tab');
            return tabs.find(tab => tab.key === kept) || tabs[0];
        },
        // A board is made when its tab is first shown, and only hidden after, so it keeps its item and unsaved edits.
        render() {
            const t = this;
            const { key } = t.shown();
            if (!t._boards[key]) {
                t._boards[key] = webui.create('app-board', key === 'work' ? {} : { type: key });
                t._body.append(t._boards[key]);
            }
            Object.entries(t._boards).forEach(([name, board]) => { board.style.display = name === key ? 'block' : 'none'; });
            t._boards[key].fit?.();
        }
    });
}
