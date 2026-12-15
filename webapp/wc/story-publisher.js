/* Story publisher dialog content. Shows what publishing a problem writes: the problem, the solutions that shipped (Done),
 * and the ones that were dropped (Cancelled). publish() saves the story, keeps it as .published, and removes the problem,
 * its solutions, and their tasks. It is shown inside webui-dialogs' shadow DOM, where page CSS does not reach, so it
 * carries its own styles.
 */
"use strict"
{
    webui.define('app-story-publisher', {
        preload: 'app:store',
        attr: ['problem-id'],
        constructor() {
            const t = this;
            t._root = t.template.querySelector('.root');
        },
        connected() {
            this._api = window.taskStory.api;
            this.load();
        },
        async load() {
            const t = this;
            const ts = window.taskStory;
            t.status('Loading the story...');
            try {
                const { story } = await t._api.request('POST', 'stories/preview', { problemId: t.getAttribute('problem-id') });
                t._story = story;
                t.render();
            } catch (ex) {
                t.status(ts.message(ex, 'Could not load this problem.'), true);
            }
        },
        status(message, isError) {
            const t = this;
            const p = document.createElement('p');
            p.className = isError ? 'error' : '';
            p.innerText = message;
            t._root.replaceChildren(p);
        },
        section(title, html, fallback) {
            const box = document.createElement('section');
            const h = document.createElement('h3');
            h.innerText = title;
            const body = document.createElement('div');
            body.className = 'md';
            if (html) body.innerHTML = html;
            else body.innerText = fallback || 'None';
            box.appendChild(h);
            box.appendChild(body);
            return box;
        },
        render() {
            const t = this;
            const ts = window.taskStory;
            const warn = document.createElement('p');
            warn.className = 'warning';
            warn.innerText = 'Publishing replaces this problem, its solutions, and all their tasks with the story below. Stories cannot be edited, and this cannot be undone. Tasks are private, so they are not part of the story.';
            t._root.replaceChildren(warn,
                t.section('Problem', ts.renderMarkdown(t._story.problem)),
                t.section('Shipped Solutions', ts.renderMarkdown(t._story.integratedSolutions)),
                t.section('Dropped Solutions', ts.renderMarkdown(t._story.droppedSolutions)));
        },
        // Called by the dialog's Publish button. Returning false keeps the dialog open.
        async publish() {
            const t = this;
            const ts = window.taskStory;
            if (!t._story || t._publishing) return false;
            t._publishing = true;
            try {
                const result = await t._api.request('POST', 'stories/publish', { problemId: t.getAttribute('problem-id') });
                webui.alert(webui.escapeHtml(`Published the story ${result.story.name}.`), 'success');
                t.published = result.story;
                ts.emit('items', {});
                return true;
            } catch (ex) {
                const p = document.createElement('p');
                p.className = 'error';
                p.innerText = ts.message(ex, 'Could not publish this story.');
                t._root.prepend(p);
                return false;
            } finally {
                t._publishing = false;
            }
        },
        shadowTemplate: `
<div class="root"></div>
<style type="text/css">
:host {
display:block;
text-align:left;
}
.root {
display:flex;
flex-direction:column;
gap:var(--padding, 0.5rem);
}
section {
border:1px solid color-mix(in srgb, currentColor 30%, transparent);
border-radius:var(--corners, 4px);
padding:var(--padding, 0.5rem);
}
h3 {
margin:0 0 0.5em;
padding:0.25em 0.5em;
background-color:var(--color-secondary);
color:var(--color-secondary-offset);
border-radius:var(--corners, 4px);
}
.md table { border-collapse:collapse; }
.md th, .md td { border:1px solid color-mix(in srgb, currentColor 30%, transparent); padding:0.2em 0.5em; }
.md pre { white-space:pre-wrap; }
.warning {
padding:var(--padding, 0.5rem);
background-color:var(--color-warning);
color:var(--color-warning-offset);
border-radius:var(--corners, 4px);
}
.error {
padding:var(--padding, 0.5rem);
background-color:var(--color-danger);
color:var(--color-danger-offset);
border-radius:var(--corners, 4px);
}
</style>
`
    });
}
