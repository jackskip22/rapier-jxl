;; SPDX-License-Identifier: MIT
(func $lightAt (param $at i32) (result i32)
  (i32.shr_u (i32.add (i32.add (i32.mul (i32.load8_u (local.get $at)) (i32.const 54)) (i32.mul (i32.load8_u offset=1 (local.get $at)) (i32.const 183))) (i32.mul (i32.load8_u offset=2 (local.get $at)) (i32.const 19))) (i32.const 8)))
(func $colorAt (param $at i32) (result i32)
  (i32.or (i32.or (i32.shl (i32.load8_u (local.get $at)) (i32.const 16)) (i32.shl (i32.load8_u offset=1 (local.get $at)) (i32.const 8))) (i32.load8_u offset=2 (local.get $at))))
(func $absDiff (param $a i32) (param $b i32) (result i32)
  (select (i32.sub (local.get $a) (local.get $b)) (i32.sub (local.get $b) (local.get $a)) (i32.gt_s (local.get $a) (local.get $b))))
(func $colorsApart (param $a i32) (param $b i32) (result i32)
  (i32.add (i32.add (call $absDiff (i32.shr_u (local.get $a) (i32.const 16)) (i32.shr_u (local.get $b) (i32.const 16)))
    (call $absDiff (i32.and (i32.shr_u (local.get $a) (i32.const 8)) (i32.const 255)) (i32.and (i32.shr_u (local.get $b) (i32.const 8)) (i32.const 255))))
    (call $absDiff (i32.and (local.get $a) (i32.const 255)) (i32.and (local.get $b) (i32.const 255)))))
(func $colorsLike (param $a i32) (param $b i32) (result i32)
  (i32.and (i32.and (i32.le_u (call $absDiff (i32.shr_u (local.get $a) (i32.const 16)) (i32.shr_u (local.get $b) (i32.const 16))) (i32.const 3))
    (i32.le_u (call $absDiff (i32.and (i32.shr_u (local.get $a) (i32.const 8)) (i32.const 255)) (i32.and (i32.shr_u (local.get $b) (i32.const 8)) (i32.const 255))) (i32.const 3)))
    (i32.le_u (call $absDiff (i32.and (local.get $a) (i32.const 255)) (i32.and (local.get $b) (i32.const 255))) (i32.const 3))))
(func $boxOff (param $data i32) (param $seen i32) (param $width i32) (param $left i32) (param $top i32) (param $right i32) (param $bottom i32) (param $most i32) (result i32)
  (local $p i32) (local $q i32) (local $n i32) (local $k i32) (local $a v128) (local $b v128) (local $limit v128)
  (local.set $limit (i8x16.splat (local.get $most))) (local.set $n (i32.shl (i32.sub (local.get $right) (local.get $left)) (i32.const 2)))
  (local.set $p (i32.shl (i32.add (i32.mul (local.get $top) (local.get $width)) (local.get $left)) (i32.const 2)))
  (local.set $q (i32.add (local.get $seen) (local.get $p))) (local.set $p (i32.add (local.get $data) (local.get $p)))
  (loop $rows
    (local.set $k (i32.const 0))
    (loop $cols
      (if (i32.ge_u (i32.sub (local.get $n) (local.get $k)) (i32.const 16))
        (then (local.set $a (v128.load (i32.add (local.get $p) (local.get $k)))) (local.set $b (v128.load (i32.add (local.get $q) (local.get $k)))) (local.set $k (i32.add (local.get $k) (i32.const 16))))
        (else (local.set $a (v128.load32_zero (i32.add (local.get $p) (local.get $k)))) (local.set $b (v128.load32_zero (i32.add (local.get $q) (local.get $k)))) (local.set $k (i32.add (local.get $k) (i32.const 4)))))
      (if (v128.any_true (i8x16.gt_u (i8x16.sub (i8x16.max_u (local.get $a) (local.get $b)) (i8x16.min_u (local.get $a) (local.get $b))) (local.get $limit))) (then (return (i32.const 1))))
      (br_if $cols (i32.lt_u (local.get $k) (local.get $n))))
    (local.set $p (i32.add (local.get $p) (i32.shl (local.get $width) (i32.const 2)))) (local.set $q (i32.add (local.get $q) (i32.shl (local.get $width) (i32.const 2))))
    (br_if $rows (i32.lt_u (local.tee $top (i32.add (local.get $top) (i32.const 1))) (local.get $bottom))))
  (i32.const 0))

(func $boxColors (param $data i32) (param $width i32) (param $left i32) (param $top i32) (param $right i32) (param $bottom i32) (param $colors i32) (param $times i32) (result i32)
  (local $x i32) (local $at i32) (local $color i32) (local $last i32) (local $k i32) (local $count i32) (local $hit i32)
  (local.set $last (i32.const -1))
  (loop $rows
    (local.set $x (local.get $left)) (local.set $at (i32.add (local.get $data) (i32.shl (i32.add (i32.mul (local.get $top) (local.get $width)) (local.get $left)) (i32.const 2))))
    (loop $cols
      (local.set $color (call $colorAt (local.get $at)))
      (if (i32.ne (local.get $color) (local.get $last)) (then
        (local.set $last (local.get $color)) (local.set $k (i32.const 0))
        (block $found
          (loop $find
            (if (i32.lt_u (local.get $k) (local.get $count)) (then
              (local.set $hit (i32x4.bitmask (i32x4.eq (i32x4.splat (local.get $color)) (v128.load (i32.add (local.get $colors) (i32.shl (local.get $k) (i32.const 2)))))))
              (if (i32.eqz (local.get $hit)) (then (local.set $k (i32.add (local.get $k) (i32.const 4))) (br $find)))
              (br_if $found (i32.lt_u (local.tee $k (i32.add (local.get $k) (i32.ctz (local.get $hit)))) (local.get $count))))))
          (local.set $k (local.get $count)) (local.set $count (i32.add (local.get $count) (i32.const 1)))
          (i32.store (i32.add (local.get $colors) (i32.shl (local.get $k) (i32.const 2))) (local.get $color)) (i32.store (i32.add (local.get $times) (i32.shl (local.get $k) (i32.const 2))) (i32.const 0)))))
      (i32.store (i32.add (local.get $times) (i32.shl (local.get $k) (i32.const 2))) (i32.add (i32.load (i32.add (local.get $times) (i32.shl (local.get $k) (i32.const 2)))) (i32.const 1)))
      (local.set $at (i32.add (local.get $at) (i32.const 4)))
      (br_if $cols (i32.lt_u (local.tee $x (i32.add (local.get $x) (i32.const 1))) (local.get $right))))
    (br_if $rows (i32.lt_u (local.tee $top (i32.add (local.get $top) (i32.const 1))) (local.get $bottom))))
  (local.get $count))

(func $cellError (param $data i32) (param $seen i32) (param $letters i32) (param $width i32) (param $left i32) (param $top i32) (param $right i32) (param $bottom i32) (param $room i32) (result f64)
  (local $count i32) (local $times i32) (local $a i32) (local $b i32) (local $n i32) (local $most i32) (local $key i32) (local $color i32) (local $x i32) (local $y i32) (local $i i32) (local $p i32) (local $q i32) (local $own v128) (local $sum v128) (local $four v128)
  (local $r f64) (local $g f64) (local $bl f64) (local $length f64) (local $far f64) (local $lr f64) (local $lg f64) (local $lb f64) (local $ink f64) (local $off f64) (local $mark f64) (local $wrong f64)
  (local.set $times (i32.add (local.get $room) (i32.const 256)))
  (local.set $count (call $boxColors (local.get $data) (local.get $width) (local.get $left) (local.get $top) (local.get $right) (local.get $bottom) (local.get $room) (local.get $times)))
  (if (i32.eq (local.get $count) (i32.const 1)) (then (return (f64.const 0))))
  (v128.store (i32.add (local.get $times) (i32.shl (local.get $count) (i32.const 2))) (v128.const i32x4 0 0 0 0))
  (loop $each
    (local.set $color (i32.load (i32.add (local.get $room) (i32.shl (local.get $a) (i32.const 2))))) (local.set $own (i32x4.splat (local.get $color))) (local.set $sum (v128.const i32x4 0 0 0 0)) (local.set $b (i32.const 0))
    (loop $other
      (local.set $four (v128.load (i32.add (local.get $room) (i32.shl (local.get $b) (i32.const 2)))))
      (local.set $sum (i32x4.add (local.get $sum) (v128.and (v128.load (i32.add (local.get $times) (i32.shl (local.get $b) (i32.const 2))))
        (i32x4.le_s (i32x4.extadd_pairwise_i16x8_u (i16x8.extadd_pairwise_i8x16_u (i8x16.sub (i8x16.max_u (local.get $own) (local.get $four)) (i8x16.min_u (local.get $own) (local.get $four))))) (i32x4.splat (i32.const 6))))))
      (br_if $other (i32.lt_u (local.tee $b (i32.add (local.get $b) (i32.const 4))) (local.get $count))))
    (local.set $n (i32.add (i32.add (i32x4.extract_lane 0 (local.get $sum)) (i32x4.extract_lane 1 (local.get $sum))) (i32.add (i32x4.extract_lane 2 (local.get $sum)) (i32x4.extract_lane 3 (local.get $sum)))))
    (if (i32.gt_u (local.get $n) (local.get $most)) (then (local.set $most (local.get $n)) (local.set $key (local.get $color))))
    (br_if $each (i32.lt_u (local.tee $a (i32.add (local.get $a) (i32.const 1))) (local.get $count))))
  (local.set $a (i32.const 0))
  (loop $each
    (local.set $color (i32.load (i32.add (local.get $room) (i32.shl (local.get $a) (i32.const 2)))))
    (local.set $r (f64.convert_i32_s (i32.sub (i32.shr_u (local.get $color) (i32.const 16)) (i32.shr_u (local.get $key) (i32.const 16)))))
    (local.set $g (f64.convert_i32_s (i32.sub (i32.and (i32.shr_u (local.get $color) (i32.const 8)) (i32.const 255)) (i32.and (i32.shr_u (local.get $key) (i32.const 8)) (i32.const 255)))))
    (local.set $bl (f64.convert_i32_s (i32.sub (i32.and (local.get $color) (i32.const 255)) (i32.and (local.get $key) (i32.const 255)))))
    (local.set $length (f64.add (f64.add (f64.mul (f64.const 0.6) (f64.mul (local.get $r) (local.get $r))) (f64.mul (local.get $g) (local.get $g))) (f64.mul (f64.const 0.4) (f64.mul (local.get $bl) (local.get $bl)))))
    (if (f64.gt (local.get $length) (local.get $far)) (then
      (local.set $far (local.get $length)) (local.set $lr (f64.mul (f64.const 0.6) (local.get $r))) (local.set $lg (local.get $g)) (local.set $lb (f64.mul (f64.const 0.4) (local.get $bl)))))
    (br_if $each (i32.lt_u (local.tee $a (i32.add (local.get $a) (i32.const 1))) (local.get $count))))
  (if (f64.eq (local.get $far) (f64.const 0)) (then (return (f64.const 0))))
  (local.set $y (local.get $top))
  (loop $rows
    (local.set $x (local.get $left)) (local.set $i (i32.add (i32.mul (local.get $y) (local.get $width)) (local.get $left)))
    (loop $cols
      (if (i32.load8_u (i32.add (local.get $letters) (local.get $i))) (then
        (local.set $p (i32.add (local.get $data) (i32.shl (local.get $i) (i32.const 2)))) (local.set $q (i32.add (local.get $seen) (i32.shl (local.get $i) (i32.const 2))))
        (local.set $mark (f64.add (f64.add
          (f64.mul (local.get $lr) (f64.convert_i32_s (i32.sub (i32.load8_u (local.get $p)) (i32.shr_u (local.get $key) (i32.const 16)))))
          (f64.mul (local.get $lg) (f64.convert_i32_s (i32.sub (i32.load8_u offset=1 (local.get $p)) (i32.and (i32.shr_u (local.get $key) (i32.const 8)) (i32.const 255))))))
          (f64.mul (local.get $lb) (f64.convert_i32_s (i32.sub (i32.load8_u offset=2 (local.get $p)) (i32.and (local.get $key) (i32.const 255)))))))
        (local.set $wrong (f64.add (f64.add
          (f64.mul (local.get $lr) (f64.convert_i32_s (i32.sub (i32.load8_u (local.get $q)) (i32.load8_u (local.get $p)))))
          (f64.mul (local.get $lg) (f64.convert_i32_s (i32.sub (i32.load8_u offset=1 (local.get $q)) (i32.load8_u offset=1 (local.get $p))))))
          (f64.mul (local.get $lb) (f64.convert_i32_s (i32.sub (i32.load8_u offset=2 (local.get $q)) (i32.load8_u offset=2 (local.get $p)))))))
        (local.set $ink (f64.add (local.get $ink) (f64.div (f64.mul (local.get $mark) (local.get $mark)) (local.get $far))))
        (local.set $off (f64.add (local.get $off) (f64.div (f64.mul (local.get $wrong) (local.get $wrong)) (local.get $far))))))
      (local.set $i (i32.add (local.get $i) (i32.const 1)))
      (br_if $cols (i32.lt_u (local.tee $x (i32.add (local.get $x) (i32.const 1))) (local.get $right))))
    (br_if $rows (i32.lt_u (local.tee $y (i32.add (local.get $y) (i32.const 1))) (local.get $bottom))))
  (if (f64.lt (local.get $ink) (f64.const 9000)) (then (return (f64.const 0))))
  (f64.div (f64.sqrt (f64.mul (f64.div (local.get $off) (local.get $ink)) (f64.min (f64.const 1) (f64.div (f64.div (local.get $ink) (local.get $far)) (f64.const 6))))) (f64.const 0.34)))

(func $strokesCross (param $data i32) (param $width i32) (param $height i32) (param $x0 i32) (param $y0 i32) (result i32)
  (local $way i32) (local $line i32) (local $step i32) (local $r i32) (local $k i32) (local $at i32) (local $rows i32) (local $low i32) (local $high i32) (local $first i32) (local $last i32) (local $least i32) (local $dark i32) (local $found i32) (local $x i32) (local $y i32) (local $x1 i32) (local $y1 i32)
  (local.set $least (i32.const 255)) (local.set $line (i32.shl (local.get $width) (i32.const 2))) (local.set $step (i32.const 4))
  (loop $ways
    (local.set $rows (i32.const 0)) (local.set $r (i32.const 0))
    (loop $lines
      (local.set $at (i32.add (local.get $data) (i32.add (i32.shl (i32.add (i32.mul (local.get $y0) (local.get $width)) (local.get $x0)) (i32.const 2)) (i32.mul (local.get $r) (local.get $line)))))
      (local.set $first (call $lightAt (local.get $at))) (local.set $low (local.get $first)) (local.set $high (local.get $first)) (local.set $k (i32.const 1))
      (loop $along
        (local.set $at (i32.add (local.get $at) (local.get $step))) (local.set $last (call $lightAt (local.get $at)))
        (if (i32.lt_u (local.get $last) (local.get $low)) (then (local.set $low (local.get $last)))) (if (i32.gt_u (local.get $last) (local.get $high)) (then (local.set $high (local.get $last))))
        (br_if $along (i32.lt_u (local.tee $k (i32.add (local.get $k) (i32.const 1))) (i32.const 6))))
      (if (i32.lt_u (local.get $low) (local.get $least)) (then (local.set $least (local.get $low))))
      (if (i32.ge_s (i32.sub (local.get $high) (select (local.get $first) (local.get $last) (i32.gt_u (local.get $first) (local.get $last)))) (i32.const 16))
        (then (local.set $rows (i32.add (local.get $rows) (i32.const 1))))
        (else (if (i32.ge_s (i32.sub (select (local.get $first) (local.get $last) (i32.lt_u (local.get $first) (local.get $last))) (local.get $low)) (i32.const 16)) (then
          (local.set $rows (i32.add (local.get $rows) (i32.const 1))) (local.set $dark (i32.const 1))))))
      (br_if $lines (i32.lt_u (local.tee $r (i32.add (local.get $r) (i32.const 1))) (i32.const 6))))
    (local.set $found (i32.or (local.get $found) (i32.gt_u (local.get $rows) (i32.const 1))))
    (local.set $step (local.get $line)) (local.set $line (i32.const 4))
    (br_if $ways (i32.lt_u (local.tee $way (i32.add (local.get $way) (i32.const 1))) (i32.const 2))))
  (if (i32.eqz (i32.and (local.get $found) (local.get $dark))) (then (return (local.get $found))))
  (local.set $y (select (i32.sub (local.get $y0) (i32.const 2)) (i32.const 0) (i32.gt_s (local.get $y0) (i32.const 2)))) (local.set $y1 (select (i32.add (local.get $y0) (i32.const 8)) (local.get $height) (i32.lt_s (i32.add (local.get $y0) (i32.const 8)) (local.get $height))))
  (local.set $x1 (select (i32.add (local.get $x0) (i32.const 8)) (local.get $width) (i32.lt_s (i32.add (local.get $x0) (i32.const 8)) (local.get $width))))
  (loop $rows
    (local.set $x (select (i32.sub (local.get $x0) (i32.const 2)) (i32.const 0) (i32.gt_s (local.get $x0) (i32.const 2))))
    (loop $cols
      (if (i32.lt_s (call $lightAt (i32.add (local.get $data) (i32.shl (i32.add (i32.mul (local.get $y) (local.get $width)) (local.get $x)) (i32.const 2)))) (i32.sub (local.get $least) (i32.const 16))) (then (return (i32.const 0))))
      (br_if $cols (i32.lt_u (local.tee $x (i32.add (local.get $x) (i32.const 1))) (local.get $x1))))
    (br_if $rows (i32.lt_u (local.tee $y (i32.add (local.get $y) (i32.const 1))) (local.get $y1))))
  (i32.const 1))

(func $strokesLost (export "strokesLost") (param $data i32) (param $seen i32) (param $width i32) (param $height i32) (param $left i32) (param $top i32) (result f64)
  (local $x0 i32) (local $y0 i32) (local $xEnd i32) (local $yEnd i32) (local $y i32) (local $k i32) (local $at i32) (local $d i32) (local $c i32) (local $v i32)
  (local $sum v128) (local $squares v128) (local $offs v128) (local $a v128) (local $b v128) (local $mean f64) (local $most f64) (local $off f64) (local $own f64) (local $over f64)
  (local.set $xEnd (i32.sub (select (i32.add (local.get $left) (i32.const 18)) (local.get $width) (i32.lt_s (i32.add (local.get $left) (i32.const 18)) (local.get $width))) (i32.const 6)))
  (local.set $yEnd (i32.sub (select (i32.add (local.get $top) (i32.const 18)) (local.get $height) (i32.lt_s (i32.add (local.get $top) (i32.const 18)) (local.get $height))) (i32.const 6)))
  (local.set $y0 (select (i32.sub (local.get $top) (i32.const 2)) (i32.const 0) (i32.gt_s (local.get $top) (i32.const 2))))
  (block $done (loop $down
    (br_if $done (i32.gt_s (local.get $y0) (local.get $yEnd)))
    (local.set $x0 (select (i32.sub (local.get $left) (i32.const 2)) (i32.const 0) (i32.gt_s (local.get $left) (i32.const 2))))
    (block $row (loop $across
      (br_if $row (i32.gt_s (local.get $x0) (local.get $xEnd)))
      (block $next
        (local.set $offs (v128.const i32x4 0 0 0 0)) (local.set $y (i32.const 0)) (local.set $at (i32.shl (i32.add (i32.mul (local.get $y0) (local.get $width)) (local.get $x0)) (i32.const 2)))
        (loop $rows
          (local.set $k (i32.const 0))
          (loop $two
            (local.set $a (i16x8.sub (v128.load8x8_u (i32.add (i32.add (local.get $seen) (local.get $at)) (local.get $k))) (v128.load8x8_u (i32.add (i32.add (local.get $data) (local.get $at)) (local.get $k)))))
            (local.set $offs (i32x4.add (local.get $offs) (i32x4.add (i32x4.extmul_low_i16x8_s (local.get $a) (local.get $a)) (i32x4.extmul_high_i16x8_s (local.get $a) (local.get $a)))))
            (br_if $two (i32.lt_u (local.tee $k (i32.add (local.get $k) (i32.const 8))) (i32.const 24))))
          (local.set $at (i32.add (local.get $at) (i32.shl (local.get $width) (i32.const 2))))
          (br_if $rows (i32.lt_u (local.tee $y (i32.add (local.get $y) (i32.const 1))) (i32.const 6))))
        (local.set $off (f64.add (f64.add (f64.mul (f64.const 0.6) (f64.convert_i32_s (i32x4.extract_lane 0 (local.get $offs)))) (f64.convert_i32_s (i32x4.extract_lane 1 (local.get $offs)))) (f64.mul (f64.const 0.4) (f64.convert_i32_s (i32x4.extract_lane 2 (local.get $offs))))))
        (local.set $over (f64.div (f64.div (f64.sqrt (local.get $off)) (f64.const 6)) (f64.const 9)))
        (br_if $next (f64.le (local.get $over) (f64.max (f64.const 1) (local.get $most))))
        (local.set $sum (v128.const i32x4 0 0 0 0)) (local.set $squares (v128.const i32x4 0 0 0 0)) (local.set $y (i32.const 0)) (local.set $at (i32.shl (i32.add (i32.mul (local.get $y0) (local.get $width)) (local.get $x0)) (i32.const 2)))
        (loop $rows
          (local.set $k (i32.const 0))
          (loop $two
            (local.set $a (v128.load8x8_u (i32.add (i32.add (local.get $data) (local.get $at)) (local.get $k))))
            (local.set $sum (i32x4.add (local.get $sum) (i32x4.add (i32x4.extend_low_i16x8_u (local.get $a)) (i32x4.extend_high_i16x8_u (local.get $a)))))
            (local.set $squares (i32x4.add (local.get $squares) (i32x4.add (i32x4.extmul_low_i16x8_u (local.get $a) (local.get $a)) (i32x4.extmul_high_i16x8_u (local.get $a) (local.get $a)))))
            (br_if $two (i32.lt_u (local.tee $k (i32.add (local.get $k) (i32.const 8))) (i32.const 24))))
          (local.set $at (i32.add (local.get $at) (i32.shl (local.get $width) (i32.const 2))))
          (br_if $rows (i32.lt_u (local.tee $y (i32.add (local.get $y) (i32.const 1))) (i32.const 6))))
        (local.set $own (f64.add (f64.add
          (f64.mul (f64.const 0.6) (call $spread (i32x4.extract_lane 0 (local.get $sum)) (i32x4.extract_lane 0 (local.get $squares))))
          (call $spread (i32x4.extract_lane 1 (local.get $sum)) (i32x4.extract_lane 1 (local.get $squares))))
          (f64.mul (f64.const 0.4) (call $spread (i32x4.extract_lane 2 (local.get $sum)) (i32x4.extract_lane 2 (local.get $squares))))))
        (local.set $over (f64.min (local.get $over) (f64.div (f64.sqrt (f64.div (local.get $off) (local.get $own))) (f64.const 0.33))))
        (br_if $next (i32.eqz (f64.gt (local.get $over) (local.get $most))))
        (br_if $next (i32.eqz (i32.and (f64.gt (local.get $own) (f64.const 5184)) (f64.lt (local.get $own) (f64.const 57600)))))
        (if (call $strokesCross (local.get $data) (local.get $width) (local.get $height) (local.get $x0) (local.get $y0)) (then (local.set $most (local.get $over)))))
      (local.set $x0 (i32.add (local.get $x0) (i32.const 2))) (br $across)))
    (local.set $y0 (i32.add (local.get $y0) (i32.const 2))) (br $down)))
  (local.get $most))
(func $spread (param $sum i32) (param $squares i32) (result f64)
  (f64.sub (f64.convert_i32_s (local.get $squares)) (f64.div (f64.mul (f64.convert_i32_s (local.get $sum)) (f64.convert_i32_s (local.get $sum))) (f64.const 36))))

(func $cellDust (param $data i32) (param $seen i32) (param $width i32) (param $color i32) (param $left i32) (param $top i32) (param $right i32) (param $bottom i32) (result f64)
  (local $x i32) (local $p i32) (local $q i32) (local $n i32) (local $red f64) (local $blue f64) (local $light f64) (local $turned f64)
  (loop $rows
    (local.set $x (local.get $left)) (local.set $p (i32.shl (i32.add (i32.mul (local.get $top) (local.get $width)) (local.get $left)) (i32.const 2)))
    (local.set $q (i32.add (local.get $seen) (local.get $p))) (local.set $p (i32.add (local.get $data) (local.get $p)))
    (loop $cols
      (if (call $colorsLike (call $colorAt (local.get $p)) (local.get $color)) (then
        (local.set $red (f64.convert_i32_s (i32.sub (i32.load8_u (local.get $q)) (i32.load8_u (local.get $p))))) (local.set $blue (f64.convert_i32_s (i32.sub (i32.load8_u offset=2 (local.get $q)) (i32.load8_u offset=2 (local.get $p)))))
        (local.set $light (f64.add (f64.add (f64.mul (f64.const 0.3) (local.get $red)) (f64.mul (f64.const 0.59) (f64.convert_i32_s (i32.sub (i32.load8_u offset=1 (local.get $q)) (i32.load8_u offset=1 (local.get $p)))))) (f64.mul (f64.const 0.11) (local.get $blue))))
        (local.set $red (f64.sub (local.get $red) (local.get $light))) (local.set $blue (f64.sub (local.get $blue) (local.get $light)))
        (local.set $turned (f64.add (local.get $turned) (f64.add (f64.mul (f64.const 0.5) (f64.mul (local.get $red) (local.get $red))) (f64.mul (f64.const 0.25) (f64.mul (local.get $blue) (local.get $blue))))))
        (local.set $n (i32.add (local.get $n) (i32.const 1)))))
      (local.set $p (i32.add (local.get $p) (i32.const 4))) (local.set $q (i32.add (local.get $q) (i32.const 4)))
      (br_if $cols (i32.lt_u (local.tee $x (i32.add (local.get $x) (i32.const 1))) (local.get $right))))
    (br_if $rows (i32.lt_u (local.tee $top (i32.add (local.get $top) (i32.const 1))) (local.get $bottom))))
  (if (i32.lt_u (local.get $n) (i32.const 8)) (then (return (f64.const 0))))
  (f64.sqrt (f64.div (local.get $turned) (f64.convert_i32_s (local.get $n)))))

(func $boxBusy (param $data i32) (param $width i32) (param $left i32) (param $top i32) (param $w i32) (param $h i32) (result i32)
  (local $way i32) (local $lines i32) (local $length i32) (local $stride i32) (local $step i32) (local $line i32) (local $k i32) (local $at i32) (local $low i32) (local $high i32) (local $up i32) (local $turns i32) (local $light i32)
  (local.set $data (i32.add (local.get $data) (i32.shl (i32.add (i32.mul (local.get $top) (local.get $width)) (local.get $left)) (i32.const 2))))
  (local.set $lines (local.get $h)) (local.set $length (local.get $w)) (local.set $stride (i32.shl (local.get $width) (i32.const 2))) (local.set $step (i32.const 4))
  (loop $ways
    (local.set $line (i32.const 0))
    (loop $each
      (local.set $low (i32.const 255)) (local.set $high (i32.const 0)) (local.set $up (i32.const 0)) (local.set $turns (i32.const 0)) (local.set $k (i32.const 0)) (local.set $at (i32.add (local.get $data) (i32.mul (local.get $line) (local.get $stride))))
      (loop $along
        (local.set $light (call $lightAt (local.get $at)))
        (if (i32.and (i32.ge_s (local.get $up) (i32.const 0)) (i32.gt_u (local.get $light) (local.get $high))) (then (local.set $high (local.get $light))))
        (if (i32.and (i32.le_s (local.get $up) (i32.const 0)) (i32.lt_u (local.get $light) (local.get $low))) (then (local.set $low (local.get $light))))
        (if (i32.and (i32.ge_s (local.get $up) (i32.const 0)) (i32.lt_s (local.get $light) (i32.sub (local.get $high) (i32.const 24))))
          (then (local.set $turns (i32.add (local.get $turns) (i32.const 1))) (local.set $up (i32.const -1)) (local.set $low (local.get $light)))
          (else (if (i32.and (i32.le_s (local.get $up) (i32.const 0)) (i32.gt_s (local.get $light) (i32.add (local.get $low) (i32.const 24))))
            (then (local.set $turns (i32.add (local.get $turns) (i32.const 1))) (local.set $up (i32.const 1)) (local.set $high (local.get $light))))))
        (local.set $at (i32.add (local.get $at) (local.get $step)))
        (br_if $along (i32.lt_u (local.tee $k (i32.add (local.get $k) (i32.const 1))) (local.get $length))))
      (if (i32.ge_u (local.get $turns) (i32.const 3)) (then (return (i32.const 1))))
      (br_if $each (i32.lt_u (local.tee $line (i32.add (local.get $line) (i32.const 1))) (local.get $lines))))
    (local.set $lines (local.get $w)) (local.set $length (local.get $h)) (local.set $step (local.get $stride)) (local.set $stride (i32.const 4))
    (br_if $ways (i32.lt_u (local.tee $way (i32.add (local.get $way) (i32.const 1))) (i32.const 2))))
  (i32.const 0))

(func (export "wordSquares") (param $data i32) (param $seen i32) (param $letters i32) (param $small i32) (param $width i32) (param $height i32) (param $around i32) (param $first i32) (param $out i32) (param $room i32) (result i32)
  (local $left i32) (local $top i32) (local $right i32) (local $bottom i32) (local $x i32) (local $y i32) (local $x1 i32) (local $y1 i32) (local $i i32) (local $k i32) (local $n i32) (local $most i32) (local $key i32) (local $color i32) (local $last i32) (local $own i32)
  (local $by i32) (local $marks i32) (local $all i32) (local $count i32) (local $times i32) (local $plain i32) (local $ns i32) (local $kinds i32) (local $drawing i32) (local $strong i32) (local $found i32) (local $max i32) (local $min i32)
  (local $over f64) (local $covered f64)
  (local.set $times (i32.add (local.get $room) (i32.const 1024))) (local.set $plain (i32.add (local.get $room) (i32.const 2048))) (local.set $ns (i32.add (local.get $room) (i32.const 2064)))
  (loop $rows
    (local.set $left (i32.const 0)) (local.set $bottom (select (i32.add (local.get $top) (i32.const 16)) (local.get $height) (i32.lt_u (i32.add (local.get $top) (i32.const 16)) (local.get $height))))
    (loop $squares
      (local.set $right (select (i32.add (local.get $left) (i32.const 16)) (local.get $width) (i32.lt_u (i32.add (local.get $left) (i32.const 16)) (local.get $width))))
      (block $next
        (br_if $next (i32.eq (local.tee $by (i32.load8_u (local.get $around))) (i32.const 255)))
        (br_if $next (i32.eqz (call $boxOff (local.get $data) (local.get $seen) (local.get $width)
          (select (i32.sub (local.get $left) (i32.const 2)) (i32.const 0) (local.get $left)) (select (i32.sub (local.get $top) (i32.const 2)) (i32.const 0) (local.get $top))
          (select (i32.add (local.get $right) (i32.const 2)) (local.get $width) (i32.lt_u (i32.add (local.get $right) (i32.const 2)) (local.get $width)))
          (select (i32.add (local.get $bottom) (i32.const 2)) (local.get $height) (i32.lt_u (i32.add (local.get $bottom) (i32.const 2)) (local.get $height))) (i32.const 2))))
        (local.set $marks (i32.const 0)) (local.set $all (i32.const 0)) (local.set $over (f64.const 0)) (local.set $y (local.get $top))
        (loop $down
          (local.set $x (local.get $left)) (local.set $i (i32.add (i32.mul (local.get $y) (local.get $width)) (local.get $left)))
          (loop $across
            (local.set $marks (i32.add (local.get $marks) (i32.load8_u (i32.add (local.get $small) (local.get $i))))) (local.set $all (i32.add (local.get $all) (i32.load8_u (i32.add (local.get $letters) (local.get $i)))))
            (local.set $i (i32.add (local.get $i) (i32.const 1)))
            (br_if $across (i32.lt_u (local.tee $x (i32.add (local.get $x) (i32.const 1))) (local.get $right))))
          (br_if $down (i32.lt_u (local.tee $y (i32.add (local.get $y) (i32.const 1))) (local.get $bottom))))
        (if (i32.and (i32.lt_u (local.get $all) (i32.const 12)) (i32.eqz (local.get $by))) (then
          (br_if $next (i32.eqz (call $boxOff (local.get $data) (local.get $seen) (local.get $width) (local.get $left) (local.get $top) (local.get $right) (local.get $bottom) (i32.const 24))))))
        (local.set $count (call $boxColors (local.get $data) (local.get $width) (local.get $left) (local.get $top) (local.get $right) (local.get $bottom) (local.get $room) (local.get $times)))
        (local.set $kinds (i32.const 0)) (local.set $own (i32.const 0))
        (loop $three
          (local.set $most (i32.const 0)) (local.set $key (i32.const -1)) (local.set $k (i32.const 0))
          (loop $colors
            (local.set $color (i32.load (i32.add (local.get $room) (i32.shl (local.get $k) (i32.const 2))))) (local.set $n (i32.load (i32.add (local.get $times) (i32.shl (local.get $k) (i32.const 2)))))
            (block $not
              (br_if $not (i32.le_u (local.get $n) (local.get $most)))
              (if (local.get $kinds) (then (br_if $not (i32.lt_u (call $colorsApart (local.get $color) (i32.load (local.get $plain))) (i32.const 48)))))
              (if (i32.gt_u (local.get $kinds) (i32.const 1)) (then (br_if $not (i32.lt_u (call $colorsApart (local.get $color) (i32.load offset=4 (local.get $plain))) (i32.const 48)))))
              (local.set $most (local.get $n)) (local.set $key (local.get $color)))
            (br_if $colors (i32.lt_u (local.tee $k (i32.add (local.get $k) (i32.const 1))) (local.get $count))))
          (if (i32.ge_s (local.get $key) (i32.const 0)) (then
            (i32.store (i32.add (local.get $plain) (i32.shl (local.get $kinds) (i32.const 2))) (local.get $key)) (i32.store (i32.add (local.get $ns) (i32.shl (local.get $kinds) (i32.const 2))) (i32.const 0)) (local.set $kinds (i32.add (local.get $kinds) (i32.const 1)))))
          (br_if $three (i32.lt_u (local.tee $own (i32.add (local.get $own) (i32.const 1))) (i32.const 3))))
        (local.set $k (i32.const 0)) (local.set $n (i32.const 0))
        (loop $colors
          (local.set $color (i32.load (i32.add (local.get $room) (i32.shl (local.get $k) (i32.const 2))))) (local.set $own (i32.const 0))
          (block $fits (loop $find
            (br_if $fits (i32.ge_u (local.get $own) (local.get $kinds)))
            (if (call $colorsLike (local.get $color) (i32.load (i32.add (local.get $plain) (i32.shl (local.get $own) (i32.const 2))))) (then
              (local.set $last (i32.load (i32.add (local.get $times) (i32.shl (local.get $k) (i32.const 2))))) (local.set $n (i32.add (local.get $n) (local.get $last)))
              (i32.store (i32.add (local.get $ns) (i32.shl (local.get $own) (i32.const 2))) (i32.add (i32.load (i32.add (local.get $ns) (i32.shl (local.get $own) (i32.const 2)))) (local.get $last))) (br $fits)))
            (local.set $own (i32.add (local.get $own) (i32.const 1))) (br $find)))
          (br_if $colors (i32.lt_u (local.tee $k (i32.add (local.get $k) (i32.const 1))) (local.get $count))))
        (local.set $covered (f64.div (f64.convert_i32_u (local.get $n)) (f64.convert_i32_u (i32.mul (i32.sub (local.get $right) (local.get $left)) (i32.sub (local.get $bottom) (local.get $top))))))
        (if (i32.or (i32.ne (local.get $by) (i32.const 0)) (f64.ge (local.get $covered) (f64.const 0.9))) (then
          (local.set $own (i32.const 0))
          (loop $each
            (if (i32.ge_u (i32.load (i32.add (local.get $ns) (i32.shl (local.get $own) (i32.const 2)))) (i32.const 24)) (then
              (local.set $color (i32.load (i32.add (local.get $plain) (i32.shl (local.get $own) (i32.const 2)))))
              (local.set $max (i32.shr_u (local.get $color) (i32.const 16))) (local.set $min (local.get $max)) (local.set $k (i32.and (i32.shr_u (local.get $color) (i32.const 8)) (i32.const 255)))
              (if (i32.gt_u (local.get $k) (local.get $max)) (then (local.set $max (local.get $k)))) (if (i32.lt_u (local.get $k) (local.get $min)) (then (local.set $min (local.get $k)))) (local.set $k (i32.and (local.get $color) (i32.const 255)))
              (if (i32.gt_u (local.get $k) (local.get $max)) (then (local.set $max (local.get $k)))) (if (i32.lt_u (local.get $k) (local.get $min)) (then (local.set $min (local.get $k))))
              (local.set $strong (i32.ge_u (i32.sub (local.get $max) (local.get $min)) (i32.const 96)))
              (if (i32.or (local.get $strong) (i32.gt_u (local.get $by) (i32.const 1))) (then
                (local.set $y (local.get $top))
                (loop $down
                  (local.set $x (local.get $left)) (local.set $y1 (select (i32.add (local.get $y) (i32.const 8)) (local.get $bottom) (i32.lt_u (i32.add (local.get $y) (i32.const 8)) (local.get $bottom))))
                  (loop $across
                    (local.set $x1 (select (i32.add (local.get $x) (i32.const 8)) (local.get $right) (i32.lt_u (i32.add (local.get $x) (i32.const 8)) (local.get $right))))
                    (local.set $over (f64.max (local.get $over) (f64.div (call $cellDust (local.get $data) (local.get $seen) (local.get $width) (local.get $color) (local.get $x) (local.get $y) (local.get $x1) (local.get $y1)) (select (f64.const 6) (f64.const 7.5) (local.get $strong)))))
                    (br_if $across (i32.lt_u (local.tee $x (i32.add (local.get $x) (i32.const 8))) (local.get $right))))
                  (br_if $down (i32.lt_u (local.tee $y (i32.add (local.get $y) (i32.const 8))) (local.get $bottom))))))))
            (br_if $each (i32.lt_u (local.tee $own (i32.add (local.get $own) (i32.const 1))) (local.get $kinds))))))
        (local.set $drawing (i32.gt_u (local.get $all) (local.get $marks)))
        (if (i32.and (local.get $drawing) (f64.gt (local.get $covered) (f64.const 0.35))) (then
          (local.set $drawing (i32.eqz (call $boxBusy (local.get $data) (local.get $width) (local.get $left) (local.get $top) (i32.sub (local.get $right) (local.get $left)) (i32.sub (local.get $bottom) (local.get $top)))))))
        (if (i32.ge_u (select (local.get $marks) (local.get $all) (local.get $drawing)) (i32.const 12)) (then
          (local.set $y (local.get $top))
          (loop $down
            (local.set $x (local.get $left)) (local.set $y1 (select (i32.add (local.get $y) (i32.const 8)) (local.get $bottom) (i32.lt_u (i32.add (local.get $y) (i32.const 8)) (local.get $bottom))))
            (loop $across
              (local.set $x1 (select (i32.add (local.get $x) (i32.const 8)) (local.get $right) (i32.lt_u (i32.add (local.get $x) (i32.const 8)) (local.get $right))))
              (local.set $over (f64.max (local.get $over) (call $cellError (local.get $data) (local.get $seen) (select (local.get $small) (local.get $letters) (local.get $drawing)) (local.get $width) (local.get $x) (local.get $y) (local.get $x1) (local.get $y1) (i32.add (local.get $room) (i32.const 2080)))))
              (br_if $across (i32.lt_u (local.tee $x (i32.add (local.get $x) (i32.const 8))) (local.get $right))))
            (br_if $down (i32.lt_u (local.tee $y (i32.add (local.get $y) (i32.const 8))) (local.get $bottom))))))
        (if (i32.ge_u (select (local.get $marks) (local.get $all) (i32.and (local.get $drawing) (f64.lt (local.get $covered) (f64.const 0.2)))) (i32.const 12)) (then
          (local.set $over (f64.max (local.get $over) (call $strokesLost (local.get $data) (local.get $seen) (local.get $width) (local.get $height) (local.get $left) (local.get $top))))))
        (br_if $next (i32.eqz (f64.gt (local.get $over) (f64.const 1))))
        (i32.store (local.get $out) (local.get $left)) (i32.store offset=4 (local.get $out) (local.get $top)) (f64.store offset=16 (local.get $out) (local.get $over))
        (local.set $n (i32.const 0)) (local.set $own (i32.const 0))
        (loop $each
          (if (i32.ge_u (i32.load (i32.add (local.get $ns) (i32.shl (local.get $own) (i32.const 2)))) (i32.const 24)) (then
            (i32.store offset=24 (i32.add (local.get $out) (i32.shl (local.get $n) (i32.const 2))) (i32.load (i32.add (local.get $plain) (i32.shl (local.get $own) (i32.const 2))))) (local.set $n (i32.add (local.get $n) (i32.const 1)))))
          (br_if $each (i32.lt_u (local.tee $own (i32.add (local.get $own) (i32.const 1))) (local.get $kinds))))
        (i32.store offset=8 (local.get $out) (local.get $n)) (local.set $out (i32.add (local.get $out) (i32.const 40))) (local.set $found (i32.add (local.get $found) (i32.const 1)))
        (if (local.get $first) (then (return (local.get $found)))))
      (local.set $around (i32.add (local.get $around) (i32.const 1)))
      (br_if $squares (i32.lt_u (local.tee $left (i32.add (local.get $left) (i32.const 16))) (local.get $width))))
    (br_if $rows (i32.lt_u (local.tee $top (i32.add (local.get $top) (i32.const 16))) (local.get $height))))
  (local.get $found))
