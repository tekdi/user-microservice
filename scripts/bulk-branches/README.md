# Bulk branch creation

Creates Swadhaar branches from a CSV, through the same API as **Add Branch** in the admin portal.

## 1. Fill the CSV

Copy `branches-template.csv` and replace the sample rows with your own. Keep the header row.

| Column | What to enter |
|---|---|
| `state` | State name as it appears in Branch Management, e.g. `Bihar` |
| `district` | District name in that state, e.g. `Araria` |
| `branch_code` | 1–20 letters, digits, hyphens or underscores, unique for Swadhaar, e.g. `BR-ARA01`. Saved in capitals. It can't be changed later. |
| `branch_name` | Letters, digits, spaces and `. ' ( ) -`, up to 100 characters. It must be unique within its district. |

Spelling of state and district must match the master list; case and extra spaces don't matter.

## 2. Check the file (creates nothing)

```bash
cd scripts/bulk-branches
export API_BASE=https://swadhaar-middleware-qa.tekdinext.com
export TENANT_ID=35529b5d-526f-4da5-bc6e-64f740023d26
export ADMIN_USERNAME=<swadhaar admin username>
read -s -p "Admin password: " ADMIN_PASSWORD && export ADMIN_PASSWORD && echo

node bulk-create-branches.js my-branches.csv
```

The check reports every problem with its line number: an unknown state or district (with close matches), a bad code or name, or a code or name repeated in the file. Fix the CSV and run the check again until every row is `ok`.

## 3. Create the branches

```bash
node bulk-create-branches.js my-branches.csv --apply
```

- `my-branches.result.csv` is written next to your file, with each row's status and its new branch id.
- **created**: the branch was added.
- **exists**: skipped, because the code is already used or the district already has a branch with that name.
- **error**: not created; the reason is in the `message` column.

It is safe to run the same file again: rows that were already created come back as `exists`.

For production, use the production middleware URL and tenant id, and a production admin login.

**Note:** an existing branch (for example the imported ones without a code) can't be given a code this way. Its name already exists in the district, so it comes back as `exists`.
