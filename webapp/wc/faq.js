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
        // The last paragraph of each answer has the space before the next question.
        this.querySelectorAll('h3').forEach(h => { h.previousElementSibling?.setAttribute('data-last', ''); });
    },
    shadowTemplate: `
<slot></slot>
<style type="text/css">
:host { display:block; columns:2 24rem; column-gap:3.5rem; }
/* The page's own heading and paragraph styles would win over these, so they are marked important. */
::slotted(h3) { font-size:1.05rem!important; margin:0!important; padding:0 0 0.4rem!important; break-after:avoid; }
::slotted(p) { margin:0!important; padding:0 0 0.75rem!important; line-height:1.6; color:var(--color-muted, inherit); break-inside:avoid; }
::slotted(p[data-last]) { padding-bottom:1.75rem!important; }
</style>
`
});
