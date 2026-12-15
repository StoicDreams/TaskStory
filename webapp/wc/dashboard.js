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
            const how = webui.create('details', { class: 'mb-2' });
            const kept = ts.keep.get('how');
            // A phone shows the work first, and everyone can fold it away or open it.
            how.open = kept ? kept === 'open' : window.innerWidth >= 800;
            how.append(webui.create('summary', { text: 'How work moves through Task Story' }));
            const list = webui.create('ol', { class: 'my-1' });
            steps.forEach(([title, text]) => {
                const li = webui.create('li');
                li.append(webui.create('strong', { text: title }), ` ${text}`);
                list.append(li);
            });
            how.append(list);
            how.addEventListener('toggle', () => {
                ts.keep.set('how', how.open ? 'open' : 'closed');
                Object.values(t._boards).forEach(board => board.fit?.());
            });
            t._boards = {};
            t._switch = webui.create('webui-switch', { label: 'Dashboard', class: 'mb-2', theme: 'info', options: tabs.map(tab => tab.label).join('|'), value: t.shown().label });
            t._switch.addEventListener('change', () => {
                const tab = tabs.find(x => x.label === t._switch.value);
                if (tab === t.shown()) return;
                ts.keep.set('tab', tab.key);
                t.render();
            });
            t._body = webui.create('div');
            t.append(how, t._switch, t._body);
            t.render();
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
