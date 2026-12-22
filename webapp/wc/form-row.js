/* Fields and their button on one line, with the labels above the fields. They wrap as the room narrows, and stack on a phone.
 * <app-form-row><webui-input-text compact label="Name"></webui-input-text><webui-button>Save</webui-button></app-form-row>
 * A candidate for MyFiCDN.
 */
"use strict"
webui.define('app-form-row', {
    shadowTemplate: `
<slot></slot>
<style type="text/css">
:host { display:flex; flex-wrap:wrap; align-items:flex-end; gap:0.75rem; }
::slotted(*) { flex:0 0 auto; }
::slotted(webui-input-text), ::slotted(webui-dropdown) { --theme-color:transparent; flex:1 1 12rem; width:auto; min-width:0; }
@media (max-width: 600px) {
::slotted(webui-input-text), ::slotted(webui-dropdown) { flex-basis:100%; }
}
</style>
`
});
