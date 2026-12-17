// SPDX-License-Identifier: MIT
import {belowFloor, FLOOR, realNode} from './node-floor.mjs';

const found = realNode();
if (found && (typeof found.host.getBuiltinModule !== 'function' || belowFloor(found.node)))
  throw Object.assign(new Error(`Node ${found.node} is too old. ${FLOOR}`), {code: 'JXL_PLATFORM'});
