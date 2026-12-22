<webui-data data-page-title="Help: Workflow" data-page-subtitle="" data-page-description="The recommended team workflow in Task Story: define problems first, give each item one owner, and move work in short, finished iterations."></webui-data>
<webui-data data-page-next-page='{"name": "Help: Dashboard", "href": "/help/dashboard"}'></webui-data>

## Recommended team workflow

Modern teams need tools and standards that help them organize software development, so they spend their time solving problems and delivering solutions in shorter cycles with better user experiences.

Task Story organizes that work by starting with the problems that need solving. Whoever declares a problem focuses on defining it well, without worrying about solutions yet.

## Ownership

Ownership drives iterative development with short release cycles.

Each problem and solution has exactly one owner at a time, and ownership can move between people as the work progresses. One owner doesn't mean only one person works on it. The owner takes the lead and makes the final decisions, weighing the team's discussion, facts, and opinions.

In Task Story, whoever adds an item becomes its owner. A project stays with whoever added it, though anyone in the team can edit it, and a task is always private to the person who added it. To take over a problem or solution, open it and click **Take Ownership**. To hand it back, such as when your part is done or you need questions answered, click **Return to** with the name of whoever had it before you. Each problem and solution shows who created it, which never changes, and its owner history.

<webui-quote theme="success">

When someone declares a new problem, they are its first owner. They describe who is having the problem, what the problem is, where and when it happens, why it is a problem, and how to reproduce it.

When a developer is going to work on a problem, they take ownership of it. They investigate it, document possible solutions, prototype, test, and benchmark where needed, and then decide on and implement the best solution based on what they found.

</webui-quote>

## Define your project

Document the project's high-level details: who will benefit, what it is, where and when it is used, why people need it, and how they will discover and use it.

## Declare and define the problem

All work starts with a problem. It can be something people struggle with, or a feature or goal the project should reach. Problems can come from anywhere: managers, admins, customer feedback, logs, analytics, developers, and more.

Focus on understanding and defining the specific problem. When you can, describe it from the user's point of view, and never prescribe a solution.

<webui-quote theme="success" class="pa-2">Good: As a user, I need a way to purchase service X.</webui-quote>

<webui-quote theme="danger" class="pa-2">Bad: As a user, I need a product page where I can view details of and purchase service X.</webui-quote>

## Prioritize problems

The project owner prioritizes the problems in their project. Order the list by dragging, or with Alt+Arrow keys.

Treat priority as a guide, not a restraint on developers. There may be technical reasons the project owner doesn't know about, or a developer may see two problems as related and want to solve them together even though their priorities are far apart. A developer who changes the order should tell the project owner.

## A developer takes ownership of the problem

When a developer is ready to work on a problem, they click **Take Ownership** on it.

## The developer engineers solutions

The developer opens the problem and proposes possible solutions, which start as concepts, then researches and documents them. Where it makes sense, each solution is prototyped and measured, with documentation showing the results.

Based on what they measured, the developer opens the best solution and clicks **Choose This Solution**. The other proposals are cancelled, and kept for the story.

## Track the work in tasks

Whoever works on the chosen solution adds a task to it for each piece of work they are doing. Tasks are private to the person who adds them.

As the work goes, set the solution's status, until it is done.

## Hand it back for questions and review

When the developer is finished, or needs questions answered, they click **Return to** on the problem, and it goes back to whoever owned it before. That owner reviews the work, answers the questions, or writes down what is wrong with it, and then returns it to the developer in the same way. The owner history on the problem shows each hand-over, so nobody has to ask who has it.

## Resolve problems by publishing their story

When every solution and task of a problem is done or cancelled, close the problem by publishing it as a story.

A story brings together the problem, the solutions that were implemented to resolve it, and the solutions that were considered but dropped. Publishing deletes the problem, its solutions, and their tasks, and the story keeps the record.

## Learn more

- [Try the demo](/demo), with sample work and no account
- [Dashboard](/help/dashboard)
- [Projects](/help/projects), [Problems](/help/problems), [Solutions](/help/solutions), [Tasks](/help/tasks), and [Stories](/help/stories)
- [Writing in Markdown](/help/markdown)
