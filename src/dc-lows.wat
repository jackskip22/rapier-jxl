;; SPDX-License-Identifier: MIT
  (func (export "dcLows") (param $p i32)
    (local $b i32) (local $c i32) (local $src i32) (local $out i32) (local $row i32) (local $w i32) (local $bw i32) (local $bh i32) (local $mx i32) (local $my i32)
    (local $u i32) (local $v i32) (local $x i32) (local $y i32) (local $s i32) (local $d i32) (local $m i32) (local $work i32) (local $acc v128)
    (local.set $row (i32.load offset=8 (local.get $p)))
    (local.set $work (i32.load offset=32 (local.get $p)))
    (local.set $b (i32.load offset=16 (local.get $p)))
    (loop $blocks
      (if (i32.lt_u (local.get $b) (i32.load offset=20 (local.get $p)))
        (then
          (local.set $bw (i32.load offset=8 (local.get $b)))
          (local.set $bh (i32.load offset=12 (local.get $b)))
          (local.set $w (i32.shl (local.get $bw) (i32.const 6)))
          (local.set $mx (i32.load offset=36 (i32.add (local.get $p) (i32.shl (i32.ctz (local.get $bw)) (i32.const 2)))))
          (local.set $my (i32.load offset=36 (i32.add (local.get $p) (i32.shl (i32.ctz (local.get $bh)) (i32.const 2)))))
          (local.set $src (i32.add (i32.load (local.get $p)) (i32.add
            (i32.mul (i32.shl (i32.load offset=4 (local.get $b)) (i32.const 3)) (local.get $row)) (i32.shl (i32.load (local.get $b)) (i32.const 6)))))
          (local.set $out (i32.add (i32.load offset=24 (local.get $p)) (i32.shl (i32.add
            (i32.mul (i32.load offset=4 (local.get $b)) (i32.load offset=12 (local.get $p))) (i32.load (local.get $b))) (i32.const 3))))
          (local.set $c (i32.const 0))
          (loop $planes
            (local.set $v (i32.const 0))
            (loop $down
              (local.set $x (i32.const 0))
              (loop $twos
                (local.set $s (i32.add (local.get $src) (local.get $x)))
                (local.set $m (i32.add (local.get $my) (i32.mul (local.get $v) (i32.shl (local.get $bh) (i32.const 6)))))
                (local.set $y (i32.shl (local.get $bh) (i32.const 2)))
                (local.set $acc (v128.const f64x2 0 0))
                (loop $rows
                  (local.set $acc (f64x2.add (local.get $acc) (f64x2.add
                    (f64x2.mul (v128.load (local.get $s)) (v128.load64_splat (local.get $m)))
                    (f64x2.mul (v128.load (i32.add (local.get $s) (local.get $row))) (v128.load64_splat offset=8 (local.get $m))))))
                  (local.set $s (i32.add (local.get $s) (i32.shl (local.get $row) (i32.const 1))))
                  (local.set $m (i32.add (local.get $m) (i32.const 16)))
                  (br_if $rows (local.tee $y (i32.sub (local.get $y) (i32.const 1)))))
                (v128.store (i32.add (local.get $work) (local.get $x)) (local.get $acc))
                (br_if $twos (i32.lt_u (local.tee $x (i32.add (local.get $x) (i32.const 16))) (local.get $w))))
              (local.set $d (i32.add (local.get $out) (i32.shl (i32.mul (local.get $v) (i32.load offset=12 (local.get $p))) (i32.const 3))))
              (local.set $u (i32.const 0))
              (local.set $m (local.get $mx))
              (loop $across
                (local.set $x (i32.const 0))
                (local.set $acc (v128.const f64x2 0 0))
                (loop $pairs
                  (local.set $acc (f64x2.add (local.get $acc) (f64x2.mul (v128.load (i32.add (local.get $work) (local.get $x))) (v128.load (i32.add (local.get $m) (local.get $x))))))
                  (br_if $pairs (i32.lt_u (local.tee $x (i32.add (local.get $x) (i32.const 16))) (local.get $w))))
                (f64.store (i32.add (local.get $d) (i32.shl (local.get $u) (i32.const 3)))
                  (f64.mul (f64.const 8) (f64.add (f64x2.extract_lane 0 (local.get $acc)) (f64x2.extract_lane 1 (local.get $acc)))))
                (local.set $m (i32.add (local.get $m) (local.get $w)))
                (br_if $across (i32.lt_u (local.tee $u (i32.add (local.get $u) (i32.const 1))) (local.get $bw))))
              (br_if $down (i32.lt_u (local.tee $v (i32.add (local.get $v) (i32.const 1))) (local.get $bh))))
            (local.set $src (i32.add (local.get $src) (i32.load offset=4 (local.get $p))))
            (local.set $out (i32.add (local.get $out) (i32.load offset=28 (local.get $p))))
            (br_if $planes (i32.lt_u (local.tee $c (i32.add (local.get $c) (i32.const 1))) (i32.const 3))))
          (local.set $b (i32.add (local.get $b) (i32.const 16)))
          (br $blocks)))))
