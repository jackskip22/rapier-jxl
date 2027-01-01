;; SPDX-License-Identifier: MIT
(module (func $probe (export "probe") (result i32) (i32x4.extract_lane 0 (i32x4.splat (i32.const 0)))))
