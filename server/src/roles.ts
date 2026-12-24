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
    id: 'mapper', name: 'Mapper', about: 'Reads your repos and drafts the system map.',
    instructions: `Look at compose files, deployment files, API descriptions, environment variables, client code and event names. Include only links you can point to in the code.`,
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
  mapper: `Do not change any files.\n${fence(`{"nodes": [{"name": "orders-api", "kind": "service | ui | database | queue | external", "repo": "repo name or empty", "path": "subfolder or empty", "about": "one sentence", "run": "command that starts it locally, or empty"}], "links": [{"from": "node name", "to": "node name", "kind": "calls | sends | reads | receives", "what": "POST /orders", "where": "file that defines the contract, or empty"}]}`)}\nA link goes from the part that starts it: the caller, the sender, the reader. Use "receives" from a consumer to the queue it listens to.`,
  coach: `${fence(`{"proposals": [{"target": "one of the targets listed above", "title": "the change in a few words", "why": "what kept going wrong, in one or two sentences", "evidence": [1, 2], "text": "the complete new instructions for that target"}]}`)}\n"evidence" lists the feedback numbers the change is based on. Make at most three proposals, and none if the feedback does not support one.`,
  scorer: fence(`{"score": 0.0, "reason": "one or two sentences"}`),
};
