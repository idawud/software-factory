# Software Factory

A local web app that hands your tasks to command-line coding agents, moves each one along a line of roles, and brings the results back for you to decide. It works with Claude Code, Codex, OpenCode, local models and any other agent you can start from a terminal.

Everything runs on your computer. The app listens on `localhost` only.

## Start

You need [Node.js](https://nodejs.org) 22.13 or newer, git, and at least one agent CLI that you have already signed in to.

- **Windows:** double-click `start.cmd`
- **macOS or Linux:** run `./start.sh`

Your browser opens at http://localhost:4400. There is nothing to install or build.

## First use

1. **Agents:** press **Test** on each agent you use. The test sends a few short prompts, which uses a little of your allowance.
2. **Settings:** choose the default agent. Set a daily limit if you want one.
3. **Repos:** register your folders. Correct the suggested setup command and checks if they are wrong.
4. **System map:** if your repos work together, add a map and press **Scan repos** for a first draft.
5. **Tasks:** paste a list, one task per line, and run it.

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

Failed checks and must-fix review comments go back to the coder by themselves, twice at most by default.

For each task, choose how to work:

- **Let triage decide:** small tasks skip the plan and the review
- **Full line:** always a plan and a review
- **Straight to code:** only the coder and your checks

Each role can use its own agent, so Codex can review what Claude Code wrote. The agent you choose for a task does the coding. If the agent changes part-way, the new one gets a handover note and the files as they are.

Accepted work is committed on its own `factory/…` branch. Merge it from the task page, open a pull request with the GitHub command `gh`, or merge it yourself. For a folder without git, the changes are written back to the folder.

## System map

Draw your services, databases, queues and outside services, and connect them. The map becomes a skill (`SKILL.md`) that says who calls whom, which contracts are shared, and in which order to change things.

- Every task in a linked repo gets the skill.
- **Install skill** also puts it in `.claude/skills` and `.agents/skills` in your home folder, for use outside the factory.
- Scan again at any time to see where the map and the code differ.

## Learning

The factory records what you tell it: corrections, answers, decisions, and edits you make by hand. After enough new feedback, the coach looks for a pattern and suggests a new wording for a role's instructions or a repo's notes.

- **Try on past tasks** repeats finished tasks with the old and the new wording and grades both.
- Nothing changes until you accept it, and you can go back to any earlier wording.
- This improves instructions, not the model itself.
- **Scorers** grade work after you accept it. They start turned off, because each score is an extra run.

## Automations

- **Schedules** add tasks at set times.
- **GitHub import** turns issues with a label you choose into tasks. It needs `gh`, signed in.

Both only work while the app is open.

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
