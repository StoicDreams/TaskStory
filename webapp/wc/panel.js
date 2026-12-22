/* A titled panel for settings pages: a heading and note with room for actions beside them, then the content.
 * <app-panel heading="Billing" note="Paid until June 1">
 *     <webui-button slot="actions">Change Card</webui-button>
 *     Content
 * </app-panel>
 * `level` is the heading's level (2 unless set). A candidate for MyFiCDN.
 */
"use strict"
{
    webui.define('app-panel', {
        attr: ['heading', 'note', 'level'],
        constructor() {
            const t = this;
            t._heading = t.template.querySelector('.heading');
            t._note = t.template.querySelector('.note');
            t._actions = t.template.querySelector('slot[name="actions"]');
        },
        attrChanged(property, value) {
            const t = this;
            switch (property) {
                case 'heading':
                    t._heading.textContent = value || '';
                    break;
                case 'note':
                    t._note.textContent = value || '';
                    break;
                case 'level':
                    t._heading.setAttribute('aria-level', value || '2');
                    break;
            }
        },
        shadowTemplate: `
<header><div class="title"><div class="heading" role="heading" aria-level="2"></div><p class="note"></p></div><slot name="actions"></slot></header>
<div class="body"><slot></slot></div>
<style type="text/css">
:host { display:block; box-sizing:border-box; min-width:0; background:var(--color-surface, transparent); border:1px solid var(--color-line, color-mix(in srgb, currentColor 15%, transparent)); border-radius:calc(var(--corners, 4px) * 1.2); }
header { display:flex; flex-wrap:wrap; align-items:center; gap:0.75rem 1.5rem; padding:1.25rem 1.5rem 0; }
.title { flex:1 1 16rem; min-width:0; }
.heading { font-family:var(--font-family-display, inherit); font-size:1.2rem; font-weight:700; line-height:1.3; overflow-wrap:anywhere; }
.note { margin:0.3rem 0 0; font-size:0.9rem; line-height:1.5; color:var(--color-muted, inherit); }
.heading:empty, .note:empty { display:none; }
.body { display:flex; flex-direction:column; gap:1.25rem; padding:1.25rem 1.5rem 1.5rem; }
::slotted(p) { margin:0; }
@media (max-width: 600px) {
header { padding:1rem 1rem 0; }
.body { padding:1rem; }
}
</style>
`
    });
}
