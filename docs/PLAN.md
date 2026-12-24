# Plan

The app is general: no agent, language, repo or operating system is built in. Agents are settings, repos are registered by hand, and every task moves along the same line whichever agent does the work.

## Built

- **Phase 0, the CLIs:** start, stream, continue, ask permission and stop, tested for each agent
- **Phase 1, the base:** task lists, queue, repos and folders, live activity, checks, Inbox, recovery
- **Phase 2, the line:** foreman, triage, design, spec, implement and review, each with its own agent; automatic fixes with a limit; daily limits
- **Phase 3, the system map:** canvas, scan, differences from the code, skill, tasks across repos with the provider first
- **Phase 4, learning:** suggestions with evidence, replay of past tasks, scorers, versions and going back
- **Phase 5, automation:** schedules, GitHub issues, pull requests, container runs
- **Phase 6, debugging:** investigations in one repo or across a map, by one or several agents, with a fix task once the culprit is approved
- **Phase 7, drawing:** parts for asynchronous systems, direction, timing and protocol of each link, boundaries, notes, flows, examples, export
- **Also:** plan approval before any code, run commands, a Markdown editor with attachments, encrypted secrets, backup and restore, history, notifications

## Not built, on purpose

- User accounts, because this is for one person on one computer
- Merging without you

## Ideas for later

- Start tasks from Slack, Teams, Linear or Jira
- Watch a deployed service and turn errors into tasks
- Try two agents on the same task and keep the better result
