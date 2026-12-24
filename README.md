# Software Factory

A local web app that hands your tasks to command-line coding agents, moves each one along a line of roles, and brings the results back for you to decide. It can also look for the cause of a bug, in one repo or across a system you have drawn. It works with Claude Code, Codex, OpenCode, local models and any other agent you can start from a terminal.

Everything runs on your computer. The app listens on `localhost` only.

![The Tasks screen: a production line from Backlog to Done, with six tasks waiting for a decision](docs/images/tasks.png)

- [Start](#start)
- [How to use it](#how-to-use-it)
- [What do I press to…](#what-do-i-press-to)
- [The line](#the-line)
- [Safety](#safety)
- [Data](#data)
- [Changing the app](#changing-the-app)
- [Licence](#licence)

The pictures show sample data.

## Start

You need [Node.js](https://nodejs.org) 22.13 or newer, git, and at least one agent CLI that you have already signed in to.

```
git clone https://github.com/idawud/software-factory.git
```

- **Windows:** double-click `start.cmd`
- **macOS or Linux:** run `sh start.sh`

Your browser opens at http://localhost:4400. There is nothing to install or build. To stop, press Ctrl+C in the window that opened, or close it.

## How to use it

### 1. Check your agents

Open **Agents** and press **Test** on each one you use. The test sends a few short prompts, which uses a little of your allowance. Press **Make default** on the one that should do most of the work.

To add OpenCode, a second model or your own command, press **Add agent**. For a local model, start Ollama or LM Studio first.

![The Agents screen after testing Claude Code and Codex](docs/images/agents.png)

### 2. Register your repos

Open **Repos** and press **Register repo**. Browse to a folder, or paste its path, and press **Use this folder**. Folders without git work too.

The app suggests a run command, a setup command and checks. Correct them if they are wrong, because the checks decide whether work counts as finished. Under **Notes for agents**, write what a new colleague would need to know.

- **Run command** starts the app itself, such as `npm run dev`. If the folder offers several ways, press the one you want.
- **Setup command** runs once in each new working copy.
- **Checks** run after every change.

If your code needs files that git ignores, such as `.env`, list them in **More settings** under **Files to copy**.

![Settings for a repo: run command, setup command, checks and notes for agents](docs/images/repo.png)

With the run command saved, press **Start app** on the Repos screen to run the app from its own folder. **Show output** follows what it prints, and debugging agents get the latest output too.

![An app started from the Repos screen, with its output and address](docs/images/run-app.png)

### 3. Add tasks

Open **Tasks** and press **Add tasks**. Under **One task**, write a title and describe the work in the editor. It is Markdown with buttons for headings, lists, checklists, code and links, and a **Preview**.

To add screenshots, logs or other files, paste them, drop them on the editor or press **Attach files**. The agent gets them next to the code, and they never become part of the result.

![Adding a task with a screenshot and a log file](docs/images/add-tasks.png)

Under **List of tasks**, write one task per line. Indent a line to add detail to the task above it.

<details>
<summary>Adding a list</summary>

![Adding a list of three tasks](docs/images/add-list.png)

</details>

- **Agent:** who writes the code. Leave it on the default or switch for this task.
- **How to work:** let triage decide, use the full line, or only plan and code.
- **Repo:** choose **Several, let the foreman plan it** when the work touches more than one.
- **Do these in order:** in a list, each task starts after you accept the one before, and builds on it.

Press **Run task**, or **Add to backlog** to start later. If you close the window without adding, what you wrote is still there when you open it again.

A task that goes through triage, planning, coding and review takes about four agent runs. Choose **Plan, then code** for simple work, and set a daily limit in **Settings** under **Limits**.

### 4. Approve plans

Every task stops with a plan, and no code is written before you approve it. Press **Approve plan**, change it yourself with **Edit plan**, or say what should change and press **Send back**.

This also holds for scheduled tasks and imported issues. To let small tasks go straight to code, change **Plan approval** in **Settings**.

![A plan waiting for approval](docs/images/approve-plan.png)

<details>
<summary>Choosing a design</summary>

Tasks that change a screen come with a few mock-ups. Look through the tabs, add a note if you like, and press **Use this design**.

![Three mock-ups of a rewards screen to choose from](docs/images/choose-design.png)

</details>

<details>
<summary>Approving a split across repos</summary>

When a task touches several repos, the foreman splits it. Whatever provides something comes before whatever uses it. Change the parts if you need to, then press **Start these 2 parts**.

![A task split into one part for each of two repos](docs/images/split.png)

</details>

### 5. Answer the Inbox

Everything that waits for you is in the **Inbox**. Claude Code can ask for permission during a run: press **Allow once**, or press **Deny** and say what to do instead. Any agent can stop with a question, and your answer continues the work.

To hear about it while you do something else, turn on notifications in **Settings**.

![The Inbox with a permission request and a question](docs/images/inbox.png)

### 6. Decide on the result

A finished task shows the agent's summary, your checks and the reviewer's comments. Look at **Changes** for the code itself.

- **Accept** commits the work on its own branch. Then press **Merge** on the same page, or **Push and open pull request**.
- **Send back** continues the work with your comments. With **Next run by** you can give it to another agent.
- **Send review comments back** has the agent fix what the reviewer found.
- **Discard** deletes the work.

You can also press **Open working copy** and edit the files yourself before you accept.

![A finished task with passed checks and two review comments](docs/images/review-result.png)

### 7. Draw your system

If your repos work together, open **System map**. Press **Scan repos** and an agent drafts the map, or draw it yourself. A new map can start empty or from an example, such as a work queue, publish and subscribe, or services behind a gateway.

![A webshop with services, a database, a Kafka topic, a worker and a payment provider. The link that publishes to the topic is selected](docs/images/system-map.png)

- **Parts:** drag them in from the left. There are people, apps, gateways, services, workers, functions, scheduled jobs, queues, topics, event buses, event streams, databases, caches, file storage, search indexes, outside services, boundaries and notes.
- **Links:** drag from a dot on one part to a dot on another. The app guesses the kind, for example "publishes to" for a topic. On the right you set the direction (one way, both ways or none), whether the sender waits for an answer, the protocol, what passes over the link, and what happens when it fails.
- **Lines:** a solid line waits for an answer. A dashed line is asynchronous.
- **Boundaries:** drag parts into one to show a team, a network or a cluster.
- **Flows:** press **Add flow** and click the links in the order they happen, such as everything after an order is placed.
- **Arranging:** undo and redo, copy and duplicate, select several with Shift and line them up, or press **Tidy up**.
- **Taking it elsewhere:** **Copy as Mermaid** or **Download picture**.

The map becomes a skill that says who calls whom, which messages are asynchronous, which contracts are shared, and in which order to change things. Every task in a linked repo gets it, so link each part to its repo. Press **View skill** to read it, and **Install skill** to use it in Claude Code and Codex outside the factory too.

<details>
<summary>Examples to start from</summary>

![Choosing an example for a new map](docs/images/new-map.png)

</details>

<details>
<summary>What the skill looks like</summary>

![The skill written from the map](docs/images/skill.png)

</details>

Scan again whenever you like. The app lists where the map and the code differ, and you choose what to change.

### 8. Find the cause of a problem

Open **Debug** and press **Start debugging**, or press **Debug** on a repo or a system map. Say what goes wrong and add a screenshot or a log. Then choose where to look:

- **One repo**, or
- **a system you have drawn.** The agent gets a copy of every repo you tick and the map, and starts where the problem shows up.

Tick more than one agent under **Who looks into it** to get independent opinions. Under **Which code**, you can include changes you have not committed.

![Starting two agents on a problem in the webshop](docs/images/start-debugging.png)

The agent works in a throwaway copy, so it can run things and add logging without touching your code. It comes back with the culprit: the line, the reason, the evidence and, for a system, the way through the map.

![A culprit: the line of code, the reason and the trail through the map](docs/images/culprit.png)

Change the suggested fix if you like, then press **Approve and start the fix**. It becomes a normal task that already knows the cause, or one task for each repo that has to change. As with any task, you approve its plan before code is written. If you do not agree, open **Not convinced?** and say what does not fit.

![Approving two fixes, one for each repo](docs/images/approve-fix.png)

### 9. Give roles their own agents

Open **Roles** to see who does what. Click a role to choose its agent and change its instructions. Giving the reviewer a different agent from the coder gets you a second opinion.

![The roles: a foreman above triage, design, spec, implement and review](docs/images/roles.png)

### 10. Let it learn from you

The factory records your corrections, answers, decisions and hand edits. After ten new ones, or when you press **Look for lessons** in **Learning**, the coach looks for a pattern and suggests better instructions.

Press **Try on past tasks** to repeat finished tasks with the old and the new wording and compare them. Then press **Accept** or **Turn down**. Nothing changes until you accept, and every earlier wording stays available under **Earlier versions** in the role.

![A suggestion with its reason and a comparison on two past tasks](docs/images/learning.png)

This improves instructions, not the model itself. **Scorers** can also grade work after you accept it. They start turned off, because each score is an extra run.

### 11. Automate the routine

In **Automations**, press **Add schedule** to add tasks at set times, or **Import GitHub issues** to turn issues with a label you choose into tasks. The import needs the GitHub command `gh`, signed in. Both only work while the app is open.

![Two schedules](docs/images/automations.png)

## What do I press to…

| I want to… | Go to |
|---|---|
| Stop everything now | **Tasks**, then **Stop all** |
| Stop one task | The task, then **Stop** |
| Start or stop one of my apps | **Repos**, **Start app** or **Stop app** |
| Find out why something breaks | **Debug**, **Start debugging** |
| Show an agent what still looks wrong | The task, paste a screenshot under **What should change**, then **Send back** |
| Let running tasks finish but start no new ones | **Tasks**, then **Pause queue** |
| Use another agent for one task | The task, then **Agent** on the right |
| Change how many tasks run at once | **Settings**, **Limits** |
| Set a spending or token limit for each day | **Settings**, **Limits** |
| Let small tasks skip the plan | **Settings**, **Plan approval** |
| Stop being asked about a safe command | **Agents**, **Edit** on Claude Code, **Always allow** |
| Give checks a password or key | **Settings**, **Secrets** |
| See what an agent did, step by step | The task, then **Activity** |
| See what everything used | **Runs** |
| Go back to earlier instructions | **Roles**, the role, **Earlier versions** |
| Make or restore a backup | **Settings**, **Backup** |

## The line

| Role | What it does | You decide |
|---|---|---|
| Foreman | Splits work that touches several repos | Approve or change the split |
| Triage | Checks that the task is clear, sizes it, picks the steps | Answer a question, if it has one |
| Design | Makes a few screen mock-ups | Choose one |
| Spec | Writes the plan | Approve or edit the plan |
| Implement | Writes the code | |
| Checks | The app runs your build and tests itself | |
| Review | Reads the change with fresh eyes | |
| | | Accept, send back or discard |

Beside the line, the **debugger** looks for the cause of a problem, and you approve the culprit before it becomes a task.

Failed checks and must-fix review comments go back to the coder by themselves, twice at most by default. If the agent changes part-way, the new one gets a handover note and the files as they are.

For each task, choose how to work:

- **Let triage decide:** small tasks skip the review
- **Full line:** always a review
- **Plan, then code:** no triage and no review

All three stop for your approval of the plan. If you turn that off in **Settings**, small tasks skip the plan and the third way is called **Straight to code**.

Accepted work is committed on its own `factory/…` branch. For a folder without git, the changes are written back to the folder.

## Safety

- Agents run commands with your user account. A separate working copy protects your files from ordinary mistakes, but it is not a security boundary.
- For a real boundary, set a repo to run in a Docker container under its **More settings**. The agent then sees only the working copy, but it can still reach the internet. Foreman, mapper, coach and scorer always run on this computer and may only read.
- A debugging agent may run your code, in its own copy. Tell it in the details if something must not be touched, such as a shared database.
- Files you attach go to the agent as they are. Look through a log for passwords first.
- Only register code you trust. `claude -p` runs a project's own hooks and MCP servers without asking.
- Only Claude Code can ask for permission during a run. Codex stays inside its sandbox, and OpenCode follows its own settings.
- Secrets are encrypted in the database. Known secrets and common kinds of keys are removed from logs, but that is best effort.
- Text from GitHub issues is marked as coming from someone you may not know. That lowers the risk of an issue misleading an agent but does not remove it.

## Data

Data lives in `.software-factory` in your home folder: `factory.db`, `files`, `backups`, `logs` and `work`. The app makes a backup every day and before an upgrade. A backup does not hold the files you attached. Set `FACTORY_HOME` to move the folder and `FACTORY_PORT` to change the port.

## Changing the app

```
npm install
npm run build
npm test
```

- `server/src/adapters`: one file for each kind of agent
- `server/src/roles.ts`: the roles and the instructions they start with
- `server/src/runner.ts`: the queue and the line
- `server/src/debug.ts`: investigations
- `server/src/graph.ts`: parts, links and layout of the system map
- `server/src/jobs.ts`: scans, lessons, scores and replays
- `web/src`: the screens
- `npm run doctor`: tests the agents from a terminal
- [docs/PLAN.md](docs/PLAN.md): what is built and what could come next

## Licence

Software Factory is under the [MIT License](LICENSE), so you may use, change and share it, as long as you keep the copyright notice.

The built app contains open-source software by others. Their licences are in [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt), which `npm run build` keeps up to date.
