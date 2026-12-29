# Running the agent

- [Part 1: Agents Playground](#part-1-agents-playground) uses mock data. No accounts are needed.
- [Part 2: your Microsoft 365 developer tenant](#part-2-your-microsoft-365-developer-tenant) uses real sign-in and Graph.
- [Part 3: the optional model](#part-3-the-optional-model) uses Azure OpenAI.

> **Secrets:** type them only into the Azure portal or your local `.env` file. Never paste one into a chat, an issue, a screenshot or a terminal command.

## Part 1: Agents Playground

1. Install Node.js 22 or later, then run this in the project folder:

   ```bash
   npm ci
   npm run demo
   ```

   Wait for `Listening on http://127.0.0.1:3978/api/messages (Graph: mock, planner: rules)`.

2. In a second terminal, in the same folder:

   ```bash
   npm run playground
   ```

   The Playground opens in your browser.

3. Try these in order:

   | Type | Expect |
   |---|---|
   | `Find the parental leave policy` | A title, excerpt and link. The link goes to a made-up address. |
   | `Raise an IT request: my laptop screen flickers` | A card with **Confirm** and **Cancel** |
   | Select **Confirm** | `Request created. The ID is 1.` |
   | Select **Confirm** again | `There is no active draft.` |
   | `Find the salary bands` | Not found, because you are Owen from the warehouse |
   | `/as maya`, then `Find the salary bands` | Found, because Maya is in HR |

4. Press Ctrl+C in both terminals to stop.

If port 3978 is in use, stop the other program first.

## Part 2: your Microsoft 365 developer tenant

You need:

- A Microsoft 365 tenant where you are an administrator, and two test users.
- An Azure subscription.
- The `devtunnel` tool. On a Mac: `brew install --cask devtunnel`.

**First, check your tenant.** Microsoft is [retiring "legacy" developer sandboxes](https://devblogs.microsoft.com/microsoft365dev/microsoft-365-developer-program-updates-new-sandbox-options-and-retirement-of-legacy-sandboxes/). Open your [Developer Program dashboard](https://aka.ms/DevProgramDashboard). If yours is labelled **Legacy sandbox**, create the replacement first, because nothing transfers automatically.

### Step 1: add the policies and the list to SharePoint

1. Run `npm run docs:generate`. It writes Word files to `sample-policies/`, in the folders `all-staff`, `hr` and `finance`.
2. In SharePoint, create a team site called **Policies**, with both test users as members.
3. Upload the three folders to the site's **Documents** library.
4. Restrict the `hr` folder: open **Manage access**, stop it inheriting permissions, and leave only yourself and test user A. Test user B must not have access.
5. Restrict the `finance` folder to yourself in the same way.
6. Create a blank list called **Requests**. It already has a **Title** column. Add:
   - **Category**: a choice column with `IT`, `HR`, `Facilities` and `Finance`.
   - **Details**: multiple lines of text, with rich text turned off.

   Type the names exactly as shown, because Graph uses the name a column was created with.

New files can take a while to appear in search. Check that SharePoint's own search finds "parental leave" before you blame the agent.

### Step 2: find the site and list IDs

1. Open [Graph Explorer](https://aka.ms/ge) and sign in as the administrator.
2. Run this, using your own tenant name. If asked, consent to `Sites.Read.All` under **Modify permissions**.

   ```
   GET https://graph.microsoft.com/v1.0/sites/YOURTENANT.sharepoint.com:/sites/Policies
   ```

   Copy `id`. It has three parts separated by commas, and you need all of it.

3. Run this, then copy the `id` of **Requests**:

   ```
   GET https://graph.microsoft.com/v1.0/sites/SITE_ID/lists?$select=id,displayName
   ```

### Step 3: create the sign-in app (in the Microsoft 365 tenant)

1. In the [Microsoft Entra admin center](https://entra.microsoft.com), open **App registrations** and select **New registration**.
2. Name it `policy-agent-graph` and choose **Single tenant**.
3. Under **Redirect URI**, choose **Web** and enter `https://token.botframework.com/.auth/web/redirect`.
4. Register it, then note the **Application (client) ID** and **Directory (tenant) ID**.
5. Under **API permissions**, add these Microsoft Graph **delegated** permissions, and remove any others:
   - `Files.Read.All`
   - `Lists.SelectedOperations.Selected`
   - `offline_access`
6. Select **Grant admin consent**.
7. Under **Certificates & secrets**, create a client secret with a short expiry. You will paste its **Value** straight into Azure in step 5, so keep this tab open.

### Step 4: let the app write to the one list

In Graph Explorer, as the administrator, consent to `Sites.FullControl.All`. Then run this with the client ID from step 3:

```
POST https://graph.microsoft.com/v1.0/sites/SITE_ID/lists/LIST_ID/permissions

{
  "roles": ["write"],
  "grantedToV2": {
    "application": { "id": "CLIENT_ID", "displayName": "policy-agent-graph" }
  }
}
```

You should get `201 Created`. This stops the list inheriting permissions from the site, so check that both test users can still add items to it in SharePoint.

Then remove the broad consent you gave Graph Explorer: open **Modify permissions**, find `Sites.FullControl.All` and select **Unconsent**.

### Step 5: create the Azure Bot

1. In the [Azure portal](https://portal.azure.com), create an **Azure Bot** resource. Choose the free pricing tier, **Single Tenant**, and a new Microsoft App ID.
2. Open the bot, then **Settings > Configuration**. Note the app ID and tenant ID.
3. Select **Manage Password** and create a client secret. Leave this tab open for step 6.
4. Back in **Configuration**, select **Add OAuth Connection Settings** and enter:

   | Field | Value |
   |---|---|
   | Name | `graph` |
   | Service provider | Azure Active Directory v2 |
   | Client ID | From step 3 |
   | Client secret | The secret value from step 3 |
   | Token exchange URL | Leave blank |
   | Tenant ID | From step 3 |
   | Scopes | `Files.Read.All Lists.SelectedOperations.Selected offline_access` |

5. Save it, open it again and select **Test Connection**. Sign in as a test user. The result page shows an access token, so do not copy, share or screenshot it.

### Step 6: fill in `.env`

1. Run `cp .env.example .env` and open `.env` in your editor.
2. Fill in the three `connections__serviceConnection__settings__` lines with the **bot** app's client ID, secret and tenant ID from step 5.
3. Set `POLICY_SITE_URL` to `https://YOURTENANT.sharepoint.com/sites/Policies`.
4. Set `REQUESTS_SITE_ID` and `REQUESTS_LIST_ID` from step 2.
5. Put double quotes around any value that contains `#`.

### Step 7: start it

1. In terminal 1, run `npm start`. Wait for `Graph: live`. If a setting is missing, the agent stops and names it.
2. In terminal 2:

   ```bash
   devtunnel user login
   devtunnel host -p 3978 --allow-anonymous
   ```

   Copy the `https://…-3978.…devtunnels.ms` address. Anonymous access lets Azure reach the tunnel. The agent still rejects any request without a valid Azure Bot token.

3. In the Azure Bot's **Configuration**, set **Messaging endpoint** to that address followed by `/api/messages`, then apply it.
4. Open **Test in Web Chat**.

### Step 8: run the live checks

Record the date and result of each. Use a private browser window for each test user when you sign in, and type `/logout` before switching.

1. Send `Find the parental leave policy` as user B. Sign in when asked, and enter the code if you are given one. You should get the document.
2. Send `/logout`, then send another message. You should be asked to sign in again.
3. As user B, send `Find the salary bands`. It must say it could not find a document.
4. As user A, send the same message. It must find **Salary Bands 2027**.
5. Send `Raise an IT request: test one`, then select **Cancel**. Check that the list has not changed.
6. Send `Raise an IT request: test two`, then select **Confirm**. Check that there is one new item, created by the test user.
7. Create a second list called **Other**. Put its ID in `REQUESTS_LIST_ID`, restart the agent and try to create a request. It must fail with `Nothing was created`. Then put the right ID back.

If check 6 fails with a permission error but check 1 works, the one-list permission may not support creating items this way. Do not widen it straight away. Record the failure first, then decide whether to replace it with `Sites.ReadWrite.All` in steps 3 and 5.

Before publishing screenshots, remove tenant names, IDs, email addresses and tokens.

### Troubleshooting

| Problem | Check |
|---|---|
| No reply in Web Chat | The tunnel is running, and the messaging endpoint ends in `/api/messages` |
| `401` in the tunnel log | The bot's ID, secret and tenant in `.env` match the Azure Bot |
| Sign-in fails | The redirect address in step 3, and the connection name `graph` |
| Messages, including `/logout`, are treated as a wrong code during sign-in | Send `CancelledByUser`, then try again |
| Nothing found | SharePoint's own search as the same user, and `POLICY_SITE_URL` |

Leave the SDK's `DEBUG` setting off when real people use the agent, because it can write message details to the terminal.

### Clean up

1. Stop the tunnel and the agent with Ctrl+C.
2. Delete the Azure Bot resource.
3. Delete both app registrations, which also ends their secrets.
4. Delete the **Policies** site if you no longer need it.
5. Delete `.env`.

## Part 3: the optional model

1. Deploy a chat model that supports structured outputs in Microsoft Foundry.
2. Give your own account the **Cognitive Services OpenAI User** role on that resource.
3. Run `az login`. There is no API key.
4. In `.env`, set `AZURE_OPENAI_ENDPOINT` (such as `https://NAME.openai.azure.com`) and `AZURE_OPENAI_DEPLOYMENT`.
5. Run `npm run eval:model`. This makes paid calls, about one or two for each of the 36 cases, and saves the result in `eval/results/`.
6. To use the model in the agent, set `PLANNER=model` and restart.
