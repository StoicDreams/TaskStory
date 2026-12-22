/* Task Story plans, as cards in place of the legacy plans tables (which were too wide for phones).
 * The free plan links to the dashboard, and Team plans are highlighted. A toggle shows yearly prices.
 * Set the `current` property to mark the plan you are on, and `billing` to what taskstory/billing answers with to let the
 * plans be bought: choosing one sends a `choose` event with { plan, interval }. Without it, paid plans link to My
 * Subscription. Plans that aren't for sale yet say so.
 */
"use strict"
{
    const money = value => `$${Number(value).toFixed(2)}`;
    const limit = value => value > 0 ? Number(value).toLocaleString() : 'No limit';

    webui.define('app-plans', {
        preload: 'app:store toggle-icon',
        props: {
            current: {
                get() { return this._current; },
                set(value) {
                    this._current = value;
                    this.renderState();
                }
            },
            billing: {
                get() { return this._billing; },
                set(value) {
                    this._billing = value;
                    if (value?.subscription) this.setYearly(value.subscription.interval === 'year');
                    this.renderState();
                }
            },
        },
        constructor() {
            const t = this;
            t._list = t.template.querySelector('.plans');
            t._notice = t.template.querySelector('.notice');
            t._toggle = t.template.querySelector('webui-toggle-icon');
            t._toggle.addEventListener('change', () => {
                if (t._yearly === t._toggle.value) return;
                t._yearly = t._toggle.value;
                t.renderState();
            });
            // Yearly prices show first: they cost less, and a yearly payment loses far less to Paddle's fee for each
            // payment. A subscriber sees their own billing period.
            t.setYearly(true);
        },
        connected() {
            this.load();
        },
        setYearly(yearly) {
            const t = this;
            t._yearly = yearly;
            customElements.whenDefined('webui-toggle-icon').then(() => { if (t._toggle.value !== t._yearly) t._toggle.value = t._yearly; });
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
            t._plans.forEach(plan => { frag.appendChild(t.card(plan)); });
            t._list.replaceChildren(frag);
            t.renderState();
        },
        card(plan) {
            const card = webui.create('article', { class: 'plan', 'data-plan': plan.key });
            card.appendChild(webui.create('h3', { text: plan.name }));
            card.appendChild(webui.create('p', { class: 'price' }));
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
            card.appendChild(webui.create('div', { class: 'action' }));
            return card;
        },
        priceOf(plan) {
            const every = this._yearly ? 'each year' : 'each month';
            const [each, flat] = this._yearly ? [plan.yearlyChargePerUser, plan.yearlyCharge] : [plan.monthlyChargePerUser, plan.monthlyCharge];
            if (each > 0) return `${money(each)} per teammate ${every}${flat > 0 ? `, or ${money(flat)} with none` : ''}`;
            return flat > 0 ? `${money(flat)} ${every}` : 'Free';
        },
        // What can be done with a plan: start it, buy it, or change to it.
        actionFor(plan) {
            const t = this;
            const { current, _billing: billing } = t;
            const interval = t._yearly ? 'year' : 'month';
            const sub = billing?.subscription;
            // Someone signed in already has the free plan.
            if (!plan.key) return current === undefined ? webui.create('a', { class: 'cta', href: '/dashboard', text: 'Start free' }) : null;
            if (plan.key === current && (!sub || sub.interval === interval)) return null;
            if (!(billing ? billing.canBuy || sub : plan.forSale)) return webui.create('span', { class: 'soon', text: 'Not for sale yet' });
            if (!billing) return webui.create('a', { class: 'cta', href: '/account/subscription', text: 'Choose this plan' });
            // A plan that is ending or not paid for has to be put right first.
            if (sub && (sub.endsAt || !['active', 'trialing'].includes(sub.status))) return null;
            const text = !sub ? (billing.trialDays ? `Start ${billing.trialDays}-day free trial` : 'Choose this plan')
                : plan.key === current ? `Switch to ${t._yearly ? 'yearly' : 'monthly'}` : 'Switch to this plan';
            const button = webui.create('button', { class: 'cta', type: 'button', text, 'aria-label': `${text}: ${plan.name}` });
            button.addEventListener('click', () => t.dispatchEvent(new CustomEvent('choose', { detail: { plan: plan.key, interval } })));
            return button;
        },
        renderState() {
            const t = this;
            if (!t._plans) return;
            t._toggle.style.display = t._plans.some(p => p.yearlyCharge > 0 || p.yearlyChargePerUser > 0) ? '' : 'none';
            const isForSale = t._billing ? t._billing.canBuy || t._billing.subscription : t._plans.some(p => p.forSale);
            t._notice.innerText = isForSale ? '' : 'Paid plans are not for sale yet. Plans and prices may change before they are.';
            t._plans.forEach(plan => {
                const card = t._list.querySelector(`[data-plan="${CSS.escape(plan.key)}"]`);
                if (!card) return;
                card.querySelector('.mark').innerText = plan.key === t.current ? 'Your current plan' : '';
                card.querySelector('.price').innerText = t.priceOf(plan);
                card.querySelector('.action').replaceChildren(...[t.actionFor(plan)].filter(Boolean));
            });
        },
        shadowTemplate: `
<p class="notice"></p>
<webui-toggle-icon label="Pay yearly" title-on="Show monthly prices" title-off="Show yearly prices" icon-on="toggle-on|fill" icon-off="toggle-off" theme-on="success" theme-off="shade"></webui-toggle-icon>
<div class="plans"></div>
<style type="text/css">
:host { display:block; }
webui-toggle-icon { margin:0.5rem 0 1.5rem; }
.plans { display:grid; grid-template-columns:repeat(auto-fit, minmax(16rem, 1fr)); gap:1.25rem; align-items:stretch; }
/* Each card spans six rows of the grid and shares them (subgrid), so prices and buttons line up across the cards. */
.plan { position:relative; display:grid; grid-row:span 6; grid-template-rows:subgrid; align-content:start; gap:0.9rem; padding:1.75rem 1.5rem; border-radius:calc(var(--corners, 4px) * 1.5); border:1px solid var(--color-line, color-mix(in srgb, currentColor 15%, transparent)); background:var(--color-surface, var(--color-background)); color:inherit; }
.plan.featured { border-color:var(--color-primary); background:var(--color-surface-raised, var(--color-background)); box-shadow:0 1.25rem 3rem rgb(0 0 0 / 35%); }
.badge { position:absolute; top:-0.8rem; left:1.5rem; background:var(--color-primary); color:var(--color-primary-offset); padding:0.15rem 0.75rem; border-radius:1rem; font-size:0.8em; font-weight:700; }
/* Name, what it is for, price, then the button, with the limits last, so the buttons line up across the cards. */
h3 { order:0; margin:0; font-size:1.2rem; color:inherit; }
p:not([class]) { order:1; color:var(--color-muted, inherit); }
.price { order:2; align-self:end; font-family:var(--font-family-display, inherit); font-size:1.6rem; font-weight:700; letter-spacing:-0.01em; line-height:1.2; }
.mark { order:3; font-size:0.9em; color:color-mix(in srgb, var(--color-success) 55%, var(--color-white, #fff)); font-weight:700; }
.action { order:4; }
dl { order:5; margin:0; padding-top:1rem; border-top:1px solid var(--color-line, color-mix(in srgb, currentColor 15%, transparent)); display:flex; flex-direction:column; gap:0.6rem; flex-grow:1; }
.cta, .soon { display:flex; align-items:center; justify-content:center; box-sizing:border-box; width:100%; min-height:2.75rem; font:inherit; background:transparent; text-align:center; font-weight:600; padding:0.5rem 1rem; border-radius:var(--corners, 4px); border:1px solid var(--color-line-strong, color-mix(in srgb, currentColor 30%, transparent)); color:inherit; text-decoration:none; }
.featured .cta { background:var(--color-primary); color:var(--color-primary-offset); border-color:var(--color-primary); }
button.cta { cursor:pointer; }
.cta:hover { filter:brightness(1.12); }
.soon { border-style:dashed; color:var(--color-muted, inherit); font-weight:500; }
.cta:focus-visible { outline:var(--focus-outline, 3px solid var(--color-info)); outline-offset:var(--focus-offset, 2px); }
p { margin:0; }
.mark:empty, .notice:empty { display:none; }
.notice { color:var(--color-muted, inherit); }
dl div { display:flex; justify-content:space-between; gap:1rem; font-size:0.92em; }
dt, dd { margin:0; }
dt { color:var(--color-muted, inherit); }
dd { text-align:right; font-weight:600; }
</style>
`
    });
}
