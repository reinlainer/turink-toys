'use strict';

// Checks on values a person types, shared by the tasks that take them.

function isPort(value) {
  return /^\d+$/.test(String(value)) && Number(value) >= 1 && Number(value) <= 65535;
}

module.exports = { isPort };
