'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

// Whether this process has Full Disk Access, found by reading something only
// such a process may read. Opening it read-only raises no prompt and changes
// nothing. The answer reflects what macOS enforces now rather than what System
// Settings shows: a build that was allowed and then replaced by one with another
// signature is listed as allowed but no longer is.
//
// The privacy database is the usual probe; where it is absent, Safari's
// folder serves the same purpose. null means neither exists, so the answer is
// unknown rather than no.
const PROBES = [
  { path: '/Library/Application Support/com.apple.TCC/TCC.db', kind: 'file' },
  { path: path.join(os.homedir(), 'Library', 'Application Support', 'com.apple.TCC', 'TCC.db'), kind: 'file' },
  { path: path.join(os.homedir(), 'Library', 'Safari'), kind: 'dir' },
];

function hasFullDiskAccess(probes = PROBES) {
  for (const probe of probes) {
    try {
      if (probe.kind === 'dir') fs.readdirSync(probe.path);
      else fs.closeSync(fs.openSync(probe.path, 'r'));
      return true;
    } catch (err) {
      if (err.code === 'EPERM' || err.code === 'EACCES') return false;
    }
  }
  return null;
}

module.exports = { hasFullDiskAccess };
