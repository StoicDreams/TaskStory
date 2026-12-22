/* Buying a Task Story plan and managing it, on My Subscription. Paddle.com is the seller, so its checkout (Paddle.js) takes
 * the card, and nothing about the card comes here. MyFi decides what can be bought, and turns the plan on when Paddle tells
 * it about the payment.
 * Set the `plans` property to the plans, then `state` to what taskstory/billing answers with. choose({ plan, interval })
 * buys a plan, or changes to it.
 */
"use strict"
{
    const PADDLE_JS = 'https://cdn.paddle.com/paddle/v2/paddle.js';
    const WAIT_TRIES = 30;
    const WAIT_MS = 2000;

    // Paddle sends amounts in the currency's smallest unit, such as cents, or whole yen.
    function money(amount, currency) {
        const format = new Intl.NumberFormat(undefined, { style: 'currency', currency });
        return format.format(Number(amount) / 10 ** format.resolvedOptions().maximumFractionDigits);
    }
    const day = value => new Date(value).toLocaleDateString();
    const seatCount = count => `${count} seat${count === 1 ? '' : 's'}`;
    // A Team plan is billed for each teammate besides the owner, and with none at the Single Developer Pro price.
    const teammates = count => count ? `${count} ${count === 1 ? 'teammate' : 'teammates'}` : 'no teammates';

    // Paddle.js is only loaded to pay. It has to come from Paddle, and is set up once for a page.
    let paddle;
    let onCompleted = null;
    function loadPaddle({ environment, clientToken }) {
        paddle ??= new Promise((resolve, reject) => {
            if (window.Paddle) return resolve();
            const script = webui.create('script', { src: PADDLE_JS });
            script.addEventListener('load', () => resolve());
            script.addEventListener('error', () => { script.remove(); reject(new Error('Could not load Paddle\'s checkout. Check your connection or content blocker, then try again.')); });
            document.head.appendChild(script);
        }).then(() => {
            if (environment === 'sandbox') window.Paddle.Environment.set('sandbox');
            window.Paddle.Initialize({ token: clientToken, eventCallback: ev => { if (ev.name === 'checkout.completed') onCompleted?.(); } });
            return window.Paddle;
        });
        paddle.catch(() => { paddle = null; });
        return paddle;
    }

    webui.define('app-billing', {
        preload: 'app:store button flex paper alert',
        props: {
            plans: {
                get() { return this._plans; },
                set(value) { this._plans = value; }
            },
            state: {
                get() { return this._state; },
                set(value) {
                    this._state = value;
                    this.render();
                }
            },
        },
        // Runs one request at a time, and shows what went wrong.
        async act(handler) {
            const t = this;
            if (t._busy) return;
            t._busy = true;
            t._error?.removeAttribute('show');
            try {
                await handler(window.taskStory.api);
            } catch (ex) {
                if (!t._error) return;
                t._error.innerText = window.taskStory.message(ex);
                t._error.setAttribute('show', '');
                t._error.scrollIntoView?.({ block: 'nearest' });
            } finally {
                t._busy = false;
            }
        },
        // Tells the whole app that the plan changed, which loads this page again.
        async changed(message) {
            webui.alert(webui.escapeHtml(message), 'success');
            await window.taskStory.sessionChanged();
        },
        choose(choice) {
            return this._state.subscription ? this.change(choice) : this.buy(choice);
        },
        buy({ plan, interval }) {
            const t = this;
            return t.act(async api => {
                const [checkout, Paddle] = await Promise.all([api.request('POST', 'billing/checkout', { plan, interval }), loadPaddle(t._state)]);
                onCompleted = () => t.confirmPurchase(api, Paddle);
                Paddle.Checkout.open({
                    items: [{ priceId: checkout.priceId, quantity: checkout.quantity }],
                    customData: checkout.customData,
                    ...(checkout.customerId ? { customer: { id: checkout.customerId } } : {}),
                    settings: { displayMode: 'overlay', variant: 'one-page', allowLogout: false },
                });
            });
        },
        // Paddle tells MyFi about a purchase, usually within seconds. Only MyFi knows when the plan is on.
        async confirmPurchase(api, Paddle) {
            onCompleted = null;
            for (let tries = 0; tries < WAIT_TRIES; tries++) {
                const state = await api.request('GET', 'billing').catch(() => null);
                if (state?.subscription) {
                    Paddle.Checkout.close();
                    return this.changed('Your plan is on. Thank you!');
                }
                await new Promise(resolve => setTimeout(resolve, WAIT_MS));
            }
            webui.alert('Your order went through, and your plan will be on in a few minutes. Open this page again to see it.', 'info');
        },
        change(choice) {
            const t = this;
            return t.act(async api => {
                const cost = await api.request('POST', 'billing/change/preview', choice);
                const plan = t._plans.find(p => p.key === choice.plan);
                if (cost.when === 'stay') return t.stayYearly();
                const seats = window.taskStory.isTeamPlan(plan) ? (cost.seats ? ` for ${seatCount(cost.seats)}` : ' with no teammates yet') : '';
                // A yearly plan going monthly switches when its year ends, so nothing paid for the year is lost.
                if (cost.when === 'end') {
                    const seatsThen = seats && ', for the seats used in the month before';
                    webui.dialog.confirm(webui.escapeHtml(`Switch to ${plan.name}, paid monthly, on ${day(cost.at)}? Your yearly plan stays as it is until then, and your first monthly payment is that day${seatsThen}.`), () => {
                        t.act(async () => {
                            await api.request('POST', 'billing/change', choice);
                            await t.changed(`Your plan switches to ${plan.name}, paid monthly, on ${day(cost.at)}.`);
                        });
                    });
                    return;
                }
                const now = Number(cost.dueNow) > 0 ? `You pay ${money(cost.dueNow, cost.currency)} now.` : 'You pay nothing now.';
                const next = cost.nextAt ? ` Your next payment is on ${day(cost.nextAt)}, currently ${money(cost.nextTotal, cost.currency)}.` : '';
                webui.dialog.confirm(webui.escapeHtml(`Switch to ${plan.name}, paid ${choice.interval === 'year' ? 'yearly' : 'monthly'}${seats}? ${now}${next}`), () => {
                    t.act(async () => {
                        await api.request('POST', 'billing/change', choice);
                        await t.changed(`You are now on the ${plan.name} plan.`);
                    });
                });
            });
        },
        // Takes away the switch to monthly that a yearly plan was set to make.
        stayYearly() {
            const t = this;
            return t.act(async api => {
                await api.request('POST', 'billing/change', { plan: t._state.subscription.plan, interval: 'year' });
                await t.changed('Your plan stays yearly.');
            });
        },
        // Offers both ways to cancel, with what each means.
        askCancel() {
            const t = this;
            return t.act(async api => {
                const { isTrial, endsAt, refund, currency } = await api.request('POST', 'billing/cancel/preview', {});
                const cancel = (when, message) => t.act(async () => {
                    await api.request('POST', 'billing/cancel', { when });
                    await t.changed(message);
                });
                const back = Number(refund) > 0 ? `End now and refund ${money(refund, currency)}` : 'End now';
                const atEnd = t.button(`End on ${day(endsAt)}`, 'warning', 'calendar', () => cancel('end', `Your plan ends on ${day(endsAt)}.`));
                const now = t.button(back, 'danger', 'xmark', () => cancel('now', 'Your plan has ended.'));
                const keep = t.button('Never mind', 'shade', '', () => t.render());
                t._actions.replaceChildren(
                    webui.create('p', { class: 'my-0', text: isTrial ? 'You won\'t be charged either way. When should your trial end?' : 'You won\'t be charged again. When should your plan end?' }),
                    atEnd, now, keep,
                );
            });
        },
        button(text, theme, icon, handler) {
            const button = webui.create('webui-button', { theme, ...(icon ? { 'start-icon': icon } : {}), text });
            button.addEventListener('click', handler);
            return button;
        },
        render() {
            const t = this;
            const { subscription: sub } = t._state;
            t._error = webui.create('webui-alert', { variant: 'danger' });
            if (!sub) {
                t.replaceChildren(t._error);
                return;
            }
            const paper = webui.create('webui-paper', { elevation: '5', class: 'pa-3 mt-3' });
            const col = webui.create('webui-flex', { column: '', gap: '2' });
            const isBehind = sub.status === 'past_due' || sub.status === 'paused';
            col.append(
                webui.create('h2', { class: 'my-0', text: 'Billing' }),
                webui.create('p', { class: 'my-0', text: t.describe(sub) }),
            );
            t._actions = webui.create('webui-flex', { wrap: '', gap: '2', align: 'center' });
            t._actions.appendChild(t.button('Change Card', isBehind ? 'primary' : 'shade', 'credit-card', () => t.act(async api => {
                const [{ transactionId }, Paddle] = await Promise.all([api.request('POST', 'billing/card', {}), loadPaddle(t._state)]);
                onCompleted = () => { onCompleted = null; Paddle.Checkout.close(); t.changed('Your card was changed.'); };
                Paddle.Checkout.open({ transactionId, settings: { displayMode: 'overlay', variant: 'one-page' } });
            })));
            t._actions.appendChild(t.button('Invoices', 'shade', 'receipt', () => t.act(async api => {
                location.assign((await api.request('POST', 'billing/portal', {})).url);
            })));
            t._actions.appendChild(sub.endsAt
                ? t.button('Keep My Plan', 'primary', 'check', () => t.act(async api => {
                    await api.request('POST', 'billing/keep', {});
                    await t.changed('Your plan goes on.');
                }))
                : t.button('Cancel Plan', 'danger', 'xmark', () => t.askCancel()));
            if (sub.switchesTo && !sub.endsAt) t._actions.appendChild(t.button('Stay Yearly', 'shade', 'calendar', () => t.stayYearly()));
            col.append(t._actions, webui.create('p', { class: 'f-small my-0', text: 'Payments are processed by Paddle.com, our reseller.' }));
            paper.appendChild(col);
            t.replaceChildren(t._error, paper);
        },
        describe(sub) {
            const plan = this._plans.find(p => p.key === sub.plan);
            const isYearly = sub.interval === 'year';
            const isTeam = window.taskStory.isTeamPlan(plan);
            if (sub.status === 'past_due') return 'Your last payment did not go through. We will try again, but your plan stops if it keeps failing. Change your card to keep it.';
            if (sub.status === 'paused') return 'Your plan is paused because a payment did not go through. Change your card, or resume it from Invoices.';
            if (sub.endsAt) return `Your plan ends on ${day(sub.endsAt)}, and you won't be charged again.`;
            if (sub.status === 'trialing') {
                const start = `Your free trial ends on ${day(sub.trialEndsAt)}. Cancel before then and you pay nothing.`;
                if (!isTeam) return `${start} After it, you pay ${isYearly ? 'yearly' : 'monthly'}.`;
                return isYearly
                    ? `${start} After it, you pay yearly for the teammates in your plan, ${teammates(sub.nextSeats)} now, or the Single Developer Pro price with none.`
                    : `${start} When it ends, you pay for the teammates who used it, ${teammates(sub.nextSeats)} so far, or the Single Developer Pro price with none, and then each month the same way.`;
            }
            if (sub.switchesTo) {
                const to = this._plans.find(p => p.key === sub.switchesTo.plan);
                const seats = window.taskStory.isTeamPlan(to) ? ', for the seats used in the month before' : '';
                return `Your plan is paid until ${day(sub.renewsAt)}. It then switches to ${to?.name ?? sub.switchesTo.plan}, paid monthly, and your first monthly payment is that day${seats}.`;
            }
            if (!isTeam) return `Your next ${isYearly ? 'yearly' : 'monthly'} payment is on ${day(sub.renewsAt)}.`;
            if (isYearly) {
                const paid = sub.paidSeats ? teammates(sub.paidSeats) : 'just you, at the Single Developer Pro price';
                const next = sub.nextSeats ? `the teammates in your plan, ${teammates(sub.nextSeats)} now` : 'just you, unless someone joins';
                return `Your plan is paid until ${day(sub.renewsAt)} for ${paid}. It then renews for ${next}.`;
            }
            return `Your next payment is on ${day(sub.renewsAt)}, for the teammates who used it since your last one: ${teammates(sub.nextSeats)} so far. With none, it costs the same as Single Developer Pro.`;
        },
    });
}
