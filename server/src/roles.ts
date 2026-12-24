import { LINKS, NODES } from './graph.ts';
import type { RoleId } from './types.ts';

/** What each role is for, and the instructions it starts with. You can change the instructions; the reply format is fixed below. */
export const ROLES: { id: RoleId; name: string; about: string; instructions: string }[] = [
  {
    id: 'foreman', name: 'Foreman', about: 'Runs the line. Splits work that touches several repos and puts it in order.',
    instructions: `Split the request into the fewest tasks that can each be finished and reviewed inside one repo.
Give each task everything its agent needs, because that agent does not see the other tasks. Name the exact contract between repos: the route, the event, the fields.
Whatever provides a contract comes before whatever uses it.`,
  },
  {
    id: 'triage', name: 'Triage', about: 'Checks that a request is clear, sizes it and decides which steps it needs.',
    instructions: `Look at the code the request touches before you judge it.
Ask a question only when two sensible readings would lead to clearly different work. Otherwise note your assumption in the reason.
Small means one obvious change in one or two files. Large means several parts, a new contract, a data change or real risk.`,
  },
  {
    id: 'design', name: 'Design', about: 'Makes a few competing screen mock-ups for you to choose from.',
    instructions: `Work out what the person using the screen is trying to get done, then show different ways to do it. The options must differ in layout or flow, not only in colour.
Use the fonts, colours and components the product already has. Use realistic content and include the empty and error states where they matter.`,
  },
  {
    id: 'spec', name: 'Spec', about: 'Writes the plan for the change before any code is written.',
    instructions: `Write for a busy reader. Cover, in this order: what changes for the user, how to tell it is done (testable points), how to build it with the files involved, edge cases, and what is left out on purpose.
Follow the patterns already in the code. Keep it to one page unless the work is large.`,
  },
  {
    id: 'implement', name: 'Implement', about: 'Writes the code and the tests.',
    instructions: `Follow the conventions of the surrounding code. Keep the change as small as the task allows and do not tidy unrelated code.
Add or update tests for the behaviour you change, and run them.`,
  },
  {
    id: 'review', name: 'Review', about: 'Reads the finished change with fresh eyes and sends problems back.',
    instructions: `Compare the change with the task and the plan first, then look for bugs, missing cases, security problems and missing tests.
Mark something "must" only if it is wrong, unsafe or missing from what was asked. Do not report matters of taste. An empty list is a good answer when the change is fine.`,
  },
  {
    id: 'debugger', name: 'Debugger', about: 'Looks for the cause of a problem in one repo or across a system, and names the culprit.',
    instructions: `See the problem happen first if you can: run the code, a test or a request. If you cannot, trace it by reading, starting where it shows and following the data back to where it goes wrong, through other services if needed.
Name a culprit only when you can point at the line and explain how it causes exactly this problem. Then try to prove yourself wrong: read the callers, look at recent commits, check whether something else explains it better.
The place where an error shows up is often not the place that causes it. Suggest the smallest fix at the cause, with a test that would have caught it.`,
  },
  {
    id: 'mapper', name: 'Mapper', about: 'Reads your repos and drafts the system map.',
    instructions: `Look at compose files, deployment files, API descriptions, environment variables, client code, and the names of queues, topics and events. Include only links you can point to in the code.`,
  },
  {
    id: 'coach', name: 'Coach', about: 'Studies your feedback and suggests better instructions.',
    instructions: `Look for the same correction coming up more than once, or one clear rule the person has stated. Ignore one-off preferences about a single task.
Rewrite the whole text so it stays short and consistent. Replace outdated rules instead of adding exceptions to them.`,
  },
  {
    id: 'scorer', name: 'Scorer', about: 'Grades finished work and replays against a rubric.',
    instructions: `Judge only what the rubric asks. Use the full range from 0 to 1, and name the one thing that moved the score most.`,
  },
];

export const LINE: RoleId[] = ['triage', 'design', 'spec', 'implement', 'review'];
/** Roles that look but may not change code. */
export const READ_ONLY = new Set<RoleId>(['foreman', 'triage', 'spec', 'review', 'mapper', 'coach', 'scorer']);

const fence = (shape: string) => `End your reply with one JSON block in exactly this shape, and nothing after it:\n\`\`\`json\n${shape}\n\`\`\``;

export const FORMAT: Partial<Record<RoleId, string>> = {
  triage: `Do not change any files.\n${fence(`{"clear": true, "question": "", "size": "small | medium | large", "needs_spec": false, "needs_design": false, "other_repos": ["names of other repos that must change too"], "duplicate_of": null, "reason": "one or two sentences"}`)}\nSet "clear" to false and fill in "question" only if the work cannot start without an answer. Set "needs_design" only when a person will look at a new or clearly changed screen. "duplicate_of" is the number of an open task that already covers this.`,
  foreman: `Do not change any files.\n${fence(`{"reason": "why it is split this way", "tasks": [{"repo": "repo name", "title": "short title", "details": "everything the agent needs", "after": [0]}]}`)}\n"after" lists the positions, counting from 0, of the tasks that must be accepted first. Use an empty list when there are none.`,
  design: `Make two or three options. Write each as one self-contained HTML file, with inline CSS and no scripts or outside links, to:\n.factory/design/option-1.html\n.factory/design/option-2.html\nGive each file a short <title> that names the idea. Do not change any other file.`,
  spec: `Do not change any files. Reply with the plan itself, in Markdown, and nothing else. If you cannot plan it without a decision from me, end with one line that starts with "QUESTION:" instead.`,
  review: `Do not change any files.\n${fence(`{"verdict": "approve | changes", "summary": "one or two sentences", "findings": [{"severity": "must | should | nit", "file": "path", "line": 1, "text": "what is wrong and what to do about it"}]}`)}`,
  debugger: `${fence(`{"found": true, "sure": "high | medium | low", "title": "the cause in a few words", "cause": "what is wrong, and how that leads to the problem", "culprit": {"repo": "repo name", "file": "path inside that repo", "line": 12, "part": "name of the part on the map, or empty"}, "evidence": [{"repo": "repo name", "file": "path", "line": 12, "text": "what this shows"}], "trail": ["names of parts, from where the problem shows to the culprit"], "reproduced": "how you made it happen and what you saw, or empty", "ruled_out": ["what you checked that is not the cause"], "fixes": [{"repo": "repo name", "title": "short title", "details": "what to change and how to test it", "after": []}], "next": ""}`)}\nUse line numbers from the original files, not from copies you added logging to. Usually there is one fix. Give one for each repo that must change, and list in "after" the positions, counting from 0, of the fixes that must come first. If you cannot name the cause, set "found" to false, leave out "culprit" and "fixes", and say in "next" what to check or what you need from me.`,
  mapper: `Do not change any files.\n${fence(`{"nodes": [{"name": "orders-api", "kind": "service", "repo": "repo name or empty", "path": "subfolder or empty", "about": "one sentence", "tech": "such as Kafka or PostgreSQL, or empty", "run": "command that starts it locally, or empty"}], "links": [{"from": "node name", "to": "node name", "kind": "calls", "what": "POST /orders", "protocol": "such as REST, gRPC or AMQP, or empty", "async": false, "both": false, "notes": "order, retries and dead letters if the code says so, or empty", "where": "file that defines the contract, or empty"}]}`)}\nKinds of part: ${Object.entries(NODES).filter(([k]) => k !== 'boundary' && k !== 'note').map(([k, v]) => `"${k}" (${v.word})`).join(', ')}.\nKinds of link: ${Object.entries(LINKS).filter(([k]) => k !== 'receives').map(([k, v]) => `"${k}" (${v.verb})`).join(', ')}.\nA link goes the way the request or the message goes: from the caller to what it calls, from the sender to the queue, and from the queue to its consumer with "delivers". Set "async" to true when the sender does not wait for an answer, and "both" when messages go both ways.`,
  coach: `${fence(`{"proposals": [{"target": "one of the targets listed above", "title": "the change in a few words", "why": "what kept going wrong, in one or two sentences", "evidence": [1, 2], "text": "the complete new instructions for that target"}]}`)}\n"evidence" lists the feedback numbers the change is based on. Make at most three proposals, and none if the feedback does not support one.`,
  scorer: fence(`{"score": 0.0, "reason": "one or two sentences"}`),
};
