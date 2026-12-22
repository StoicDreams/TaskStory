/* A list of selectable entries that can be reordered by dragging, or with Alt+Arrow Up and Alt+Arrow Down.
 * Set .items to [{ id, label, mark, detail, badge, theme }] (mark "bug" puts a red dot before the name, "done" crosses it out, detail is a
 * smaller second line, and badge is a short label such as a status, in a theme's colors) and .selected to an id.
 * Fires "select" (detail.id) and "reorder" (detail.ids).
 * Candidate for MyFiCDN after the POC.
 */
"use strict"
{
    webui.define('app-sortable-list', {
        preload: 'badge',
        attr: ['label', 'empty'],
        flags: ['nosort'],
        constructor() {
            const t = this;
            t._items = [];
            t._selected = '';
            t._list = t.template.querySelector('ul');
            t._empty = t.template.querySelector('.empty');
            t._hint = t.template.querySelector('.hint');
            t._hint.id = `sort-hint-${webui.uuid()}`;
            t._list.addEventListener('click', ev => {
                const btn = ev.target.closest('button[data-id]');
                if (!btn) return;
                t.select(btn.dataset.id);
                // Safari doesn't focus a clicked button, and Alt+Arrow keys go to what has focus.
                t.focusEntry(btn.dataset.id);
            });
            t._list.addEventListener('keydown', ev => {
                const btn = ev.target.closest('button[data-id]');
                if (!btn || !ev.altKey || t.hasAttribute('nosort')) return;
                if (ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown') return;
                ev.preventDefault();
                t.move(btn.dataset.id, ev.key === 'ArrowUp' ? -1 : 1, true);
            });
            t._list.addEventListener('pointerdown', ev => t.drag(ev));
        },
        attrChanged(property, value) {
            const t = this;
            switch (property) {
                case 'label':
                    t._list.setAttribute('aria-label', value || 'Items');
                    break;
                case 'empty':
                    t._empty.innerText = value || 'Nothing here yet.';
                    break;
                case 'nosort':
                    t.render();
                    break;
            }
        },
        props: {
            items: {
                get() { return this._items.map(i => Object.assign({}, i)); },
                set(list) {
                    const next = Array.isArray(list) ? list.map(i => ({ id: `${i.id}`, label: `${i.label || ''}`, mark: i.mark || '', detail: `${i.detail || ''}`, badge: `${i.badge || ''}`, theme: i.theme || 'shade' })) : [];
                    if (webui.isEqual(next, this._items)) return;
                    this._items = next;
                    this.render();
                }
            },
            selected: {
                get() { return this._selected; },
                set(id) {
                    id = id ? `${id}` : '';
                    if (id === this._selected) return;
                    this._selected = id;
                    this.render();
                }
            }
        },
        connected() {
            const t = this;
            if (!t.hasAttribute('empty')) t._empty.innerText = 'Nothing here yet.';
            t.render();
        },
        select(id) {
            const t = this;
            t.selected = id;
            t.dispatchEvent(new CustomEvent('select', { detail: { id }, bubbles: true }));
        },
        move(id, step, keepFocus) {
            const t = this;
            const from = t._items.findIndex(i => i.id === id);
            const to = from + step;
            if (from === -1 || to < 0 || to >= t._items.length) return;
            const [moved] = t._items.splice(from, 1);
            t._items.splice(to, 0, moved);
            t.render();
            if (keepFocus) t.focusEntry(id);
            t.reordered();
        },
        focusEntry(id) {
            this._list.querySelector(`button[data-id="${CSS.escape(id)}"]`)?.focus();
        },
        /**
         * Moves an entry with the pointer, rather than with the browser's own drag and drop, which Firefox never starts from
         * a button. A mouse drags an entry from anywhere on it. A finger drags it by its grip, so swiping the rest scrolls.
         */
        drag(ev) {
            const t = this;
            const li = ev.target.closest('li[data-id]');
            if (!li || t._dragging || ev.button !== 0 || t.hasAttribute('nosort')) return;
            if (ev.pointerType === 'touch' && !ev.target.closest('.grip')) return;
            const { pointerId, clientX, clientY } = ev;
            const move = e => {
                if (e.pointerId !== pointerId) return;
                if (!t._dragging) {
                    if (Math.hypot(e.clientX - clientX, e.clientY - clientY) < 5) return;
                    t._dragging = true;
                    li.classList.add('dragging');
                }
                e.preventDefault();
                // It goes before the first entry whose middle is below the pointer.
                const next = [...t._list.children].find(other => {
                    if (other === li) return false;
                    const { top, bottom } = other.getBoundingClientRect();
                    return (top + bottom) / 2 > e.clientY;
                }) || null;
                if (next !== li.nextElementSibling) {
                    t._list.insertBefore(li, next);
                    li.scrollIntoView({ block: 'nearest' });
                }
            };
            const finish = keep => {
                window.removeEventListener('pointermove', move);
                window.removeEventListener('pointerup', up);
                window.removeEventListener('pointercancel', cancel);
                window.removeEventListener('keydown', key, true);
                if (!t._dragging) return;
                t._dragging = false;
                const before = t._items.map(i => i.id).join();
                if (keep) {
                    const order = [...t._list.children].map(el => el.dataset.id);
                    // An entry that arrived during the drag isn't on the list yet, so it goes last.
                    const place = i => (order.indexOf(i.id) + 1) || Infinity;
                    t._items.sort((a, b) => (place(a) === place(b) ? 0 : place(a) - place(b)));
                    // Letting go isn't a click on the entry.
                    const block = e => { e.preventDefault(); e.stopPropagation(); };
                    window.addEventListener('click', block, { capture: true, once: true });
                    setTimeout(() => window.removeEventListener('click', block, true));
                }
                t.render();
                if (t._items.map(i => i.id).join() !== before) t.reordered();
            };
            const up = e => { if (e.pointerId === pointerId) finish(true); };
            const cancel = e => { if (e.pointerId === pointerId) finish(false); };
            const key = e => {
                if (e.key !== 'Escape' || !t._dragging) return;
                e.preventDefault();
                e.stopPropagation();
                finish(false);
            };
            window.addEventListener('pointermove', move);
            window.addEventListener('pointerup', up);
            window.addEventListener('pointercancel', cancel);
            window.addEventListener('keydown', key, true);
        },
        reordered() {
            this.dispatchEvent(new CustomEvent('reorder', { detail: { ids: this._items.map(i => i.id) }, bubbles: true }));
        },
        render() {
            const t = this;
            // Letting go shows what changed during a drag.
            if (t._dragging) return;
            const focused = t.shadowRoot.activeElement?.dataset.id;
            const sortable = !t.hasAttribute('nosort');
            const frag = document.createDocumentFragment();
            t._items.forEach(item => {
                const li = document.createElement('li');
                li.dataset.id = item.id;
                if (item.mark) li.dataset.mark = item.mark;
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.dataset.id = item.id;
                const line = webui.create('span', { class: 'line' });
                line.appendChild(webui.create('span', { class: 'name', text: item.label || '(no name)' }));
                // The space keeps the name and badge apart for screen readers.
                if (item.badge) line.append(' ', webui.create('webui-badge', { theme: item.theme, text: item.badge }));
                btn.appendChild(line);
                if (item.detail) btn.appendChild(webui.create('span', { class: 'detail', text: item.detail }));
                if (item.id === t._selected) btn.setAttribute('aria-current', 'true');
                if (sortable) btn.setAttribute('aria-describedby', t._hint.id);
                li.appendChild(btn);
                if (sortable) li.appendChild(webui.create('span', { class: 'grip', 'aria-hidden': 'true' }));
                frag.appendChild(li);
            });
            t._list.replaceChildren(frag);
            // The entry with focus is a new element now.
            if (focused) t.focusEntry(focused);
            t._empty.style.display = (t._items.length > 0) ? 'none' : '';
            t._hint.style.display = (!sortable || t._items.length < 2) ? 'none' : '';
        },
        shadowTemplate: `
<ul></ul>
<div class="empty"></div>
<div class="hint">Drag to reorder, or use Alt+Arrow Up and Alt+Arrow Down.</div>
<style type="text/css">
:host {
display:flex;
flex-direction:column;
gap:calc(var(--padding) / 2);
}
ul {
list-style:none;
margin:0;
padding:0;
display:flex;
flex-direction:column;
gap:calc(var(--padding) / 2);
}
li {
position:relative;
border-radius:var(--corners, 4px);
-webkit-user-select:none;
user-select:none;
}
li.dragging {
background-color:var(--color-hover, rgb(127 127 127 / 12%));
outline:2px dashed var(--color-info);
}
li.dragging, li.dragging * {
cursor:grabbing;
}
.grip {
position:absolute;
inset:0 0 0 auto;
width:1.75em;
cursor:grab;
touch-action:none;
opacity:0.45;
}
.grip::before {
content:"";
position:absolute;
inset:0;
margin:auto;
width:12px;
height:18px;
background:radial-gradient(circle, currentColor 1.5px, transparent 2px) 0 0 / 6px 6px;
}
li:hover .grip {
opacity:0.9;
}
li:has(.grip) button {
padding-inline-end:2.1em;
}
button {
font:inherit;
text-align:left;
width:100%;
padding:0.65em 0.85em;
border:none;
border-radius:var(--corners, 4px);
background-color:transparent;
color:inherit;
cursor:pointer;
transition:background-color var(--transition-fast, 150ms ease-out);
}
button:hover {
background-color:var(--color-hover, rgb(127 127 127 / 12%));
}
.name {
font-weight:600;
}
li[data-mark="bug"] .name::before {
content:"";
display:inline-block;
width:0.5em;
height:0.5em;
margin-right:0.5em;
vertical-align:0.1em;
border-radius:50%;
background-color:var(--color-danger);
}
li[data-mark="done"] .name {
text-decoration:line-through;
}
.line {
display:flex;
align-items:center;
justify-content:space-between;
gap:0.5em;
}
button[aria-current="true"] {
background-color:color-mix(in srgb, var(--color-info) 22%, transparent);
box-shadow:inset 0 0 0 1px color-mix(in srgb, var(--color-info) 75%, transparent);
}
button:focus-visible {
outline:var(--focus-outline, 2px solid currentColor);
outline-offset:var(--focus-offset, 2px);
}
.detail {
display:block;
margin-top:0.2em;
font-size:0.8em;
color:var(--color-muted, inherit);
}
.empty, .hint {
font-size:0.85em;
opacity:0.85;
}
</style>
`
    });
}
