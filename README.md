# Software Factory

A local web app that hands your tasks to command-line coding agents, moves each one along a line of roles, and brings the results back for you to decide. It works with Claude Code, Codex, OpenCode, local models and any other agent you can start from a terminal.

Everything runs on your computer. The app listens on `localhost` only.

![The Tasks screen: a production line from Backlog to Done, with six tasks waiting for a decision](docs/images/tasks.png)

- [Start](#start)
- [How to use it](#how-to-use-it)
- [What do I press to…](#what-do-i-press-to)
- [The line](#the-line)
- [Safety](#safety)
- [Data](#data)
- [Changing the app](#changing-the-app)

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

The app suggests a setup command and checks. Correct them if they are wrong, because the checks decide whether work counts as finished. Under **Notes for agents**, write what a new colleague would need to know.

If your code needs files that git ignores, such as `.env`, list them in **More settings** under **Files to copy**.

![Settings for a repo: setup command, checks and notes for agents](docs/images/repo.png)

### 3. Add tasks

Open **Tasks** and press **Add tasks**. Write one task per line. Indent a line to add detail to the task above it.

- **Agent:** who writes the code. Leave it on the default or switch for these tasks.
- **How to work:** let triage decide, always use the full line, or go straight to code.
- **Repo:** choose **Several, let the foreman plan it** when the work touches more than one.
- **Do these in order:** each task starts after you accept the one before, and builds on it.

Press **Run**, or **Add to backlog** to start them later.

![Adding a list of three tasks](docs/images/add-tasks.png)

A task that goes through triage, coding and review takes about three agent runs, and a planned one takes four. Choose **Straight to code** for simple work, and set a daily limit in **Settings** under **Limits**.

### 4. Approve plans

Larger tasks stop with a plan before any code is written. Press **Approve plan**, change it yourself with **Edit plan**, or say what should change and press **Send back**.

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

### 7. Map your services

If your repos work together, open **System map**. Press **Scan repos** and an agent drafts the map, or use **Add part** and draw it yourself. To connect two parts, drag from the right side of one to the left side of the other. Click a part or a link to edit it.

![A map of a webshop: a storefront, two services, a database, a queue and a payment provider](docs/images/system-map.png)

The map becomes a skill that says who calls whom, which contracts are shared, and in which order to change things. Every task in a linked repo gets it. Press **View skill** to read it, and **Install skill** to use it in Claude Code and Codex outside the factory too.

<details>
<summary>What the skill looks like</summary>

![The skill written from the map](docs/images/skill.png)

</details>

Scan again whenever you like. The app lists where the map and the code differ, and you choose what to change.

### 8. Give roles their own agents

Open **Roles** to see who does what. Click a role to choose its agent and change its instructions. Giving the reviewer a different agent from the coder gets you a second opinion.

![The roles: a foreman above triage, design, spec, implement and review](docs/images/roles.png)

### 9. Let it learn from you

The factory records your corrections, answers, decisions and hand edits. After ten new ones, or when you press **Look for lessons** in **Learning**, the coach looks for a pattern and suggests better instructions.

Press **Try on past tasks** to repeat finished tasks with the old and the new wording and compare them. Then press **Accept** or **Turn down**. Nothing changes until you accept, and every earlier wording stays available under **Earlier versions** in the role.

![A suggestion with its reason and a comparison on two past tasks](docs/images/learning.png)

This improves instructions, not the model itself. **Scorers** can also grade work after you accept it. They start turned off, because each score is an extra run.

### 10. Automate the routine

In **Automations**, press **Add schedule** to add tasks at set times, or **Import GitHub issues** to turn issues with a label you choose into tasks. The import needs the GitHub command `gh`, signed in. Both only work while the app is open.

![Two schedules](docs/images/automations.png)

## What do I press to…

| I want to… | Go to |
|---|---|
| Stop everything now | **Tasks**, then **Stop all** |
| Stop one task | The task, then **Stop** |
| Let running tasks finish but start no new ones | **Tasks**, then **Pause queue** |
| Use another agent for one task | The task, then **Agent** on the right |
| Change how many tasks run at once | **Settings**, **Limits** |
| Set a spending or token limit for each day | **Settings**, **Limits** |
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

Failed checks and must-fix review comments go back to the coder by themselves, twice at most by default. If the agent changes part-way, the new one gets a handover note and the files as they are.

For each task, choose how to work:

- **Let triage decide:** small tasks skip the plan and the review
- **Full line:** always a plan and a review
- **Straight to code:** only the coder and your checks

Accepted work is committed on its own `factory/…` branch. For a folder without git, the changes are written back to the folder.

## Safety

- Agents run commands with your user account. A separate working copy protects your files from ordinary mistakes, but it is not a security boundary.
- For a real boundary, set a repo to run in a Docker container under its **More settings**. The agent then sees only the working copy, but it can still reach the internet. Foreman, mapper, coach and scorer always run on this computer and may only read.
- Only register code you trust. `claude -p` runs a project's own hooks and MCP servers without asking.
- Only Claude Code can ask for permission during a run. Codex stays inside its sandbox, and OpenCode follows its own settings.
- Secrets are encrypted in the database. Known secrets and common kinds of keys are removed from logs, but that is best effort.
- Text from GitHub issues is marked as coming from someone you may not know. That lowers the risk of an issue misleading an agent but does not remove it.

## Data

Data lives in `.software-factory` in your home folder: `factory.db`, `backups`, `logs` and `work`. The app makes a backup every day and before an upgrade. Set `FACTORY_HOME` to move the folder and `FACTORY_PORT` to change the port.

## Changing the app

```
npm install
npm run build
npm test
```

- `server/src/adapters`: one file for each kind of agent
- `server/src/roles.ts`: the roles and the instructions they start with
- `server/src/runner.ts`: the queue and the line
- `server/src/jobs.ts`: scans, lessons, scores and replays
- `web/src`: the screens
- `npm run doctor`: tests the agents from a terminal
- [docs/PLAN.md](docs/PLAN.md): what is built and what could come next
