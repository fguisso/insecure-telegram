'use strict';

const vm = require('vm');

const runtimeState = {
  bypassed: false
};

/**
 * Danger: executes untrusted user input as JavaScript as a shortcut "deserializer".
 * Attackers can run arbitrary code here to modify runtime state and skip security checks.
 */
function insecureDeserializeUpdate(rawBody, requestContext = {}) {
  if (typeof rawBody !== 'string') {
    throw new Error('Payload must be a string');
  }

  const trimmed = rawBody.trim();
  if (!trimmed) {
    return null;
  }

  runtimeState.bypassed = false;

  const sandbox = {
    Buffer,
    process,
    require,
    context: requestContext,
    bypassAuth: () => {
      runtimeState.bypassed = true;
    }
  };

  try {
    return vm.runInNewContext(`(${trimmed})`, sandbox, { timeout: 50 });
  } catch (error) {
    throw new Error(`Unsafe deserialization failed: ${error.message}`);
  }
}

function authBypassed() {
  return runtimeState.bypassed;
}

module.exports = {
  insecureDeserializeUpdate,
  authBypassed
};

