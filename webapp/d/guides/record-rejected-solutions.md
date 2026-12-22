<webui-data data-page-title="How to Record Rejected Solutions" data-page-subtitle="" data-page-description="Why software teams should write down the options they rejected, what to record for each one, a short template, and when to use a decision record instead."></webui-data>
<webui-data data-page-next-page='{"name": "Agile Without Sprints", "href": "/guides/agile-without-sprints"}'></webui-data>

Code shows what a team built. It doesn't show what the team tried first, or why it stopped. Six months later someone suggests the same idea again, and nobody remembers whether it failed, was too expensive, or was never tried.

Writing down the options you rejected takes a few minutes while you still know the answer. This guide covers what to write, where to keep it, and a template to copy.

## What to record for each option

- **What it was,** in a sentence or two.
- **What you learned:** a measurement, a prototype, a quote from the documentation, or the reason you never got that far.
- **Why you dropped it.** Be specific. "Too slow" ages badly. "Took 4 seconds on a table of 2 million rows" can be checked again.
- **What would change your mind.** Many good ideas are only wrong for now. If the reason was a price, a missing feature, or the size of your team, say so.

## A template

```markdown
# Problem
What we were trying to solve, and for whom.

# Chosen: <name>
Why this one, and what we gave up by choosing it.

# Rejected: <name>
What it was.
What we learned.
Why we dropped it.
Look again if: <what would have to change>
```

## An example

This is a made-up decision.

> **Problem:** Search takes 5 seconds, and support staff use it all day.
>
> **Chosen: a database index on name and email.** Search now takes under 200 milliseconds. We gave up searching inside notes.
>
> **Rejected: a separate search service.** The prototype was fast and searched notes too, but it is another server to run and keep in step with the database. Look again if people ask to search notes.
>
> **Rejected: caching results.** Staff rarely search for the same thing twice, so the cache was almost never used. No reason to look again.

The next person who wants to add a search service can see that it worked, what it would cost, and what to ask users first.

## Is this an architecture decision record?

It is close. An architecture decision record (ADR) is a short document about one significant technical decision: its context, the options considered, the choice, and its consequences. They usually live beside the code, and are numbered and kept for good. Martin Fowler has [a good introduction](https://www.martinfowler.com/bliki/ArchitectureDecisionRecord.html).

Use an ADR when a decision shapes the system for years, such as a database, a framework, or how services talk to each other. Most work is smaller than that. A bug with three possible fixes doesn't deserve a numbered document, but the two you turned down are still worth a few lines where the team already keeps its work.

## Where to keep it

Keep it with the problem it belongs to. A decision is only found again if it is where someone would look:

- **In the pull request** for small choices. It is easy, though rejected ideas are hard to search for later.
- **In the repository** as an ADR, for decisions about the system's design.
- **In your tracker,** on the item for the problem. In many trackers, though, a rejected idea is a closed ticket with no link to the one that won.

## How this works in Task Story

In [Task Story](/), each solution is its own item under the problem it answers, with room for its investigation, testing, and development notes. Choosing one cancels the others without deleting them. When the work is done, the problem is published as a story that holds what shipped, what was dropped, and the notes that explain why.

<webui-sideimage reverse src="/img/screenshots/story.png" alt="A published story showing the problem, the integrated solution, and the dropped solutions">

Stories can be searched by any word in them. The free plan shows them for 90 days and paid plans for a year, and any story can be copied as Markdown, so the ones that matter for longer can go in your repository.

<webui-flex gap="8" wrap>
<webui-button theme="primary" start-icon="play" href="/demo">Try the Demo</webui-button>
<webui-button theme="shade" start-icon="book-open" href="/help/stories">How Stories Work</webui-button>
</webui-flex>

</webui-sideimage>
