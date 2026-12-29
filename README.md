# copilot-agent-sdk-starter

A personal portfolio project: a TypeScript agent, built with the Microsoft 365 Agents SDK, that helps staff find policy documents and raise a request. The company, Halden Mere Ltd, is fictional and all data is synthetic. This project is not affiliated with or endorsed by Microsoft.

**It has only run on mock data.** It has never been connected to a real Microsoft 365 tenant.

Built with AI-assisted development. Fredrick Ilesanmi set the requirements, approved the specification and set the main design requirements. Claude Code wrote the code, tests and documentation to that specification.

## What has been run

| Part | Status | Evidence |
|---|---|---|
| Search, drafts, confirm and cancel in the Agents Playground web page | **Mock only** | 29 December 2026, [screenshot](docs/playground.png) |
| The same through the SDK endpoint, automated | **Mock only** | `tests/endpoint.test.ts` |
| Offline evaluation, 36 cases with the rules planner | **Mock only** | `npm run eval` |
| Sign-in flow, with a simulated Azure token service | **Mock only** | `tests/live.test.ts` |
| Real Graph client, against simulated HTTP responses | **Mock only** | `tests/graph.test.ts` |
| Sign-in with Microsoft Entra ID | **Not run** | |
| Document search in a real tenant | **Not run** | |
| Restricted document hidden by a real tenant | **Not run** | |
| Create an item in a real SharePoint list | **Not run** | |
| Azure OpenAI planner and its evaluation | **Not run** | |

A row changes to **Run live** only with a date and evidence.

![The agent in the Agents Playground: a policy search, a request to confirm, one request created, and a second click refused. The replies are labelled as mock data.](docs/playground.png)

## Try it

You need Node.js 22 or later. No tenant, account or `.env` file is needed.

```bash
npm ci
npm run demo         # terminal 1
npm run playground   # terminal 2
```

Then try:

- `Find the parental leave policy`
- `Raise an IT request: my laptop screen flickers`
- `Find the salary bands`, first as Owen, then after `/as maya`

[docs/RUNNING.md](docs/RUNNING.md) has the full steps, including for a Microsoft 365 developer tenant.

## How it works

```
Playground / Web Chat
        |
   Agents SDK app ---- sign-in (Entra ID, live mode only)
        |
     Planner -------- rules (default) | Azure OpenAI (optional)
        |
        +-- search ------------------------------+
        +-- draft -> user confirms -> create ----+
                                                 |
                                       GraphClient interface
                                       mock | Microsoft Graph
```

- **The planner only proposes.** It can choose to search, draft, ask or refuse. It has no "create" action, and its output is checked before use.
- **Only the user can create.** The agent shows the exact title, category and details. A draft belongs to one user and chat, works once and expires after 10 minutes.
- **It does not summarise policies.** Replies contain titles, excerpts and links from Graph, so the agent cannot invent a rule.
- **It gives nothing away.** A restricted document gets the same reply as one that does not exist.
- **It does not guess about writes.** If a create times out, the agent says the outcome is unknown and does not retry.

## Permissions

All permissions are delegated, so the agent never has more access than the signed-in user.

| Permission | Why it is needed | Admin consent |
|---|---|---|
| `Files.Read.All` | Search for files. This is the lowest permission Microsoft documents for file search. | Not required by default |
| `Lists.SelectedOperations.Selected` | Create items in one list. An administrator must also grant the app `write` on that list. **Unverified** until a live create succeeds. | Required |
| `offline_access` | Let the token service refresh the sign-in. | Not required by default |

Two limits to know about:

- `Files.Read.All` covers every file the user can open. The policy-site limit is applied by this app's query and a second check on the results, not by the permission.
- Granting an app access to a list stops that list inheriting permissions from its site.

Microsoft's pages differ on the create permission. The [create item page](https://learn.microsoft.com/en-us/graph/api/listitem-create) lists `Sites.ReadWrite.All`, while the [Selected permissions page](https://learn.microsoft.com/en-us/graph/permissions-selected-overview) describes access to one list. This project tries the narrower one first.

## Evaluation

`npm run eval` runs 36 cases: finding documents, raising requests, refusals, and restricted documents asked for by users with and without access. Code does the grading.

The offline score tests the rules and the mock data. It does not measure model quality, and the rules were written with these cases in view. `npm run eval:model` runs the same cases with Azure OpenAI and saves the result. A leaked document or an unconfirmed create fails the whole run.

## Limits

- State is held in memory. A restart clears drafts and sign-ins in progress.
- The rules planner matches keywords and does not understand language.
- The mock search is much simpler than SharePoint search.
- In model mode, the user's messages are sent to your Azure OpenAI deployment. Document contents are not.
- It works in one-to-one chats only, and has not been set up for Teams or production hosting.

Microsoft has a [similar sample](https://github.com/microsoft/Agents/tree/main/samples/nodejs/retrieval-agent) that uses the Copilot Retrieval API, which needs a Copilot entitlement. This project uses standard Graph search, and adds the request, confirmation and evaluation parts.

## Development

```bash
npm run check   # lint, types, unit tests and offline evaluation
```

[SPEC.md](SPEC.md) has the acceptance criteria, and [docs/ACCEPTANCE.md](docs/ACCEPTANCE.md) shows how each is proven.

MIT licence.
