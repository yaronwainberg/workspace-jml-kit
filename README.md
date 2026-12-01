# Workspace JML Kit

**Joiner-Mover-Leaver automation for Google Workspace, run from a Google Sheet.**

HR or IT adds a row and sets it to `Ready`. Every morning, the kit creates new accounts, moves people who change roles and closes access for people who leave. Each action is written to an audit log, and IT gets an email summary.

I built the first version of this process while running IT for a 100+ person company split between the US and Israel. Before it, onboarding and offboarding were a checklist done by hand. This is a cleaned-up, reusable version with no company data.

---

## Why it matters

| Manual process | With the kit |
|---|---|
| A new hire waits for IT to create their account, groups and license | The account is ready before day one, with role-based groups and OU |
| Someone changes roles and keeps access to their old team's groups | Old role groups are removed, new ones added, and manually granted access is flagged for review |
| A leaver's OAuth tokens and app passwords keep working after the password change | Tokens, app passwords and backup codes are revoked, and every session is signed out |
| Leaver files are stuck in a suspended account | Drive and Calendar are transferred to the manager automatically |
| "Who removed that access, and when?" | Every action has a timestamp and a run ID in the Audit Log |

## What each flow does

### Joiners
1. Generates `first.last@domain` and adds a number if the address is taken
2. Creates the user in the role's OU, with title, department and manager filled in
3. Sets a random 16-character temporary password and forces a change at first sign-in
4. Assigns the default license
5. Adds the user to baseline groups (e.g. `all@`) plus the role's groups
6. Emails the manager the credentials, to hand over in person on day one

### Movers
1. Moves the user to the new role's OU
2. Updates title, department and manager
3. Removes groups that belonged to the old role and adds the new role's groups
4. Leaves groups that aren't tied to any role (projects, committees) in place and **flags them for manual review**, so no access is silently removed

### Leavers
Steps run in the order that closes access fastest:
1. Reset the password to a random value and **sign out of all sessions**
2. **Revoke OAuth tokens** for third-party apps, delete app passwords and invalidate 2SV backup codes
3. Suspend the account and move it to `/Offboarded`
4. Log every group membership, then remove the user from all groups (the log makes rollback possible)
5. Transfer Drive and Calendar data to the manager or a named owner
6. Release the license

Accounts are **suspended, never deleted**. Deletion stays a deliberate, manual step after the retention period.

## Safety features

- **Dry run by default.** Every action is logged as `SKIPPED (dry run)` and nothing changes until you turn `DRY_RUN` off.
- **Only processes rows marked `Ready`**, and only on or after the start date, effective date or last day.
- **Confirmation prompt** before any live run started from the menu.
- **Idempotent group handling.** Running the same row twice doesn't fail on "already a member".
- **Errors stay on their row.** A bad row gets `Status = Error` with the reason in `Notes`, and the other rows keep processing.
- **Audit Log tab** shows a warning before anyone edits it, and every run emails IT a summary.

## Architecture

```
Google Sheet (Joiners / Movers / Leavers / Roles)
        │
        ▼
Apps Script ── daily trigger 07:00 ── runAll(): Leavers → Movers → Joiners
        │
        ├── Admin SDK Directory API   users, groups, tokens, ASPs, sign-out
        ├── Enterprise License Manager  assign / release seats
        ├── Data Transfer API         Drive + Calendar ownership
        └── MailApp                   manager welcome pack, IT run summary
        │
        ▼
Audit Log tab  +  summary email to IT
```

| File | Purpose |
|---|---|
| `src/Config.gs` | Domain, OUs, license SKU, baseline groups, dry-run switch |
| `src/Joiners.gs` | Onboarding flow |
| `src/Movers.gs` | Role-change flow |
| `src/Leavers.gs` | Offboarding flow, data transfer, license release |
| `src/Utils.gs` | Sheet I/O, audit logging, role lookup, password generation |
| `src/Menu.gs` | Sheet menu, setup, daily trigger |
| `src/appsscript.json` | Manifest: advanced services and OAuth scopes |
| `templates/*.csv` | Sample rows for each tab |

## Setup (about 15 minutes)

1. **Create a Google Sheet** and open *Extensions → Apps Script*.
2. **Copy each file** from `src/` into the editor. To see `appsscript.json`, turn on *Project Settings → Show "appsscript.json" manifest file in editor*.
3. **Edit `Config.gs`**: set `DOMAIN`, `IT_NOTIFY_EMAIL`, `LEAVERS_OU`, `DEFAULT_LICENSE.skuId` and `BASELINE_GROUPS`. Leave `DRY_RUN: true`.
4. **Create the `/Offboarded` OU** in the Admin console. Apply a policy to it that blocks sign-in, mail forwarding and external sharing.
5. **Reload the Sheet**, then click *JML → Set up sheets*. When prompted, authorize with a **super admin** account (or a delegated admin with user, group and license rights).
6. **Fill the Roles tab**: one row per role, with its OU and a comma-separated list of groups. You can import `templates/Roles.csv` as a starting point.
7. **Test**: add a row with `Status = Ready` and run *JML → Process joiners*. Check the Audit Log.
8. **Go live**: set `DRY_RUN: false`, run once by hand, then click *JML → Install daily 07:00 run*.

## Possible next steps

- Pull new hires automatically from the HRIS (BambooHR, HiBob) instead of the sheet
- Set an out-of-office reply and mail delegation for leavers, using a service account with domain-wide delegation
- Post run summaries to a Slack channel
- Create a hardware or MDM ticket in the RMM (e.g. Atera) for each joiner and leaver
- Offboard SaaS apps that aren't behind SSO, through their own APIs

---

Built by **Yaron Wainberg**, IT Manager · [LinkedIn](https://www.linkedin.com/in/yaron-wainberg-b18b4115)

MIT License
