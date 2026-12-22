<webui-data data-page-title="Problem Statement Template" data-page-subtitle="" data-page-description="A copy-and-paste problem statement template for software teams, with six questions to answer, a worked example, and the mistakes that hide the real problem."></webui-data>
<webui-data data-page-next-page='{"name": "Record Rejected Solutions", "href": "/guides/record-rejected-solutions"}'></webui-data>

A problem statement says what is wrong, for whom, and why it matters, without saying how to fix it. It is a few sentences, not a document. Its job is to let someone who wasn't in the room understand the problem well enough to suggest an answer you hadn't thought of.

## The template

Copy this into your tracker, a pull request, or a document:

```markdown
## Summary
One or two sentences: who can't do what, and what it costs them.

## Who
Who has this problem? Name the kind of user, and how many if you know.

## What
What happens, and what did they expect to happen?

## Where
Which page, endpoint, device, or environment?

## When
Always, sometimes, or only after something else? Since when?

## Why
Why is it a problem? What does it cost in time, money, or trust?

## How
How can someone else see it for themselves, step by step?
```

Leave a question blank when you don't know the answer yet. A blank is useful: it is the next thing to find out.

## A worked example

This is a made-up problem in an online store.

> **Summary:** Some customers paying on a phone are told their payment failed when it went through, so they pay again.
>
> **Who:** Customers on slow mobile connections. Support handled eleven of these last month.
>
> **What:** The checkout shows "Payment failed" after 30 seconds. The card was charged, and they expected a receipt.
>
> **Where:** The last step of checkout, on the website only.
>
> **When:** When the payment provider takes longer than 30 seconds to answer. It started after the March release.
>
> **Why:** Customers are charged twice, and each case takes support about 20 minutes to refund.
>
> **How:** Limit the browser to a slow connection, delay the provider's test response by 40 seconds, and pay.

Nothing in it says "raise the timeout". That is one answer. Others are to show a "still working" page, to confirm by email, or to make a second payment for the same cart impossible. The team can now weigh all four, because the problem didn't pick one for them.

## Four mistakes that hide the problem

### It is a solution in disguise

"We need a product page" is a decision, not a problem. Ask what people can't do today without it. "Customers can't tell what a service includes before they buy it" leaves room for a page, a preview, or a better description where they already are.

### It has no person in it

"The query is slow" may not matter to anyone. "Managers wait 40 seconds for the Monday report" does, and it says when to stop optimizing.

### It is two problems

If fixing half of it would still be worth releasing, split it. Smaller problems ship sooner, and each gets its own answer.

### It can't be checked

If nobody can say how to see the problem, nobody can say when it is gone. The "How" question is also your test for being done.

## Does it work for features?

Yes. A feature is a problem nobody has solved yet. Describe what people can't do and why they want to, and leave the design for the next step. For a feature, "How" becomes how people get by today.

## How this works in Task Story

[Task Story](/) is project management built around this step. Every piece of work starts as a problem with these same questions as its tabs, and solutions are added to it afterward, as separate items. You can compare them, choose one, and keep the rest.

<webui-sideimage src="/img/screenshots/problem.png" alt="A problem in Task Story, described with who, what, where, when, why, and how">

The [demo](/demo) has sample problems to look at and change. It needs no account.

<webui-flex gap="8" wrap>
<webui-button theme="primary" start-icon="play" href="/demo">Try the Demo</webui-button>
<webui-button theme="shade" start-icon="bullseye" href="/help/problems">How Problems Work</webui-button>
</webui-flex>

</webui-sideimage>
