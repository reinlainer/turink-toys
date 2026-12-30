'use strict';

// Writes a property list: the Info.plist of a bundle, or the job definition
// launchd reads. Values are strings, whole numbers, booleans, lists and nested
// dictionaries, which is all either of them needs.

function escape(text) {
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function valueXml(value, indent) {
  const pad = '  '.repeat(indent);
  if (typeof value === 'boolean') return `${pad}<${value}/>`;
  if (Number.isInteger(value)) return `${pad}<integer>${value}</integer>`;
  if (typeof value === 'string') return `${pad}<string>${escape(value)}</string>`;
  if (Array.isArray(value)) {
    return `${pad}<array>\n${value.map((item) => valueXml(item, indent + 1)).join('\n')}\n${pad}</array>`;
  }
  if (value && typeof value === 'object') return `${pad}<dict>\n${entriesXml(value, indent + 1)}\n${pad}</dict>`;
  throw new TypeError(`A property list cannot hold ${value}.`);
}

function entriesXml(fields, indent) {
  const pad = '  '.repeat(indent);
  return Object.entries(fields)
    .map(([key, value]) => `${pad}<key>${escape(key)}</key>\n${valueXml(value, indent)}`)
    .join('\n');
}

function plist(fields) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
${entriesXml(fields, 1)}
</dict>
</plist>
`;
}

module.exports = { plist };
