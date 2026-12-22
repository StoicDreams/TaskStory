<webui-data data-page-title="Continuous Agile Software Engineering" data-page-subtitle="" data-page-description="How Continuous Agile Software Engineering works and how Task Story applies it: problems before solutions, work that links itself, and light documentation."></webui-data>

Some teams ship a new feature every week or two, while others spend months on a handful. The difference is rarely talent, and it is not shortcuts on security or testing. It is usually the workflow: how the team decides what to work on, how it explores options, and how quickly it learns from what it shipped.

Continuous Agile Software Engineering (CASE) is the workflow Task Story is built around. Erik Gassler wrote the book on it, *CASE: Continuous Agile Software Engineering*, and built Task Story to work that way. This page explains the ideas behind it and how each one shows up in the app.

On this page:

- [Agile is a mindset, not a ceremony](#mindset)
- [Start with the problem](#problem-first)
- [Explore more than one solution](#solutions)
- [Record what you dropped, not just what you shipped](#stories)
- [Let the work link itself](#links)
- [Keep documentation light](#documentation)
- [Try it with your team](#try-it)

## Agile is a mindset, not a ceremony {#mindset}

True agile development is developer driven. Developers keep evaluating and adapting to new problems, using what they learned from earlier work, from mistakes, and from customer feedback. That means using the best tool and workflow for each job, even when the answer changes from one task to the next.

CASE takes this one step further: work moves in small, finished pieces, so the team gets feedback early and often, instead of saving everything for a large release.

## Start with the problem {#problem-first}

Most trackers start with a ticket that already describes a fix. By then the team has quietly chosen a solution before it understands the problem.

In Task Story, a problem is written up on its own first: who has it, what it is, where and when it happens, why it matters, and how to reproduce it. Solutions come later, as separate items.

<webui-sideimage src="/img/screenshots/problem.png" alt="A problem in Task Story, described with who, what, where, when, why, and how">

### Questions that define a problem

- **Who** is having this problem?
- **What** is the problem?
- **Where** does it happen?
- **When** does it happen?
- **Why** is it a problem?
- **How** can it be reproduced?

</webui-sideimage>

## Explore more than one solution {#solutions}

A problem worth solving usually has more than one possible answer. Writing each one down as its own solution, with its own investigation, testing, and development notes, lets the team compare them honestly and move quickly from one to the next when an approach does not work out.

Each solution belongs to its problem, and has an owner who drives it. Choosing the one to build cancels the others, and keeps them.

## Record what you dropped, not just what you shipped {#stories}

When the work is finished, the problem and its solutions are published together as a story. The story keeps the solutions you implemented and the ones you dropped, with the notes explaining why.

<webui-sideimage reverse src="/img/screenshots/story.png" alt="A published story showing the problem, the integrated solution, and the dropped solutions">

That history is easy to lose in other tools, where closed tickets disappear and rejected ideas were never written down. In Task Story you can find it by any word or tag, for as long as [your plan](/pricing) keeps stories, so the next person to face a similar problem starts with what the team already learned.

</webui-sideimage>

## Let the work link itself {#links}

Deep trees of epics, stories, and subtasks take time to maintain and rarely match how the work really connects. Task Story has one short path, and links each step for you:

- A solution is made from its problem, and a task from its solution, so nothing is left without a reason for it.
- Features and goals are problems too. Each is something the project needs, with more than one way to get there.
- Projects, problems, and solutions tag themselves from their names, such as `project:customerportal` or `problem:checkouttimeouts`, and whatever belongs to them carries the same tag.
- You add any other tags you need, such as `bug` or `blocked`.

Filtering the dashboard by a tag shows everything connected to it.

## Keep documentation light {#documentation}

Documentation should support the work, not compete with it. Task Story gives each item a short, guided set of fields, so the team writes what matters and gets back to building. Everything is written in Markdown and can be copied out as Markdown or HTML.

## Guides

- [Problem statement template](/guides/problem-statement-template): the six questions with a worked example, ready to copy
- [How to record rejected solutions](/guides/record-rejected-solutions): what to write down before it is forgotten
- [Agile without sprints](/guides/agile-without-sprints): what sprints do for a team, and what can take their place

## Try it with your team {#try-it}

Task Story is free for one developer, and Team plans add a shared space with a seat for each teammate.

<webui-flex gap="2" wrap>
<webui-button theme="primary" start-icon="rocket" href="/dashboard">Try It Free</webui-button>
<webui-button theme="secondary" start-icon="play" href="/demo">Try the Demo</webui-button>
<webui-button theme="info" start-icon="list-check" href="/help/workflow">Read the Workflow Guide</webui-button>
<webui-button theme="shade" start-icon="book" href="https://www.softwarestandards.dev/continuous-agile-software-engineering">Read about CASE</webui-button>
</webui-flex>
