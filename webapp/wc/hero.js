/* The opening section of a landing page: the content (a heading, a short pitch, and buttons) beside an image.
 * <app-hero image="/img/screenshots/dashboard.png" alt="The Task Story dashboard">
 *     # Heading
 *     Pitch
 *     <webui-flex gap="2" wrap><webui-button theme="primary" href="/dashboard">Try It Free</webui-button></webui-flex>
 * </app-hero>
 * The image sits beside the content on wide screens and below it on narrow ones. With `stacked`, the content is centered
 * and the image, framed like a browser window, sits wide below it at every size. A candidate for MyFiCDN as webui-hero.
 */
"use strict"
{
    webui.define('app-hero', {
        attr: ['image', 'alt', 'stacked'],
        constructor() {
            const t = this;
            t._image = t.template.querySelector('img');
            t._figure = t.template.querySelector('.image');
        },
        attrChanged(property, value) {
            const t = this;
            switch (property) {
                case 'image':
                    if (value) t._image.setAttribute('src', value);
                    else t._image.removeAttribute('src');
                    t._figure.style.display = value ? '' : 'none';
                    break;
                case 'alt':
                    t._image.setAttribute('alt', value || '');
                    break;
            }
        },
        shadowTemplate: `
<section>
<div class="content"><slot></slot></div>
<div class="image" style="display:none"><div class="frame" aria-hidden="true"><span></span><span></span><span></span></div><img alt="" loading="eager" decoding="async" /></div>
</section>
<style type="text/css">
:host { display:block; margin-bottom:calc(var(--padding, 0.5rem) * 4); }
section { display:grid; grid-template-columns:minmax(0, 5fr) minmax(0, 7fr); gap:calc(var(--padding, 0.5rem) * 4); align-items:center; padding:calc(var(--padding, 0.5rem) * 3) 0; }
.content { display:flex; flex-direction:column; gap:calc(var(--padding, 0.5rem) * 1.5); }
::slotted(h1) { font-size:clamp(2.1rem, 1.2rem + 2.8vw, 3.6rem); line-height:1.08; letter-spacing:-0.025em; margin:0 0 0.25rem 0; padding:0; text-indent:0; color:inherit; }
::slotted(p) { font-size:1.15em; line-height:1.6; margin:0; color:var(--color-muted, inherit); }
.image { border-radius:calc(var(--corners, 4px) * 1.4); overflow:hidden; background:var(--color-header, #222); border:1px solid var(--color-line-strong, rgba(255, 255, 255, 0.15)); box-shadow:0 1.5rem 4rem rgba(0, 0, 0, 0.45); }
.frame { display:flex; gap:7px; align-items:center; height:30px; padding:0 14px; border-bottom:1px solid var(--color-line, rgba(255, 255, 255, 0.08)); }
.frame span { width:10px; height:10px; border-radius:50%; background:color-mix(in srgb, currentColor 30%, transparent); }
img { display:block; width:100%; height:auto; }
:host([stacked]) section { grid-template-columns:minmax(0, 1fr); justify-items:center; text-align:center; gap:calc(var(--padding, 0.5rem) * 6); padding-top:calc(var(--padding, 0.5rem) * 5); }
:host([stacked]) .content { align-items:center; max-width:46rem; }
:host([stacked]) .image { width:100%; max-width:72rem; }
:host([stacked]) ::slotted(webui-flex) { justify-content:center; }
:host([stacked]) ::slotted(p) { text-align:center; }
:host([stacked]) ::slotted(p:last-child) { font-size:0.9em; }
@media (max-width: 900px) {
section { grid-template-columns:minmax(0, 1fr); gap:calc(var(--padding, 0.5rem) * 3); padding-top:var(--padding, 0.5rem); }
}
</style>
`
    });
}
