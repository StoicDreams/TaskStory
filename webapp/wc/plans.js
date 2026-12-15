/* Task Story plans, as cards in place of the legacy plans tables (which were too wide for phones).
 * The free plan links to the dashboard, and Team plans are highlighted. Paid plans can't be bought yet, and say so.
 * Set the `current` property to mark the plan you are on.
 */
"use strict"
{
    const money = value => `$${Number(value).toFixed(2)}`;
    const limit = value => value > 0 ? Number(value).toLocaleString() : 'No limit';

    webui.define('app-plans', {
        preload: 'app:store',
        props: {
            current: {
                get() { return this._current; },
                set(value) {
                    this._current = value;
                    this.renderState();
                }
            },
        },
        constructor() {
            const t = this;
            t._list = t.template.querySelector('.plans');
        },
        connected() {
            this.load();
        },
        async load() {
            const t = this;
            const ts = window.taskStory;
            try {
                t._plans = await ts.api.request('GET', 'plans');
            } catch (ex) {
                t._list.replaceChildren(webui.create('p', { text: ts.message(ex, 'Could not load the plans.') }));
                return;
            }
            const frag = document.createDocumentFragment();
            t._plans.forEach(plan => frag.appendChild(t.card(plan)));
            t._list.replaceChildren(frag);
            t.renderState();
        },
        card(plan) {
            const card = webui.create('article', { class: 'plan', 'data-plan': plan.key });
            card.appendChild(webui.create('h3', { text: plan.name }));
            const price = plan.monthlyChargePerUser > 0
                ? `${money(plan.monthlyChargePerUser)} per user each month`
                : plan.monthlyCharge > 0 ? `${money(plan.monthlyCharge)} each month` : 'Free';
            card.appendChild(webui.create('p', { class: 'price', text: price }));
            card.appendChild(webui.create('p', { text: plan.description }));
            const list = webui.create('dl');
            [
                ['Users / Seats', limit(plan.teamSize)],
                ['Projects', limit(plan.projects)],
                ['Problems per user', limit(plan.problems)],
                ['Solutions per problem', limit(plan.solutionsPerProblem)],
                ['Tasks per user', limit(plan.tasksPerUser)],
                ['Story retention', `${Number(plan.storyRetentionDays).toLocaleString()} days`],
            ].forEach(([term, value]) => {
                const row = webui.create('div');
                row.appendChild(webui.create('dt', { text: term }));
                row.appendChild(webui.create('dd', { text: value }));
                list.appendChild(row);
            });
            card.appendChild(list);
            card.appendChild(webui.create('p', { class: 'mark' }));
            const ts = window.taskStory;
            const team = ts.isTeamPlan(plan);
            if (team) {
                card.classList.add('featured');
                card.appendChild(webui.create('span', { class: 'badge', text: 'For teams' }));
            }
            card.appendChild(plan.key
                ? webui.create('span', { class: 'soon', text: 'Not for sale yet' })
                : webui.create('a', { class: 'cta', href: '/dashboard', text: 'Start free' }));
            return card;
        },
        renderState() {
            const t = this;
            if (!t._plans) return;
            t._plans.forEach(plan => {
                const card = t._list.querySelector(`[data-plan="${CSS.escape(plan.key)}"]`);
                if (!card) return;
                card.querySelector('.mark').innerText = plan.key === t.current ? 'Your current plan' : '';
                // Someone signed in already has the free plan.
                card.querySelector('.cta, .soon').style.display = t.current === undefined || (plan.key && plan.key !== t.current) ? '' : 'none';
            });
        },
        shadowTemplate: `
<div class="plans"></div>
<style type="text/css">
:host { display:block; }
.plans { display:grid; grid-template-columns:repeat(auto-fit, minmax(15rem, 1fr)); gap:1rem; }
.plan { position:relative; display:flex; flex-direction:column; gap:0.5rem; padding:1rem; border-radius:var(--corners, 4px); border:2px solid color-mix(in srgb, currentColor 30%, transparent); background:var(--color-background); color:inherit; }
.plan.featured { border-color:var(--color-primary); box-shadow:inset 0 0 0 2px var(--color-primary); }
.badge { position:absolute; top:-0.8rem; right:1rem; background:var(--color-primary); color:var(--color-primary-offset); padding:0.1rem 0.6rem; border-radius:1rem; font-size:0.85em; font-weight:bold; }
.cta, .soon { display:block; text-align:center; font-weight:bold; padding:0.5rem 1rem; border-radius:0.25rem; border:2px solid var(--color-primary); color:inherit; text-decoration:none; }
.soon { border-color:transparent; }
.cta:focus-visible { outline:3px solid var(--color-info); outline-offset:2px; }
h3 { margin:0; color:var(--color-title); }
p { margin:0; }
.price { font-size:1.25em; font-weight:bold; }
.mark { font-size:0.9em; color:var(--color-success); font-weight:bold; }
.mark:empty { display:none; }
dl { margin:0; display:flex; flex-direction:column; gap:0.25rem; flex-grow:1; }
dl div { display:flex; justify-content:space-between; gap:1rem; border-bottom:1px solid color-mix(in srgb, currentColor 20%, transparent); }
dt, dd { margin:0; }
dd { text-align:right; font-weight:bold; }
</style>
`
    });
}
