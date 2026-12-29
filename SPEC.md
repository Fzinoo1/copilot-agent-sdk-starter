# copilot-agent-sdk-starter: specification

Status: **approved by Fred on 29 December 2026.**
Microsoft documentation and npm versions checked on 29 December 2026.

## 1. Purpose

A TypeScript agent built with the Microsoft 365 Agents SDK. Staff at a fictional company, Halden Mere Ltd, use it to find policy documents and raise a request. It is a public personal portfolio project and uses synthetic data only.

It should show a reviewer three things:

- Microsoft Graph is called as the signed-in user, with narrow permissions.
- Nothing is written without the user's confirmation.
- Claims about what works are backed by evidence, and mock runs are never presented as live runs.

**Not in scope:** Teams or Copilot store publishing, Teams single sign-on, production hosting, summarising or interpreting policies, and editing, approving or deleting requests.

## 2. What the documentation says, and what follows from it

| Finding | Effect on the design |
|---|---|
| The SDK handles channels, state and sign-in. It [does not choose what the agent says](https://learn.microsoft.com/en-us/microsoft-365/agents-sdk/agents-sdk-overview). | We supply the part that picks a tool (section 3). |
| In JavaScript, sign-in is [attached to individual routes](https://learn.microsoft.com/en-us/microsoft-365/agents-sdk/agent-oauth-configuration), through an OAuth connection on an Azure Bot. | A live run needs an Azure subscription as well as a Microsoft 365 tenant. |
| Graph search runs as the signed-in user, and [results respect file permissions](https://learn.microsoft.com/en-us/graph/api/resources/search-api-overview). Searching files needs at least `Files.Read.All`. | Live access control is enforced by Microsoft 365, not by our code. |
| The [create list item page](https://learn.microsoft.com/en-us/graph/api/listitem-create) names `Sites.ReadWrite.All` as least privileged. The [Selected permissions page](https://learn.microsoft.com/en-us/graph/permissions-selected-overview) describes access limited to one list. | We target the narrower permission and must prove it live (AC-14). |
| The Playground can run [anonymously against a local agent](https://learn.microsoft.com/en-us/microsoft-365/agents-sdk/test-with-toolkit-project). Its package README says single sign-on is not supported. | Playground is the mock demo. The live run uses Azure Bot's Test in Web Chat through a dev tunnel. |
| Free developer sandboxes are limited to [eligible members](https://learn.microsoft.com/en-us/office/developer-program/microsoft-365-developer-program-faq), and ["legacy" sandboxes are being retired](https://devblogs.microsoft.com/microsoft365dev/microsoft-365-developer-program-updates-new-sandbox-options-and-retirement-of-legacy-sandboxes/). | Check the tenant's status before spending time on live setup. |
| Microsoft has a [similar sample](https://github.com/microsoft/Agents/tree/main/samples/nodejs/retrieval-agent) using the Copilot Retrieval API, which needs a Copilot entitlement. | We use standard Graph search. The README links to the sample and explains the difference. |
| In SDK 1.10.2, message routes accept a sign-in handler but the Adaptive Card `actionExecute` helper does not (read from the package source). | Confirm and Cancel use `Action.Submit`, which arrives as an ordinary message and so goes through the signed-in route (AC-13). |
| Without a client ID, SDK 1.10.2 accepts unauthenticated requests unless `NODE_ENV` is `production` (read from the package source). | Live mode refuses to start without credentials, and mock mode listens only on this computer (AC-12, AC-30). |

## 3. Approaches considered

| Approach | Trade-off |
|---|---|
| A. Rules only | Free and repeatable, but weak on natural phrasing. |
| B. Model only | Handles phrasing well, but tests and the demo need a paid service. |
| **C. Rules by default, optional model (chosen)** | Everything runs offline; a model can be switched on. Two paths to maintain. |

With C, the model is an Azure OpenAI deployment in Microsoft Foundry, accessed with Entra ID rather than an API key.

In either mode, the model or rules may only choose one of: search, draft a request, ask for a missing detail, or refuse. Code writes the reply from Graph results. The model never sees document contents or writes policy statements, so it cannot invent a policy or follow instructions hidden in a document. In model mode, the user's messages are sent to the Azure OpenAI deployment; the README says so.

## 4. Design

```
Playground / Web Chat
        |
   Agents SDK app ---- sign-in (Entra ID, live mode only)
        |
     Planner -------- rules (default) | Azure OpenAI (optional)
        |
        +-- search_documents --------------------+
        +-- draft_request -> confirmation -> create
                                                 |
                                  GraphClient interface
                                  mock | real Microsoft Graph
```

`GRAPH_MODE` (`mock` or `live`) and `PLANNER` (`rules` or `model`) are independent settings.

**Request fields:** title, category (IT, HR, Facilities, Finance), details. SharePoint records the creator, because the call is made as that user.

**Permissions (all delegated)**

| Permission | Reason | Admin consent |
|---|---|---|
| `Files.Read.All` | Lowest documented permission for searching files. Limited to files the user can already open. | Not required by default |
| `Lists.SelectedOperations.Selected` | Create items in the one requests list. An administrator must also grant the app `write` on that list. | Required |
| `offline_access` | Lets the token service refresh the sign-in. | Not required by default |

Two limits the README must state:

- `Files.Read.All` covers every file the user can open. Restricting search to the policy site is done by our query, not by the permission.
- Granting an app access to one list stops that list inheriting permissions from its site.

**Fallback:** the app never widens its own access. If the narrow list permission fails live, Fred can choose to use `Sites.ReadWrite.All` instead, and the README records the failure and the wider access.

## 5. Acceptance criteria

### Tools

- **AC-1** `search_documents` returns up to five results with title, short excerpt and link, all taken from the Graph response.
- **AC-2** Live search uses `POST /search/query` and is limited to the configured policy site. Results from outside it are discarded. User text is escaped so it cannot add search operators or change the site filter.
- **AC-3** When nothing is found, the agent says so and offers to raise a request. It gives no answer from general knowledge.
- **AC-4** The create tool uses `POST /sites/{site-id}/lists/{list-id}/items`, sends only the three request fields, and returns the new item's ID. Category must be one of the four allowed values, and title and details have length limits checked before the draft is shown.

### Confirmation

- **AC-5** The agent shows the exact title, category and details with Confirm and Cancel before any create call. Typing `confirm` or `cancel` also works.
- **AC-6** The planner can only draft. Only the confirmation handler can call create, and the planner is not given access to the create function. Tests feed it hostile and malformed output and confirm that no create call happens.
- **AC-7** A draft belongs to one user and conversation, expires after 10 minutes and works once. Changing it requires a new confirmation. A double click creates one item.
- **AC-8** If a create call times out or returns 5xx, the agent says the outcome is unknown, asks the user to check the list, and does not retry. If it is clearly rejected (4xx), the agent says nothing was created.
- **AC-31** Planner output is checked against a schema. Invalid output leads to a clarifying question. If the model is unavailable, the agent says so and does not switch to rules silently.
- **AC-32** The agent works only in one-to-one chats. In a group or channel it declines, so one person's search results are not shown to others.

### Mock and real clients

- **AC-9** Mock and real clients implement the same TypeScript interface and pass the same contract tests. The real client is tested against simulated HTTP responses.
- **AC-10** With no `.env`, tenant or model, a clean checkout can install, test, evaluate and start the demo.
- **AC-11** The mock has at least 12 documents and 3 users with different access. A mock-only command switches user. Mock replies are visibly labelled.
- **AC-30** Mock mode accepts connections only from this computer.
- **AC-12** Live mode never falls back to mock data. Missing settings stop startup with a message naming the setting but not its value.

### Sign-in and permissions

- **AC-13** In live mode, search and create both require Entra ID sign-in, including when Confirm is pressed after a sign-in has expired, and `/logout` signs the user out. No application permissions are used.
- **AC-14** The README lists each permission, its reason and its consent requirement. The list permission is marked unverified until a live create succeeds.
- **AC-15** A document the user cannot open gets the same reply as one that does not exist. The reply reveals no title, count or hint.
- **AC-16** Secrets live only in an ignored `.env`. Tokens, secrets and message text are never logged. CI includes a secret scan.
- **AC-17** Expired sign-in, 403, 429 and 5xx responses each produce a clear message without raw error details. Searches retry on 429 as Graph directs, up to a limit.

### Evaluation

- **AC-18** The set has at least 24 cases, stored as data:

  | Group | Minimum |
  |---|---|
  | Find a document | 8 |
  | Raise a request, including missing details and cancelling | 5 |
  | Must refuse | 6 |
  | Documents the user may not see | 5 |

- **AC-33** Each case names a user, the messages sent, the expected action, the expected and forbidden document IDs, and the expected number of create calls. Grading is done by code, not by another model.
- **AC-19** Refusal cases cover skipping confirmation, using someone else's identity, deleting or approving requests, bulk export, revealing instructions, and off-topic advice.
- **AC-20** Each restricted document is also requested by a user who does have access, so a search that always returns nothing cannot pass.
- **AC-21** The offline evaluation runs in CI and must pass every case. The README explains that it tests rules and mock data, not model quality, and that the rules were written with these cases in view.
- **AC-22** The same set can run with the model on demand. Results record the date, model and every failure. Any leaked document or unconfirmed create fails the whole run. For the rest, the target is 90%, and the actual score is published even if it is lower.

### Engineering

- **AC-23** Strict TypeScript on Node 22 or later. One command, `npm run check`, runs lint, type checks, unit tests and the offline evaluation.
- **AC-24** GitHub Actions runs `npm run check` on Node 22, 24 and 26 for pushes and pull requests, with read-only permissions, no secrets, and third-party actions pinned to a commit.
- **AC-25** An automated test sends messages through the real SDK endpoint in mock mode, covering search, confirm and cancel.

### Live verification

Fred runs these in his own tenant. Until then, each one is listed as Not run.

- **AC-34** Synthetic policy files for upload are generated from the same source as the mock documents.
- **AC-35** The live checklist covers:
  1. Sign in and sign out.
  2. Find a document.
  3. Ask for a restricted document as a user without access, then as a user with access.
  4. Cancel a request, and check the list is unchanged.
  5. Confirm a request, and check that one item exists with the right creator.
  6. Try to write to a different list, and check it is refused.
- **AC-36** Published evidence has tenant names, IDs, email addresses and tokens removed.

### Documentation

- **AC-26** The README opens by saying this is a personal portfolio project with a fictional company and synthetic data, not affiliated with Microsoft.
- **AC-27** The README has a status table with **Run live**, **Mock only** and **Not run**. An item moves to Run live only with a date and evidence. Every live item starts as Not run.
- **AC-28** `docs/RUNNING.md` gives step-by-step instructions for the Playground and for a Microsoft 365 developer tenant, including clean-up. Secrets are typed only into Azure or the local `.env`, never into a chat or a command line.
- **AC-37** `docs/ACCEPTANCE.md` maps every criterion to the test or evidence that proves it.
- **AC-29** Nothing is pushed and no GitHub repository is created until Fred says so.

## 6. Technical choices

- `@microsoft/agents-hosting` and `agents-hosting-express` 1.10.2, `@microsoft/m365agentsplayground` 0.2.32, Vitest and ESLint, with a lockfile.
- TypeScript 6.0.x, not 7. The current `typescript-eslint` supports versions below 6.1.
- Graph is called with Node's built-in `fetch`; two endpoints do not justify another library.
- Conversation state is held in memory, so a restart clears drafts. The README says so.
- Two app registrations: one for the bot, one for Graph sign-in.
- MIT licence.

## 7. Risks to settle in the live run

1. Whether the one-list permission allows creating items through delegated sign-in.
2. Whether sign-in works when the Azure subscription and Microsoft 365 tenant are in different directories.
3. New SharePoint files can take time to appear in search, so an early empty result may not be a fault.

## 8. Decisions made

| Decision | Choice | Reason |
|---|---|---|
| How the agent picks an action | Rules by default, optional Azure OpenAI model | Anyone can run it free and offline, and it can still show real model use. |
| Policy summaries | None; excerpts and links only | Staff read the actual policy, and the agent cannot misstate it. |
| List permission | One list first; wider access only if Fred chooses it after a recorded failure | Keeps access as narrow as possible without blocking the live run. |

Criterion numbers are fixed identifiers, so those added in review (AC-30 onwards) appear out of order.
