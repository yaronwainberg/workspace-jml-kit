/**
 * Workspace JML Kit — configuration.
 *
 * Everything company-specific lives here so the rest of the code stays generic.
 * Edit these values before the first run, then run "Dry run" from the JML menu
 * to see exactly what would happen without changing anything.
 */
const CONFIG = {
  // Your primary Google Workspace domain.
  DOMAIN: 'example.com',

  // When true, every action is logged but nothing is changed in Workspace.
  // Keep this on until the Audit Log shows exactly what you expect.
  DRY_RUN: true,

  // Sheet tab names.
  SHEETS: {
    JOINERS: 'Joiners',
    MOVERS: 'Movers',
    LEAVERS: 'Leavers',
    ROLES: 'Roles',
    AUDIT: 'Audit Log',
  },

  // Where offboarded accounts are parked (must already exist).
  LEAVERS_OU: '/Offboarded',

  // Who receives the summary email after every run.
  IT_NOTIFY_EMAIL: 'it@example.com',

  // Default license for new users. Find SKU IDs at:
  // https://developers.google.com/admin-sdk/licensing/v1/how-tos/products
  DEFAULT_LICENSE: {
    productId: 'Google-Apps',
    skuId: '1010020027', // Business Starter. Change to your SKU.
  },

  // Release the leaver's license after offboarding (frees the seat).
  RELEASE_LICENSE_ON_LEAVE: true,

  // Groups every employee belongs to, regardless of role.
  BASELINE_GROUPS: ['all@example.com'],

  // Send the new hire's temporary password to their manager.
  // If false, the password is only shown in the IT summary email.
  SEND_CREDENTIALS_TO_MANAGER: true,
};

/** Column headers expected in each sheet. Order does not matter. */
const COLUMNS = {
  JOINERS: ['Status', 'First Name', 'Last Name', 'Personal Email', 'Role',
            'Manager Email', 'Start Date', 'Primary Email', 'Processed At', 'Notes'],
  MOVERS: ['Status', 'Primary Email', 'New Role', 'New Manager Email',
           'Effective Date', 'Processed At', 'Notes'],
  LEAVERS: ['Status', 'Primary Email', 'Last Day', 'Transfer Data To',
            'Processed At', 'Notes'],
  ROLES: ['Role', 'OU Path', 'Groups', 'Job Title', 'Department'],
  AUDIT: ['Timestamp', 'Run ID', 'Flow', 'User', 'Action', 'Result', 'Details', 'Dry Run'],
};
