/* Questions and answers in as many columns as fit, so short answers don't leave half the page empty.
 * <app-faq>
 *     ### A question?
 *     Its answer.
 * </app-faq>
 * Each heading starts an entry, which is never split between columns. A candidate for MyFiCDN.
 */
"use strict"
webui.define('app-faq', {
    connected() {
        // Each question shares a box with its answer, since only a whole box is kept in one column by every browser (Firefox
        // left a question at the bottom of a column with its answer at the top of the next).
        const entries = this.shadowRoot.querySelector('.entries');
        let name = '';
        Array.from(this.children).forEach(el => {
            if (el.localName === 'h3') {
                name = `entry-${entries.children.length + 1}`;
                const entry = webui.create('div', { class: 'entry' });
                entry.appendChild(webui.create('slot', { name }));
                entries.appendChild(entry);
            }
            if (name) el.setAttribute('slot', name);
        });
    },
    shadowTemplate: `
<slot></slot>
<div class="entries"></div>
<style type="text/css">
:host { display:block; }
.entries { columns:2 24rem; column-gap:3.5rem; }
.entry { break-inside:avoid; padding-bottom:1rem; }
/* The page's own heading and paragraph styles would win over these, so they are marked important. */
::slotted(h3) { font-size:1.05rem!important; margin:0!important; padding:0 0 0.4rem!important; }
::slotted(p) { margin:0!important; padding:0 0 0.75rem!important; line-height:1.6; color:var(--color-muted, inherit); }
</style>
`
});
