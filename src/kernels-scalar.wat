;; SPDX-License-Identifier: MIT
(module
  (import "env" "memory" (memory 1 272))
  (func $tokens
    (export "tokens")
    (param $values i32) (param $contexts i32) (param $n i32)
    (param $table i32) (param $out i32) (param $writing i32)
    (param $acc i32) (param $pending i32)
    (param $split i32) (param $msb i32) (param $lsb i32) (param $rawlen i32)
    (result i32)
    (local $i i32) (local $next i32) (local $run i32) (local $copy i32)
    (local $ctx i32) (local $v i32) (local $symbol i32) (local $log i32)
    (local $nbits i32) (local $extra i32) (local $below i32) (local $at i32)
    (local $raw i32) (local $stride i32) (local $lenbase i32) (local $splittoken i32)
    (local $output i32) (local $reservoir i64)
    (local.set $raw (i32.ne (local.get $rawlen) (i32.const 0)))
    (local.set $stride (select (local.get $rawlen) (i32.const 257) (local.get $rawlen)))
    (local.set $lenbase (select (i32.sub (local.get $rawlen) (i32.const 33)) (i32.const 224) (local.get $rawlen)))
    (local.set $splittoken (i32.shl (i32.const 1) (local.get $split)))
    (local.set $output (local.get $out))
    (local.set $reservoir (i64.extend_i32_u (local.get $acc)))
    (block $done
      (loop $nextToken
        (br_if $done (i32.ge_u (local.get $i) (local.get $n)))
        (local.set $ctx (if (result i32) (local.get $contexts)
          (then (i32.load (i32.add (local.get $contexts) (i32.shl (local.get $i) (i32.const 2)))))
          (else (i32.const 0))))
        (local.set $copy (i32.gt_u (local.get $run) (i32.const 7)))
        (if (local.get $copy)
          (then
            (local.set $v (i32.sub (local.get $run) (i32.const 8)))
            (local.set $next (i32.add (local.get $i) (i32.sub (local.get $run) (i32.const 1))))
            (local.set $run (i32.const 0)))
          (else
            (local.set $v (i32.load (i32.add (local.get $values) (i32.shl (local.get $i) (i32.const 2)))))
            (local.set $next (i32.add (local.get $i) (i32.const 1)))
            (if (local.get $run)
              (then (local.set $run (i32.sub (local.get $run) (i32.const 1))))
              (else (if (i32.eqz (local.get $v)) (then
                (local.set $run (i32.const 1))
                (block $endRun
                  (loop $zeros
                    (br_if $endRun (i32.ge_u (i32.add (local.get $i) (local.get $run)) (local.get $n)))
                    (br_if $endRun (i32.load (i32.add (local.get $values)
                      (i32.shl (i32.add (local.get $i) (local.get $run)) (i32.const 2)))))
                    (local.set $run (i32.add (local.get $run) (i32.const 1)))
                    (br $zeros)))
                (if (i32.le_u (local.get $run) (i32.const 7))
                  (then (local.set $run (i32.sub (local.get $run) (i32.const 1)))))))))))
        (local.set $nbits (i32.const 0)) (local.set $extra (i32.const 0))
        (block $emitted
          (if
            (local.get $copy)
            (then
              (if
                (i32.lt_u (local.get $v) (i32.const 16))
                (then (local.set $symbol (i32.add (local.get $v) (local.get $lenbase))))
                (else
                  (local.set $log (i32.sub (i32.const 31) (i32.clz (local.get $v))))
                  (local.set $symbol (i32.add (i32.add (local.get $log) (i32.const 12)) (local.get $lenbase)))
                  (local.set $nbits (local.get $log))
                  (local.set $extra
                    (i32.and (local.get $v) (i32.sub (i32.shl (i32.const 1) (local.get $log)) (i32.const 1)))))))
            (else
              (if
                (local.get $raw)
                (then
                  (if (i32.ge_u (local.get $v) (local.get $stride)) (then (br $emitted)))
                  (local.set $symbol (local.get $v)))
                (else
                  (if
                    (i32.lt_u (local.get $v) (local.get $splittoken))
                    (then (local.set $symbol (local.get $v)))
                    (else
                      (local.set $log (i32.sub (i32.const 31) (i32.clz (local.get $v))))
                      (if
                        (i32.eqz (i32.or (local.get $msb) (local.get $lsb)))
                        (then
                          (local.set $symbol (i32.add (local.get $splittoken) (i32.sub (local.get $log) (local.get $split))))
                          (local.set $nbits (local.get $log))
                          (local.set $extra
                            (i32.and (local.get $v) (i32.sub (i32.shl (i32.const 1) (local.get $log)) (i32.const 1)))))
                        (else
                          (local.set $below (i32.sub (local.get $v) (i32.shl (i32.const 1) (local.get $log))))
                          (local.set $nbits (i32.sub (i32.sub (local.get $log) (local.get $msb)) (local.get $lsb)))
                          (local.set $symbol
                            (i32.add
                              (local.get $splittoken)
                              (i32.or
                                (i32.or
                                  (i32.shl
                                    (i32.sub (local.get $log) (local.get $split))
                                    (i32.add (local.get $msb) (local.get $lsb)))
                                  (i32.shl
                                    (i32.shr_u (local.get $below) (i32.sub (local.get $log) (local.get $msb)))
                                    (local.get $lsb)))
                                (i32.and
                                  (local.get $below)
                                  (i32.sub (i32.shl (i32.const 1) (local.get $lsb)) (i32.const 1))))))
                          (local.set $extra
                            (i32.and
                              (i32.shr_u (local.get $v) (local.get $lsb))
                              (i32.sub (i32.shl (i32.const 1) (local.get $nbits)) (i32.const 1))))))))))))
          (if
            (local.get $writing)
            (then
              (local.set $at
                (i32.add
                  (local.get $table)
                  (i32.shl (i32.add (i32.mul (local.get $ctx) (local.get $stride)) (local.get $symbol)) (i32.const 3))))
              (local.set $log (i32.load (local.get $at)))
              (local.set $reservoir (i64.or (local.get $reservoir)
                (i64.shl
                  (i64.or (i64.extend_i32_u (i32.load offset=4 (local.get $at)))
                    (i64.shl (i64.extend_i32_u (local.get $extra)) (i64.extend_i32_u (local.get $log))))
                  (i64.extend_i32_u (local.get $pending)))))
              (local.set $pending (i32.add (local.get $pending) (i32.add (local.get $log) (local.get $nbits))))
              (i64.store (local.get $output) (local.get $reservoir))
              (local.set $output (i32.add (local.get $output) (i32.shr_u (local.get $pending) (i32.const 3))))
              (local.set $reservoir (i64.shr_u (local.get $reservoir)
                (i64.extend_i32_u (i32.and (local.get $pending) (i32.const -8)))))
              (local.set $pending (i32.and (local.get $pending) (i32.const 7))))
            (else
              (local.set $at
                (i32.add
                  (local.get $table)
                  (i32.shl (i32.add (i32.mul (local.get $ctx) (local.get $stride)) (local.get $symbol)) (i32.const 2))))
              (i32.store (local.get $at) (i32.add (i32.load (local.get $at)) (i32.const 1)))))
        )
        (local.set $i (local.get $next))
        (br $nextToken)))
    (i32.store (i32.sub (local.get $out) (i32.const 8)) (i32.wrap_i64 (local.get $reservoir)))
    (i32.store (i32.sub (local.get $out) (i32.const 4)) (local.get $pending))
    (i32.sub (local.get $output) (local.get $out)))
  (func $weighted
    (export "weighted")
    (param $p i32)
    (param $width i32)
    (param $height i32)
    (param $offset i32)
    (param $out i32)
    (param $properties i32)
    (param $contexts i32)
    (param $map i32)
    (param $bucket i32)
    (param $div i32)
    (param $weights i32)
    (param $state i32)
    (local $wshift i32)
    (local $wsum i32)
    (local $stride i32)
    (local $row i32)
    (local $x i32)
    (local $y i32)
    (local $cur i32)
    (local $prev i32)
    (local $n i32)
    (local $ne i32)
    (local $nw i32)
    (local $left i32)
    (local $top i32)
    (local $right i32)
    (local $N i32)
    (local $W i32)
    (local $NE i32)
    (local $teW i32)
    (local $teN i32)
    (local $teNW i32)
    (local $teNE i32)
    (local $most i32)
    (local $sumWN i32)
    (local $p0 i32)
    (local $p1 i32)
    (local $p2 i32)
    (local $p3 i32)
    (local $w0 i32)
    (local $w1 i32)
    (local $w2 i32)
    (local $w3 i32)
    (local $shift i32)
    (local $sum i32)
    (local $pred i32)
    (local $value i32)
    (local $v i32)
    (local $e0 i32)
    (local $e1 i32)
    (local $e2 i32)
    (local $e3 i32)
    (local $errors0 i32)
    (local $errors1 i32)
    (local $errors2 i32)
    (local $errors3 i32)
    (local $error i32)
    (local $at i32)
    (local.set $stride (i32.shl (i32.add (local.get $width) (i32.const 2)) (i32.const 2)))
    (local.set $row (i32.shl (local.get $width) (i32.const 2)))
    (local.set $errors0 (local.get $state))
    (local.set $errors1 (i32.add (local.get $state) (i32.mul (local.get $stride) (i32.const 2))))
    (local.set $errors2 (i32.add (local.get $state) (i32.mul (local.get $stride) (i32.const 4))))
    (local.set $errors3 (i32.add (local.get $state) (i32.mul (local.get $stride) (i32.const 6))))
    (local.set $error (i32.add (local.get $state) (i32.mul (local.get $stride) (i32.const 8))))
    (loop $ys
      (local.set $cur (select (i32.const 0) (local.get $stride) (i32.and (local.get $y) (i32.const 1))))
      (local.set $prev (i32.sub (local.get $stride) (local.get $cur)))
      (local.set $x (i32.const 0))
      (loop $xs
        (local.set $left
          (if
            (result i32)
            (local.get $x)
            (then (i32.load (i32.sub (local.get $p) (i32.const 4))))
            (else
              (if
                (result i32)
                (local.get $y)
                (then (i32.load (i32.sub (local.get $p) (local.get $row))))
                (else (i32.const 0))))))
        (local.set $top
          (if
            (result i32)
            (local.get $y)
            (then (i32.load (i32.sub (local.get $p) (local.get $row))))
            (else (local.get $left))))
        (local.set $right
          (if
            (result i32)
            (i32.and
              (i32.lt_u (i32.add (local.get $x) (i32.const 1)) (local.get $width))
              (i32.ne (local.get $y) (i32.const 0)))
            (then (i32.load (i32.add (i32.sub (local.get $p) (local.get $row)) (i32.const 4))))
            (else (local.get $top))))
        (local.set $n (i32.add (local.get $prev) (i32.shl (local.get $x) (i32.const 2))))
        (local.set $nw (select (i32.sub (local.get $n) (i32.const 4)) (local.get $n) (local.get $x)))
        (local.set $ne
          (select
            (i32.add (local.get $n) (i32.const 4))
            (local.get $n)
            (i32.lt_u (i32.add (local.get $x) (i32.const 1)) (local.get $width))))
        (local.set $wsum
          (i32.add
            (i32.add
              (i32.load (i32.add (local.get $errors0) (local.get $n)))
              (i32.load (i32.add (local.get $errors0) (local.get $ne))))
            (i32.load (i32.add (local.get $errors0) (local.get $nw)))))
        (if
          (i32.lt_u (local.get $wsum) (i32.const 2048))
          (then
            (local.set $w0
              (i32.load
                (i32.add
                  (local.get $weights)
                  (i32.shl (i32.add (local.get $wsum) (i32.const 2048)) (i32.const 2))))))
          (else
            (local.set $wshift
              (select
                (i32.const 0)
                (i32.sub (i32.const 26) (i32.clz (i32.add (local.get $wsum) (i32.const 1))))
                (i32.gt_s
                  (i32.const 0)
                  (i32.sub (i32.const 26) (i32.clz (i32.add (local.get $wsum) (i32.const 1)))))))
            (local.set $w0
              (i32.add
                (i32.const 4)
                (i32.shr_s
                  (i32.mul
                    (i32.const 13)
                    (i32.load
                      (i32.add
                        (local.get $div)
                        (i32.shl (i32.shr_s (local.get $wsum) (local.get $wshift)) (i32.const 2)))))
                  (local.get $wshift))))))
        (local.set $wsum
          (i32.add
            (i32.add
              (i32.load (i32.add (local.get $errors1) (local.get $n)))
              (i32.load (i32.add (local.get $errors1) (local.get $ne))))
            (i32.load (i32.add (local.get $errors1) (local.get $nw)))))
        (if
          (i32.lt_u (local.get $wsum) (i32.const 2048))
          (then
            (local.set $w1
              (i32.load
                (i32.add (local.get $weights) (i32.shl (i32.add (local.get $wsum) (i32.const 0)) (i32.const 2))))))
          (else
            (local.set $wshift
              (select
                (i32.const 0)
                (i32.sub (i32.const 26) (i32.clz (i32.add (local.get $wsum) (i32.const 1))))
                (i32.gt_s
                  (i32.const 0)
                  (i32.sub (i32.const 26) (i32.clz (i32.add (local.get $wsum) (i32.const 1)))))))
            (local.set $w1
              (i32.add
                (i32.const 4)
                (i32.shr_s
                  (i32.mul
                    (i32.const 12)
                    (i32.load
                      (i32.add
                        (local.get $div)
                        (i32.shl (i32.shr_s (local.get $wsum) (local.get $wshift)) (i32.const 2)))))
                  (local.get $wshift))))))
        (local.set $wsum
          (i32.add
            (i32.add
              (i32.load (i32.add (local.get $errors2) (local.get $n)))
              (i32.load (i32.add (local.get $errors2) (local.get $ne))))
            (i32.load (i32.add (local.get $errors2) (local.get $nw)))))
        (if
          (i32.lt_u (local.get $wsum) (i32.const 2048))
          (then
            (local.set $w2
              (i32.load
                (i32.add (local.get $weights) (i32.shl (i32.add (local.get $wsum) (i32.const 0)) (i32.const 2))))))
          (else
            (local.set $wshift
              (select
                (i32.const 0)
                (i32.sub (i32.const 26) (i32.clz (i32.add (local.get $wsum) (i32.const 1))))
                (i32.gt_s
                  (i32.const 0)
                  (i32.sub (i32.const 26) (i32.clz (i32.add (local.get $wsum) (i32.const 1)))))))
            (local.set $w2
              (i32.add
                (i32.const 4)
                (i32.shr_s
                  (i32.mul
                    (i32.const 12)
                    (i32.load
                      (i32.add
                        (local.get $div)
                        (i32.shl (i32.shr_s (local.get $wsum) (local.get $wshift)) (i32.const 2)))))
                  (local.get $wshift))))))
        (local.set $wsum
          (i32.add
            (i32.add
              (i32.load (i32.add (local.get $errors3) (local.get $n)))
              (i32.load (i32.add (local.get $errors3) (local.get $ne))))
            (i32.load (i32.add (local.get $errors3) (local.get $nw)))))
        (if
          (i32.lt_u (local.get $wsum) (i32.const 2048))
          (then
            (local.set $w3
              (i32.load
                (i32.add (local.get $weights) (i32.shl (i32.add (local.get $wsum) (i32.const 0)) (i32.const 2))))))
          (else
            (local.set $wshift
              (select
                (i32.const 0)
                (i32.sub (i32.const 26) (i32.clz (i32.add (local.get $wsum) (i32.const 1))))
                (i32.gt_s
                  (i32.const 0)
                  (i32.sub (i32.const 26) (i32.clz (i32.add (local.get $wsum) (i32.const 1)))))))
            (local.set $w3
              (i32.add
                (i32.const 4)
                (i32.shr_s
                  (i32.mul
                    (i32.const 12)
                    (i32.load
                      (i32.add
                        (local.get $div)
                        (i32.shl (i32.shr_s (local.get $wsum) (local.get $wshift)) (i32.const 2)))))
                  (local.get $wshift))))))
        (local.set $N (i32.shl (local.get $top) (i32.const 3)))
        (local.set $W (i32.shl (local.get $left) (i32.const 3)))
        (local.set $NE (i32.shl (local.get $right) (i32.const 3)))
        (local.set $teW
          (if
            (result i32)
            (local.get $x)
            (then
              (i32.load
                (i32.sub
                  (i32.add (i32.add (local.get $error) (local.get $cur)) (i32.shl (local.get $x) (i32.const 2)))
                  (i32.const 4))))
            (else (i32.const 0))))
        (local.set $teN (i32.load (i32.add (local.get $error) (local.get $n))))
        (local.set $teNW (i32.load (i32.add (local.get $error) (local.get $nw))))
        (local.set $teNE (i32.load (i32.add (local.get $error) (local.get $ne))))
        (local.set $most (local.get $teW))
        (if
          (i32.gt_s
            (i32.sub
              (i32.xor (local.get $teN) (i32.shr_s (local.get $teN) (i32.const 31)))
              (i32.shr_s (local.get $teN) (i32.const 31)))
            (i32.sub
              (i32.xor (local.get $most) (i32.shr_s (local.get $most) (i32.const 31)))
              (i32.shr_s (local.get $most) (i32.const 31))))
          (then (local.set $most (local.get $teN))))
        (if
          (i32.gt_s
            (i32.sub
              (i32.xor (local.get $teNW) (i32.shr_s (local.get $teNW) (i32.const 31)))
              (i32.shr_s (local.get $teNW) (i32.const 31)))
            (i32.sub
              (i32.xor (local.get $most) (i32.shr_s (local.get $most) (i32.const 31)))
              (i32.shr_s (local.get $most) (i32.const 31))))
          (then (local.set $most (local.get $teNW))))
        (if
          (i32.gt_s
            (i32.sub
              (i32.xor (local.get $teNE) (i32.shr_s (local.get $teNE) (i32.const 31)))
              (i32.shr_s (local.get $teNE) (i32.const 31)))
            (i32.sub
              (i32.xor (local.get $most) (i32.shr_s (local.get $most) (i32.const 31)))
              (i32.shr_s (local.get $most) (i32.const 31))))
          (then (local.set $most (local.get $teNE))))
        (i32.store (local.get $properties) (local.get $most))
        (local.set $at
          (i32.add
            (local.get $bucket)
            (i32.shl
              (i32.add
                (select
                  (i32.const 501)
                  (select (i32.const -501) (local.get $most) (i32.gt_s (i32.const -501) (local.get $most)))
                  (i32.lt_s
                    (i32.const 501)
                    (select (i32.const -501) (local.get $most) (i32.gt_s (i32.const -501) (local.get $most)))))
                (i32.const 501))
              (i32.const 2))))
        (i32.store
          (local.get $contexts)
          (i32.load (i32.add (local.get $map) (i32.shl (i32.load (local.get $at)) (i32.const 2)))))
        (local.set $sumWN (i32.add (local.get $teW) (local.get $teN)))
        (local.set $p0 (i32.sub (i32.add (local.get $W) (local.get $NE)) (local.get $N)))
        (local.set $p1
          (i32.sub
            (local.get $N)
            (i32.shr_s (i32.mul (i32.add (local.get $sumWN) (local.get $teNE)) (i32.const 16)) (i32.const 5))))
        (local.set $p2
          (i32.sub
            (local.get $W)
            (i32.shr_s (i32.mul (i32.add (local.get $sumWN) (local.get $teNW)) (i32.const 10)) (i32.const 5))))
        (local.set $p3
          (i32.sub
            (local.get $N)
            (i32.shr_s
              (i32.mul (i32.add (i32.add (local.get $teNW) (local.get $teN)) (local.get $teNE)) (i32.const 7))
              (i32.const 5))))
        (local.set $shift
          (i32.sub
            (i32.const 27)
            (i32.clz
              (i32.add (i32.add (local.get $w0) (local.get $w1)) (i32.add (local.get $w2) (local.get $w3))))))
        (local.set $w0 (i32.shr_s (local.get $w0) (local.get $shift)))
        (local.set $w1 (i32.shr_s (local.get $w1) (local.get $shift)))
        (local.set $w2 (i32.shr_s (local.get $w2) (local.get $shift)))
        (local.set $w3 (i32.shr_s (local.get $w3) (local.get $shift)))
        (local.set $sum
          (i32.add (i32.add (local.get $w0) (local.get $w1)) (i32.add (local.get $w2) (local.get $w3))))
        (local.set $pred
          (i32.wrap_i64
            (i64.shr_s
              (i64.mul
                (i64.add
                  (i64.extend_i32_s (i32.sub (i32.shr_s (local.get $sum) (i32.const 1)) (i32.const 1)))
                  (i64.add
                    (i64.add
                      (i64.mul (i64.extend_i32_s (local.get $p0)) (i64.extend_i32_s (local.get $w0)))
                      (i64.mul (i64.extend_i32_s (local.get $p1)) (i64.extend_i32_s (local.get $w1))))
                    (i64.add
                      (i64.mul (i64.extend_i32_s (local.get $p2)) (i64.extend_i32_s (local.get $w2)))
                      (i64.mul (i64.extend_i32_s (local.get $p3)) (i64.extend_i32_s (local.get $w3))))))
                (i64.extend_i32_s
                  (i32.load
                    (i32.add (local.get $div) (i32.shl (i32.sub (local.get $sum) (i32.const 1)) (i32.const 2))))))
              (i64.const 24))))
        (if
          (i32.le_s
            (i32.or (i32.xor (local.get $teN) (local.get $teW)) (i32.xor (local.get $teN) (local.get $teNW)))
            (i32.const 0))
          (then
            (local.set $pred
              (select
                (select
                  (local.get $W)
                  (select (local.get $NE) (local.get $N) (i32.lt_s (local.get $NE) (local.get $N)))
                  (i32.lt_s
                    (local.get $W)
                    (select (local.get $NE) (local.get $N) (i32.lt_s (local.get $NE) (local.get $N)))))
                (select
                  (local.get $pred)
                  (select
                    (local.get $W)
                    (select (local.get $NE) (local.get $N) (i32.gt_s (local.get $NE) (local.get $N)))
                    (i32.gt_s
                      (local.get $W)
                      (select (local.get $NE) (local.get $N) (i32.gt_s (local.get $NE) (local.get $N)))))
                  (i32.lt_s
                    (local.get $pred)
                    (select
                      (local.get $W)
                      (select (local.get $NE) (local.get $N) (i32.gt_s (local.get $NE) (local.get $N)))
                      (i32.gt_s
                        (local.get $W)
                        (select (local.get $NE) (local.get $N) (i32.gt_s (local.get $NE) (local.get $N)))))))
                (i32.gt_s
                  (select
                    (local.get $W)
                    (select (local.get $NE) (local.get $N) (i32.lt_s (local.get $NE) (local.get $N)))
                    (i32.lt_s
                      (local.get $W)
                      (select (local.get $NE) (local.get $N) (i32.lt_s (local.get $NE) (local.get $N)))))
                  (select
                    (local.get $pred)
                    (select
                      (local.get $W)
                      (select (local.get $NE) (local.get $N) (i32.gt_s (local.get $NE) (local.get $N)))
                      (i32.gt_s
                        (local.get $W)
                        (select (local.get $NE) (local.get $N) (i32.gt_s (local.get $NE) (local.get $N)))))
                    (i32.lt_s
                      (local.get $pred)
                      (select
                        (local.get $W)
                        (select (local.get $NE) (local.get $N) (i32.gt_s (local.get $NE) (local.get $N)))
                        (i32.gt_s
                          (local.get $W)
                          (select (local.get $NE) (local.get $N) (i32.gt_s (local.get $NE) (local.get $N))))))))))))
        (local.set $value (i32.load (local.get $p)))
        (i32.store
          (local.get $out)
          (i32.xor
            (i32.shl
              (i32.sub
                (i32.sub (local.get $value) (i32.shr_s (i32.add (local.get $pred) (i32.const 3)) (i32.const 3)))
                (local.get $offset))
              (i32.const 1))
            (i32.shr_s
              (i32.sub
                (i32.sub (local.get $value) (i32.shr_s (i32.add (local.get $pred) (i32.const 3)) (i32.const 3)))
                (local.get $offset))
              (i32.const 31))))
        (local.set $v (i32.shl (local.get $value) (i32.const 3)))
        (local.set $at (i32.add (local.get $cur) (i32.shl (local.get $x) (i32.const 2))))
        (i32.store (i32.add (local.get $error) (local.get $at)) (i32.sub (local.get $pred) (local.get $v)))
        (local.set $e0
          (i32.shr_s
            (i32.add
              (i32.sub
                (i32.xor
                  (i32.sub (local.get $p0) (local.get $v))
                  (i32.shr_s (i32.sub (local.get $p0) (local.get $v)) (i32.const 31)))
                (i32.shr_s (i32.sub (local.get $p0) (local.get $v)) (i32.const 31)))
              (i32.const 3))
            (i32.const 3)))
        (i32.store (i32.add (local.get $errors0) (local.get $at)) (local.get $e0))
        (i32.store
          (i32.add (i32.add (local.get $errors0) (local.get $n)) (i32.const 4))
          (i32.add
            (i32.load (i32.add (i32.add (local.get $errors0) (local.get $n)) (i32.const 4)))
            (local.get $e0)))
        (local.set $e1
          (i32.shr_s
            (i32.add
              (i32.sub
                (i32.xor
                  (i32.sub (local.get $p1) (local.get $v))
                  (i32.shr_s (i32.sub (local.get $p1) (local.get $v)) (i32.const 31)))
                (i32.shr_s (i32.sub (local.get $p1) (local.get $v)) (i32.const 31)))
              (i32.const 3))
            (i32.const 3)))
        (i32.store (i32.add (local.get $errors1) (local.get $at)) (local.get $e1))
        (i32.store
          (i32.add (i32.add (local.get $errors1) (local.get $n)) (i32.const 4))
          (i32.add
            (i32.load (i32.add (i32.add (local.get $errors1) (local.get $n)) (i32.const 4)))
            (local.get $e1)))
        (local.set $e2
          (i32.shr_s
            (i32.add
              (i32.sub
                (i32.xor
                  (i32.sub (local.get $p2) (local.get $v))
                  (i32.shr_s (i32.sub (local.get $p2) (local.get $v)) (i32.const 31)))
                (i32.shr_s (i32.sub (local.get $p2) (local.get $v)) (i32.const 31)))
              (i32.const 3))
            (i32.const 3)))
        (i32.store (i32.add (local.get $errors2) (local.get $at)) (local.get $e2))
        (i32.store
          (i32.add (i32.add (local.get $errors2) (local.get $n)) (i32.const 4))
          (i32.add
            (i32.load (i32.add (i32.add (local.get $errors2) (local.get $n)) (i32.const 4)))
            (local.get $e2)))
        (local.set $e3
          (i32.shr_s
            (i32.add
              (i32.sub
                (i32.xor
                  (i32.sub (local.get $p3) (local.get $v))
                  (i32.shr_s (i32.sub (local.get $p3) (local.get $v)) (i32.const 31)))
                (i32.shr_s (i32.sub (local.get $p3) (local.get $v)) (i32.const 31)))
              (i32.const 3))
            (i32.const 3)))
        (i32.store (i32.add (local.get $errors3) (local.get $at)) (local.get $e3))
        (i32.store
          (i32.add (i32.add (local.get $errors3) (local.get $n)) (i32.const 4))
          (i32.add
            (i32.load (i32.add (i32.add (local.get $errors3) (local.get $n)) (i32.const 4)))
            (local.get $e3)))
        (local.set $p (i32.add (local.get $p) (i32.const 4)))
        (local.set $out (i32.add (local.get $out) (i32.const 4)))
        (local.set $properties (i32.add (local.get $properties) (i32.const 4)))
        (local.set $contexts (i32.add (local.get $contexts) (i32.const 4)))
        (local.set $x (i32.add (local.get $x) (i32.const 1)))
        (br_if $xs (i32.lt_u (local.get $x) (local.get $width))))
      (local.set $y (i32.add (local.get $y) (i32.const 1)))
      (br_if $ys (i32.lt_u (local.get $y) (local.get $height)))))





  (func $dcWpPass1
    (export "dcWpPass1")
    (param $srcAt i32)
    (param $dstAt i32)
    (param $stride i32)
    (param $rows i32)
    (param $inv f64)
    (param $recipAt i32)
    (param $scratchAt i32)
    (param $countsAt i32)
    (param $totsAt i32)
    (result i32)
    (local $n i32) (local $i i32) (local $gy0 i32) (local $gx0 i32) (local $gh i32) (local $gw i32)
    (local $span i32) (local $pairBytes i32) (local $errBuf i32) (local $pe0 i32) (local $pe1 i32) (local $pe2 i32) (local $pe3 i32)
    (local $y i32) (local $x i32) (local $curRow i32) (local $prevRow i32) (local $rowPos i32)
    (local $pos i32) (local $posN i32) (local $posNE i32) (local $posNW i32)
    (local $esum i32) (local $sh i32) (local $w0 i32) (local $w1 i32) (local $w2 i32) (local $w3 i32) (local $wsum i32)
    (local $left i32) (local $top i32) (local $tr i32) (local $N i32) (local $W i32) (local $NE i32)
    (local $teW i32) (local $teN i32) (local $teNW i32) (local $teNE i32) (local $sumWN i32)
    (local $p0 i32) (local $p1 i32) (local $p2 i32) (local $p3 i32) (local $pred i32) (local $mn i32) (local $mx i32)
    (local $qv i32) (local $v8 i32) (local $u i32) (local $sym i32) (local $ctx i32) (local $ae i32) (local $at i32)
    (local $e0 i32) (local $e1 i32) (local $e2 i32) (local $e3 i32)
    (local $scaled f64)
    (local.set $n (i32.mul (local.get $stride) (local.get $rows)))
    (local.set $i (i32.const 0))
    (loop $initQ
      (local.set $scaled (f64.mul (f64.load (i32.add (local.get $srcAt) (i32.shl (local.get $i) (i32.const 3)))) (local.get $inv)))
      (if (i32.eqz (f64.le (f64.abs (local.get $scaled)) (f64.const 31500.0)))
        (then (return (i32.const 0))))
      (i32.store16
        (i32.add (local.get $dstAt) (i32.shl (local.get $i) (i32.const 1)))
        (i32.trunc_sat_f64_s (f64.floor (f64.add (local.get $scaled) (f64.const 0.5)))))
      (local.set $i (i32.add (local.get $i) (i32.const 1)))
      (br_if $initQ (i32.lt_u (local.get $i) (local.get $n))))
    (memory.fill (local.get $countsAt) (i32.const 0) (i32.const 2048))
    (memory.fill (local.get $totsAt) (i32.const 0) (i32.const 32))
    (local.set $gy0 (i32.const 0))
    (loop $gys
      (local.set $gh (i32.sub (local.get $rows) (local.get $gy0)))
      (if (i32.gt_u (local.get $gh) (i32.const 256)) (then (local.set $gh (i32.const 256))))
      (local.set $gx0 (i32.const 0))
      (loop $gxs
        (local.set $gw (i32.sub (local.get $stride) (local.get $gx0)))
        (if (i32.gt_u (local.get $gw) (i32.const 256)) (then (local.set $gw (i32.const 256))))
        (local.set $span (i32.add (local.get $gw) (i32.const 2)))
        (local.set $pairBytes (i32.shl (local.get $span) (i32.const 3)))
        (local.set $errBuf (local.get $scratchAt))
        (local.set $pe0 (i32.add (local.get $errBuf) (local.get $pairBytes)))
        (local.set $pe1 (i32.add (local.get $pe0) (local.get $pairBytes)))
        (local.set $pe2 (i32.add (local.get $pe1) (local.get $pairBytes)))
        (local.set $pe3 (i32.add (local.get $pe2) (local.get $pairBytes)))
        (memory.fill (local.get $scratchAt) (i32.const 0) (i32.mul (local.get $pairBytes) (i32.const 5)))
        (local.set $y (i32.const 0))
        (loop $ys
          (local.set $curRow (select (i32.const 0) (local.get $span) (i32.and (local.get $y) (i32.const 1))))
          (local.set $prevRow (i32.sub (local.get $span) (local.get $curRow)))
          (local.set $rowPos (i32.add (i32.mul (i32.add (local.get $gy0) (local.get $y)) (local.get $stride)) (local.get $gx0)))
          (local.set $x (i32.const 0))
          (loop $xs
            (local.set $pos (i32.add (local.get $rowPos) (local.get $x)))
            (local.set $posN (i32.shl (i32.add (local.get $prevRow) (local.get $x)) (i32.const 2)))
            (local.set $posNE (select (i32.add (local.get $posN) (i32.const 4)) (local.get $posN) (i32.lt_u (i32.add (local.get $x) (i32.const 1)) (local.get $gw))))
            (local.set $posNW (select (i32.sub (local.get $posN) (i32.const 4)) (local.get $posN) (local.get $x)))
            (local.set $esum (i32.add (i32.add (i32.load (i32.add (local.get $pe0) (local.get $posN))) (i32.load (i32.add (local.get $pe0) (local.get $posNE)))) (i32.load (i32.add (local.get $pe0) (local.get $posNW)))))
            (local.set $sh (i32.sub (i32.const 26) (i32.clz (i32.or (i32.add (local.get $esum) (i32.const 1)) (i32.const 63)))))
            (local.set $sh (select (local.get $sh) (i32.const 0) (i32.gt_s (local.get $sh) (i32.const 0))))
            (local.set $w0 (i32.add (i32.const 4) (i32.shr_u (i32.mul (i32.const 13) (i32.load (i32.add (local.get $recipAt) (i32.shl (i32.add (i32.shr_u (local.get $esum) (local.get $sh)) (i32.const 1)) (i32.const 2))))) (local.get $sh))))
            (local.set $esum (i32.add (i32.add (i32.load (i32.add (local.get $pe1) (local.get $posN))) (i32.load (i32.add (local.get $pe1) (local.get $posNE)))) (i32.load (i32.add (local.get $pe1) (local.get $posNW)))))
            (local.set $sh (i32.sub (i32.const 26) (i32.clz (i32.or (i32.add (local.get $esum) (i32.const 1)) (i32.const 63)))))
            (local.set $sh (select (local.get $sh) (i32.const 0) (i32.gt_s (local.get $sh) (i32.const 0))))
            (local.set $w1 (i32.add (i32.const 4) (i32.shr_u (i32.mul (i32.const 12) (i32.load (i32.add (local.get $recipAt) (i32.shl (i32.add (i32.shr_u (local.get $esum) (local.get $sh)) (i32.const 1)) (i32.const 2))))) (local.get $sh))))
            (local.set $esum (i32.add (i32.add (i32.load (i32.add (local.get $pe2) (local.get $posN))) (i32.load (i32.add (local.get $pe2) (local.get $posNE)))) (i32.load (i32.add (local.get $pe2) (local.get $posNW)))))
            (local.set $sh (i32.sub (i32.const 26) (i32.clz (i32.or (i32.add (local.get $esum) (i32.const 1)) (i32.const 63)))))
            (local.set $sh (select (local.get $sh) (i32.const 0) (i32.gt_s (local.get $sh) (i32.const 0))))
            (local.set $w2 (i32.add (i32.const 4) (i32.shr_u (i32.mul (i32.const 12) (i32.load (i32.add (local.get $recipAt) (i32.shl (i32.add (i32.shr_u (local.get $esum) (local.get $sh)) (i32.const 1)) (i32.const 2))))) (local.get $sh))))
            (local.set $esum (i32.add (i32.add (i32.load (i32.add (local.get $pe3) (local.get $posN))) (i32.load (i32.add (local.get $pe3) (local.get $posNE)))) (i32.load (i32.add (local.get $pe3) (local.get $posNW)))))
            (local.set $sh (i32.sub (i32.const 26) (i32.clz (i32.or (i32.add (local.get $esum) (i32.const 1)) (i32.const 63)))))
            (local.set $sh (select (local.get $sh) (i32.const 0) (i32.gt_s (local.get $sh) (i32.const 0))))
            (local.set $w3 (i32.add (i32.const 4) (i32.shr_u (i32.mul (i32.const 12) (i32.load (i32.add (local.get $recipAt) (i32.shl (i32.add (i32.shr_u (local.get $esum) (local.get $sh)) (i32.const 1)) (i32.const 2))))) (local.get $sh))))
            (local.set $wsum (i32.add (i32.add (local.get $w0) (local.get $w1)) (i32.add (local.get $w2) (local.get $w3))))
            (local.set $sh (i32.sub (i32.sub (i32.const 31) (i32.clz (local.get $wsum))) (i32.const 4)))
            (local.set $w0 (i32.shr_u (local.get $w0) (local.get $sh)))
            (local.set $w1 (i32.shr_u (local.get $w1) (local.get $sh)))
            (local.set $w2 (i32.shr_u (local.get $w2) (local.get $sh)))
            (local.set $w3 (i32.shr_u (local.get $w3) (local.get $sh)))
            (local.set $wsum (i32.add (i32.add (local.get $w0) (local.get $w1)) (i32.add (local.get $w2) (local.get $w3))))
            (local.set $left
              (if (result i32) (local.get $x)
                (then (i32.load16_s (i32.add (local.get $dstAt) (i32.shl (i32.sub (local.get $pos) (i32.const 1)) (i32.const 1)))))
                (else
                  (if (result i32) (local.get $y)
                    (then (i32.load16_s (i32.add (local.get $dstAt) (i32.shl (i32.sub (local.get $pos) (local.get $stride)) (i32.const 1)))))
                    (else (i32.const 0))))))
            (local.set $top
              (if (result i32) (local.get $y)
                (then (i32.load16_s (i32.add (local.get $dstAt) (i32.shl (i32.sub (local.get $pos) (local.get $stride)) (i32.const 1)))))
                (else (local.get $left))))
            (local.set $tr
              (if (result i32) (i32.and (i32.lt_u (i32.add (local.get $x) (i32.const 1)) (local.get $gw)) (i32.ne (local.get $y) (i32.const 0)))
                (then (i32.load16_s (i32.add (local.get $dstAt) (i32.shl (i32.sub (i32.add (local.get $pos) (i32.const 1)) (local.get $stride)) (i32.const 1)))))
                (else (local.get $top))))
            (local.set $N (i32.shl (local.get $top) (i32.const 3)))
            (local.set $W (i32.shl (local.get $left) (i32.const 3)))
            (local.set $NE (i32.shl (local.get $tr) (i32.const 3)))
            (local.set $at (i32.shl (i32.add (local.get $curRow) (local.get $x)) (i32.const 2)))
            (local.set $teW (if (result i32) (local.get $x) (then (i32.load (i32.add (local.get $errBuf) (i32.sub (local.get $at) (i32.const 4))))) (else (i32.const 0))))
            (local.set $teN (i32.load (i32.add (local.get $errBuf) (local.get $posN))))
            (local.set $teNW (i32.load (i32.add (local.get $errBuf) (local.get $posNW))))
            (local.set $teNE (i32.load (i32.add (local.get $errBuf) (local.get $posNE))))
            (local.set $sumWN (i32.add (local.get $teN) (local.get $teW)))
            (local.set $p0 (i32.sub (i32.add (local.get $W) (local.get $NE)) (local.get $N)))
            (local.set $p1 (i32.sub (local.get $N) (i32.shr_s (i32.mul (i32.add (local.get $sumWN) (local.get $teNE)) (i32.const 16)) (i32.const 5))))
            (local.set $p2 (i32.sub (local.get $W) (i32.shr_s (i32.mul (i32.add (local.get $sumWN) (local.get $teNW)) (i32.const 10)) (i32.const 5))))
            (local.set $p3 (i32.sub (local.get $N) (i32.shr_s (i32.mul (i32.add (i32.add (local.get $teNW) (local.get $teN)) (local.get $teNE)) (i32.const 7)) (i32.const 5))))
            (local.set $pred
              (i32.wrap_i64
                (i64.shr_s
                  (i64.mul
                    (i64.extend_i32_s
                      (i32.add
                        (i32.sub (i32.shr_s (local.get $wsum) (i32.const 1)) (i32.const 1))
                        (i32.add
                          (i32.add (i32.mul (local.get $p0) (local.get $w0)) (i32.mul (local.get $p1) (local.get $w1)))
                          (i32.add (i32.mul (local.get $p2) (local.get $w2)) (i32.mul (local.get $p3) (local.get $w3))))))
                    (i64.extend_i32_u (i32.load (i32.add (local.get $recipAt) (i32.shl (local.get $wsum) (i32.const 2))))))
                  (i64.const 24))))
            (if (i32.le_s (i32.or (i32.xor (local.get $teN) (local.get $teW)) (i32.xor (local.get $teN) (local.get $teNW))) (i32.const 0))
              (then
                (local.set $mx (select (local.get $W) (local.get $NE) (i32.gt_s (local.get $W) (local.get $NE))))
                (local.set $mx (select (local.get $mx) (local.get $N) (i32.gt_s (local.get $mx) (local.get $N))))
                (local.set $mn (select (local.get $W) (local.get $NE) (i32.lt_s (local.get $W) (local.get $NE))))
                (local.set $mn (select (local.get $mn) (local.get $N) (i32.lt_s (local.get $mn) (local.get $N))))
                (if (i32.lt_s (local.get $pred) (local.get $mn))
                  (then (local.set $pred (local.get $mn)))
                  (else (if (i32.gt_s (local.get $pred) (local.get $mx)) (then (local.set $pred (local.get $mx))))))))
            (local.set $qv (i32.load16_s (i32.add (local.get $dstAt) (i32.shl (local.get $pos) (i32.const 1)))))
            (local.set $u (i32.sub (local.get $qv) (i32.shr_s (i32.add (local.get $pred) (i32.const 3)) (i32.const 3))))
            (local.set $u (i32.xor (i32.shl (local.get $u) (i32.const 1)) (i32.shr_s (local.get $u) (i32.const 31))))
            (if (i32.lt_u (local.get $u) (i32.const 16))
              (then (local.set $sym (local.get $u)))
              (else
                (local.set $sh (i32.sub (i32.const 31) (i32.clz (local.get $u))))
                (local.set $sym (i32.add (i32.const 16) (i32.add (i32.shl (i32.sub (local.get $sh) (i32.const 4)) (i32.const 1)) (i32.and (i32.shr_u (local.get $u) (i32.sub (local.get $sh) (i32.const 1))) (i32.const 1)))))
                (if (i32.gt_u (local.get $sym) (i32.const 63)) (then (local.set $sym (i32.const 63))))))
            (local.set $ae
              (i32.add
                (i32.add
                  (select (i32.sub (i32.const 0) (local.get $teW)) (local.get $teW) (i32.lt_s (local.get $teW) (i32.const 0)))
                  (select (i32.sub (i32.const 0) (local.get $teN)) (local.get $teN) (i32.lt_s (local.get $teN) (i32.const 0))))
                (select (i32.sub (i32.const 0) (local.get $teNW)) (local.get $teNW) (i32.lt_s (local.get $teNW) (i32.const 0)))))
            (local.set $ctx
              (if (result i32) (i32.eqz (local.get $ae))
                (then (select (i32.const 0) (i32.const 1) (i32.and (i32.eq (local.get $left) (local.get $top)) (i32.eq (local.get $top) (local.get $tr)))))
                (else (if (result i32) (i32.le_s (local.get $ae) (i32.const 8)) (then (i32.const 2))
                  (else (if (result i32) (i32.le_s (local.get $ae) (i32.const 24)) (then (i32.const 3))
                    (else (if (result i32) (i32.le_s (local.get $ae) (i32.const 64)) (then (i32.const 4))
                      (else (if (result i32) (i32.le_s (local.get $ae) (i32.const 160)) (then (i32.const 5))
                        (else (select (i32.const 6) (i32.const 7) (i32.le_s (local.get $ae) (i32.const 400))))))))))))))
            (local.set $sh (i32.add (local.get $countsAt) (i32.shl (i32.add (i32.shl (local.get $ctx) (i32.const 6)) (local.get $sym)) (i32.const 2))))
            (i32.store (local.get $sh) (i32.add (i32.load (local.get $sh)) (i32.const 1)))
            (local.set $sh (i32.add (local.get $totsAt) (i32.shl (local.get $ctx) (i32.const 2))))
            (i32.store (local.get $sh) (i32.add (i32.load (local.get $sh)) (i32.const 1)))
            (local.set $v8 (i32.shl (local.get $qv) (i32.const 3)))
            (i32.store (i32.add (local.get $errBuf) (local.get $at)) (i32.sub (local.get $pred) (local.get $v8)))
            (local.set $e0 (i32.sub (local.get $p0) (local.get $v8)))
            (local.set $e0 (i32.shr_u (i32.add (select (i32.sub (i32.const 0) (local.get $e0)) (local.get $e0) (i32.lt_s (local.get $e0) (i32.const 0))) (i32.const 3)) (i32.const 3)))
            (local.set $e1 (i32.sub (local.get $p1) (local.get $v8)))
            (local.set $e1 (i32.shr_u (i32.add (select (i32.sub (i32.const 0) (local.get $e1)) (local.get $e1) (i32.lt_s (local.get $e1) (i32.const 0))) (i32.const 3)) (i32.const 3)))
            (local.set $e2 (i32.sub (local.get $p2) (local.get $v8)))
            (local.set $e2 (i32.shr_u (i32.add (select (i32.sub (i32.const 0) (local.get $e2)) (local.get $e2) (i32.lt_s (local.get $e2) (i32.const 0))) (i32.const 3)) (i32.const 3)))
            (local.set $e3 (i32.sub (local.get $p3) (local.get $v8)))
            (local.set $e3 (i32.shr_u (i32.add (select (i32.sub (i32.const 0) (local.get $e3)) (local.get $e3) (i32.lt_s (local.get $e3) (i32.const 0))) (i32.const 3)) (i32.const 3)))
            (i32.store (i32.add (local.get $pe0) (local.get $at)) (local.get $e0))
            (i32.store (i32.add (local.get $pe0) (i32.add (local.get $posN) (i32.const 4))) (i32.add (i32.load (i32.add (local.get $pe0) (i32.add (local.get $posN) (i32.const 4)))) (local.get $e0)))
            (i32.store (i32.add (local.get $pe1) (local.get $at)) (local.get $e1))
            (i32.store (i32.add (local.get $pe1) (i32.add (local.get $posN) (i32.const 4))) (i32.add (i32.load (i32.add (local.get $pe1) (i32.add (local.get $posN) (i32.const 4)))) (local.get $e1)))
            (i32.store (i32.add (local.get $pe2) (local.get $at)) (local.get $e2))
            (i32.store (i32.add (local.get $pe2) (i32.add (local.get $posN) (i32.const 4))) (i32.add (i32.load (i32.add (local.get $pe2) (i32.add (local.get $posN) (i32.const 4)))) (local.get $e2)))
            (i32.store (i32.add (local.get $pe3) (local.get $at)) (local.get $e3))
            (i32.store (i32.add (local.get $pe3) (i32.add (local.get $posN) (i32.const 4))) (i32.add (i32.load (i32.add (local.get $pe3) (i32.add (local.get $posN) (i32.const 4)))) (local.get $e3)))
            (local.set $x (i32.add (local.get $x) (i32.const 1)))
            (br_if $xs (i32.lt_u (local.get $x) (local.get $gw))))
          (local.set $y (i32.add (local.get $y) (i32.const 1)))
          (br_if $ys (i32.lt_u (local.get $y) (local.get $gh))))
        (local.set $gx0 (i32.add (local.get $gx0) (i32.const 256)))
        (br_if $gxs (i32.lt_u (local.get $gx0) (local.get $stride))))
      (local.set $gy0 (i32.add (local.get $gy0) (i32.const 256)))
      (br_if $gys (i32.lt_u (local.get $gy0) (local.get $rows))))
    (i32.const 1))

  (func $dcWpViterbi
    (export "dcWpViterbi")
    (param $srcAt i32)
    (param $dstAt i32)
    (param $stride i32)
    (param $rows i32)
    (param $inv f64)
    (param $lam f64)
    (param $recipAt i32)
    (param $costsAt i32)
    (param $scratchAt i32)
    (result i32)
    (local $gy0 i32) (local $gx0 i32) (local $gh i32) (local $gw i32)
    (local $span i32) (local $pairBytes i32) (local $errBuf i32) (local $pe0 i32) (local $pe1 i32) (local $pe2 i32) (local $pe3 i32)
    (local $vitCand i32) (local $vitBack i32) (local $vitTe i32) (local $vitNextTe i32) (local $vitCost i32) (local $vitNextCost i32)
    (local $vitPred i32) (local $vitPr i32) (local $vitCtx i32)
    (local $y i32) (local $x i32) (local $curRow i32) (local $prevRow i32) (local $rowPos i32)
    (local $pos i32) (local $posN i32) (local $posNE i32) (local $posNW i32)
    (local $esum i32) (local $sh i32) (local $w0 i32) (local $w1 i32) (local $w2 i32) (local $w3 i32) (local $wsum i32)
    (local $recip i32) (local $halfW i32) (local $baseQ i32) (local $topVal i32) (local $trVal i32) (local $p3Base i32)
    (local $nPrev i32) (local $s i32) (local $p i32) (local $cand i32) (local $bestB i32) (local $bestTe i32) (local $bestS i32)
    (local $left i32) (local $top i32) (local $tr i32) (local $N i32) (local $W i32) (local $NE i32)
    (local $teW i32) (local $teN i32) (local $teNW i32) (local $teNE i32) (local $sumWN i32)
    (local $p0 i32) (local $p1 i32) (local $p2 i32) (local $p3 i32) (local $pred i32) (local $mn i32) (local $mx i32)
    (local $u i32) (local $sym i32) (local $extra i32) (local $ctx i32) (local $ae i32) (local $at i32) (local $v8 i32) (local $dstVal i32)
    (local $e0 i32) (local $e1 i32) (local $e2 i32) (local $e3 i32) (local $prevDst i32) (local $prevErr i32)
    (local $ideal f64) (local $errD f64) (local $distCost f64) (local $prevCost f64) (local $bestJ f64) (local $j f64)
    (local.set $gy0 (i32.const 0))
    (loop $gys
      (local.set $gh (i32.sub (local.get $rows) (local.get $gy0)))
      (if (i32.gt_u (local.get $gh) (i32.const 256)) (then (local.set $gh (i32.const 256))))
      (local.set $gx0 (i32.const 0))
      (loop $gxs
        (local.set $gw (i32.sub (local.get $stride) (local.get $gx0)))
        (if (i32.gt_u (local.get $gw) (i32.const 256)) (then (local.set $gw (i32.const 256))))
        (local.set $span (i32.add (local.get $gw) (i32.const 2)))
        (local.set $pairBytes (i32.shl (local.get $span) (i32.const 3)))
        (local.set $errBuf (local.get $scratchAt))
        (local.set $pe0 (i32.add (local.get $errBuf) (local.get $pairBytes)))
        (local.set $pe1 (i32.add (local.get $pe0) (local.get $pairBytes)))
        (local.set $pe2 (i32.add (local.get $pe1) (local.get $pairBytes)))
        (local.set $pe3 (i32.add (local.get $pe2) (local.get $pairBytes)))
        (local.set $vitCand (i32.add (local.get $pe3) (local.get $pairBytes)))
        (local.set $vitBack (i32.add (local.get $vitCand) (i32.const 3072)))
        (local.set $vitTe (i32.add (local.get $vitBack) (i32.const 768)))
        (local.set $vitNextTe (i32.add (local.get $vitTe) (i32.const 16)))
        (local.set $vitCost (i32.add (local.get $vitNextTe) (i32.const 16)))
        (local.set $vitNextCost (i32.add (local.get $vitCost) (i32.const 24)))
        (local.set $vitPred (i32.add (local.get $vitNextCost) (i32.const 24)))
        (local.set $vitPr (i32.add (local.get $vitPred) (i32.const 16)))
        (local.set $vitCtx (i32.add (local.get $vitPr) (i32.const 16)))
        (memory.fill (local.get $scratchAt) (i32.const 0) (i32.mul (local.get $pairBytes) (i32.const 5)))
        (local.set $y (i32.const 0))
        (loop $ys
          (local.set $curRow (select (i32.const 0) (local.get $span) (i32.and (local.get $y) (i32.const 1))))
          (local.set $prevRow (i32.sub (local.get $span) (local.get $curRow)))
          (local.set $rowPos (i32.add (i32.mul (i32.add (local.get $gy0) (local.get $y)) (local.get $stride)) (local.get $gx0)))
          (local.set $x (i32.const 0))
          (loop $vx
            (local.set $pos (i32.add (local.get $rowPos) (local.get $x)))
            (local.set $posN (i32.shl (i32.add (local.get $prevRow) (local.get $x)) (i32.const 2)))
            (local.set $posNE (select (i32.add (local.get $posN) (i32.const 4)) (local.get $posN) (i32.lt_u (i32.add (local.get $x) (i32.const 1)) (local.get $gw))))
            (local.set $posNW (select (i32.sub (local.get $posN) (i32.const 4)) (local.get $posN) (local.get $x)))
            (local.set $esum (i32.add (i32.add (i32.load (i32.add (local.get $pe0) (local.get $posN))) (i32.load (i32.add (local.get $pe0) (local.get $posNE)))) (i32.load (i32.add (local.get $pe0) (local.get $posNW)))))
            (local.set $sh (i32.sub (i32.const 26) (i32.clz (i32.or (i32.add (local.get $esum) (i32.const 1)) (i32.const 63)))))
            (local.set $sh (select (local.get $sh) (i32.const 0) (i32.gt_s (local.get $sh) (i32.const 0))))
            (local.set $w0 (i32.add (i32.const 4) (i32.shr_u (i32.mul (i32.const 13) (i32.load (i32.add (local.get $recipAt) (i32.shl (i32.add (i32.shr_u (local.get $esum) (local.get $sh)) (i32.const 1)) (i32.const 2))))) (local.get $sh))))
            (local.set $esum (i32.add (i32.add (i32.load (i32.add (local.get $pe1) (local.get $posN))) (i32.load (i32.add (local.get $pe1) (local.get $posNE)))) (i32.load (i32.add (local.get $pe1) (local.get $posNW)))))
            (local.set $sh (i32.sub (i32.const 26) (i32.clz (i32.or (i32.add (local.get $esum) (i32.const 1)) (i32.const 63)))))
            (local.set $sh (select (local.get $sh) (i32.const 0) (i32.gt_s (local.get $sh) (i32.const 0))))
            (local.set $w1 (i32.add (i32.const 4) (i32.shr_u (i32.mul (i32.const 12) (i32.load (i32.add (local.get $recipAt) (i32.shl (i32.add (i32.shr_u (local.get $esum) (local.get $sh)) (i32.const 1)) (i32.const 2))))) (local.get $sh))))
            (local.set $esum (i32.add (i32.add (i32.load (i32.add (local.get $pe2) (local.get $posN))) (i32.load (i32.add (local.get $pe2) (local.get $posNE)))) (i32.load (i32.add (local.get $pe2) (local.get $posNW)))))
            (local.set $sh (i32.sub (i32.const 26) (i32.clz (i32.or (i32.add (local.get $esum) (i32.const 1)) (i32.const 63)))))
            (local.set $sh (select (local.get $sh) (i32.const 0) (i32.gt_s (local.get $sh) (i32.const 0))))
            (local.set $w2 (i32.add (i32.const 4) (i32.shr_u (i32.mul (i32.const 12) (i32.load (i32.add (local.get $recipAt) (i32.shl (i32.add (i32.shr_u (local.get $esum) (local.get $sh)) (i32.const 1)) (i32.const 2))))) (local.get $sh))))
            (local.set $esum (i32.add (i32.add (i32.load (i32.add (local.get $pe3) (local.get $posN))) (i32.load (i32.add (local.get $pe3) (local.get $posNE)))) (i32.load (i32.add (local.get $pe3) (local.get $posNW)))))
            (local.set $sh (i32.sub (i32.const 26) (i32.clz (i32.or (i32.add (local.get $esum) (i32.const 1)) (i32.const 63)))))
            (local.set $sh (select (local.get $sh) (i32.const 0) (i32.gt_s (local.get $sh) (i32.const 0))))
            (local.set $w3 (i32.add (i32.const 4) (i32.shr_u (i32.mul (i32.const 12) (i32.load (i32.add (local.get $recipAt) (i32.shl (i32.add (i32.shr_u (local.get $esum) (local.get $sh)) (i32.const 1)) (i32.const 2))))) (local.get $sh))))
            (local.set $wsum (i32.add (i32.add (local.get $w0) (local.get $w1)) (i32.add (local.get $w2) (local.get $w3))))
            (local.set $sh (i32.sub (i32.sub (i32.const 31) (i32.clz (local.get $wsum))) (i32.const 4)))
            (local.set $w0 (i32.shr_u (local.get $w0) (local.get $sh)))
            (local.set $w1 (i32.shr_u (local.get $w1) (local.get $sh)))
            (local.set $w2 (i32.shr_u (local.get $w2) (local.get $sh)))
            (local.set $w3 (i32.shr_u (local.get $w3) (local.get $sh)))
            (local.set $wsum (i32.add (i32.add (local.get $w0) (local.get $w1)) (i32.add (local.get $w2) (local.get $w3))))
            (local.set $recip (i32.load (i32.add (local.get $recipAt) (i32.shl (local.get $wsum) (i32.const 2)))))
            (local.set $halfW (i32.sub (i32.shr_s (local.get $wsum) (i32.const 1)) (i32.const 1)))
            (local.set $ideal (f64.mul (f64.load (i32.add (local.get $srcAt) (i32.shl (local.get $pos) (i32.const 3)))) (local.get $inv)))
            (local.set $baseQ (i32.trunc_sat_f64_s (f64.floor (f64.add (local.get $ideal) (f64.const 0.5)))))
            (local.set $teN (i32.load (i32.add (local.get $errBuf) (local.get $posN))))
            (local.set $teNW (i32.load (i32.add (local.get $errBuf) (local.get $posNW))))
            (local.set $teNE (i32.load (i32.add (local.get $errBuf) (local.get $posNE))))
            (local.set $topVal
              (if (result i32) (local.get $y)
                (then (i32.load16_s (i32.add (local.get $dstAt) (i32.shl (i32.sub (local.get $pos) (local.get $stride)) (i32.const 1)))))
                (else (i32.const 0))))
            (local.set $trVal
              (if (result i32) (i32.and (i32.lt_u (i32.add (local.get $x) (i32.const 1)) (local.get $gw)) (i32.ne (local.get $y) (i32.const 0)))
                (then (i32.load16_s (i32.add (local.get $dstAt) (i32.shl (i32.sub (i32.add (local.get $pos) (i32.const 1)) (local.get $stride)) (i32.const 1)))))
                (else (local.get $topVal))))
            (local.set $p3Base (i32.shr_s (i32.mul (i32.add (i32.add (local.get $teNW) (local.get $teN)) (local.get $teNE)) (i32.const 7)) (i32.const 5)))
            (local.set $nPrev (select (i32.const 3) (i32.const 1) (local.get $x)))
            (local.set $p (i32.const 0))
            (loop $vpPre
              (local.set $prevCost
                (if (result f64) (local.get $x)
                  (then (f64.load (i32.add (local.get $vitCost) (i32.shl (local.get $p) (i32.const 3)))))
                  (else (f64.const 0.0))))
              (if (f64.lt (local.get $prevCost) (f64.const inf)) (then
                (local.set $left
                  (if (result i32) (local.get $x)
                    (then (i32.load (i32.add (local.get $vitCand) (i32.shl (i32.add (i32.mul (i32.sub (local.get $x) (i32.const 1)) (i32.const 3)) (local.get $p)) (i32.const 2)))))
                    (else (local.get $topVal))))
                (local.set $top (select (local.get $topVal) (local.get $left) (local.get $y)))
                (local.set $tr (select (local.get $trVal) (local.get $top) (i32.and (i32.lt_u (i32.add (local.get $x) (i32.const 1)) (local.get $gw)) (i32.ne (local.get $y) (i32.const 0)))))
                (local.set $N (i32.shl (local.get $top) (i32.const 3)))
                (local.set $W (i32.shl (local.get $left) (i32.const 3)))
                (local.set $NE (i32.shl (local.get $tr) (i32.const 3)))
                (local.set $teW (if (result i32) (local.get $x) (then (i32.load (i32.add (local.get $vitTe) (i32.shl (local.get $p) (i32.const 2))))) (else (i32.const 0))))
                (local.set $sumWN (i32.add (local.get $teN) (local.get $teW)))
                (local.set $p0 (i32.sub (i32.add (local.get $W) (local.get $NE)) (local.get $N)))
                (local.set $p1 (i32.sub (local.get $N) (i32.shr_s (i32.mul (i32.add (local.get $sumWN) (local.get $teNE)) (i32.const 16)) (i32.const 5))))
                (local.set $p2 (i32.sub (local.get $W) (i32.shr_s (i32.mul (i32.add (local.get $sumWN) (local.get $teNW)) (i32.const 10)) (i32.const 5))))
                (local.set $p3 (i32.sub (local.get $N) (local.get $p3Base)))
                (local.set $pred
                  (i32.wrap_i64
                    (i64.shr_s
                      (i64.mul
                        (i64.extend_i32_s
                          (i32.add
                            (local.get $halfW)
                            (i32.add
                              (i32.add (i32.mul (local.get $p0) (local.get $w0)) (i32.mul (local.get $p1) (local.get $w1)))
                              (i32.add (i32.mul (local.get $p2) (local.get $w2)) (i32.mul (local.get $p3) (local.get $w3))))))
                        (i64.extend_i32_u (local.get $recip)))
                      (i64.const 24))))
                (if (i32.le_s (i32.or (i32.xor (local.get $teN) (local.get $teW)) (i32.xor (local.get $teN) (local.get $teNW))) (i32.const 0))
                  (then
                    (local.set $mx (select (local.get $W) (local.get $NE) (i32.gt_s (local.get $W) (local.get $NE))))
                    (local.set $mx (select (local.get $mx) (local.get $N) (i32.gt_s (local.get $mx) (local.get $N))))
                    (local.set $mn (select (local.get $W) (local.get $NE) (i32.lt_s (local.get $W) (local.get $NE))))
                    (local.set $mn (select (local.get $mn) (local.get $N) (i32.lt_s (local.get $mn) (local.get $N))))
                    (if (i32.lt_s (local.get $pred) (local.get $mn))
                      (then (local.set $pred (local.get $mn)))
                      (else (if (i32.gt_s (local.get $pred) (local.get $mx)) (then (local.set $pred (local.get $mx))))))))
                (local.set $ae
                  (i32.add
                    (i32.add
                      (select (i32.sub (i32.const 0) (local.get $teW)) (local.get $teW) (i32.lt_s (local.get $teW) (i32.const 0)))
                      (select (i32.sub (i32.const 0) (local.get $teN)) (local.get $teN) (i32.lt_s (local.get $teN) (i32.const 0))))
                    (select (i32.sub (i32.const 0) (local.get $teNW)) (local.get $teNW) (i32.lt_s (local.get $teNW) (i32.const 0)))))
                (local.set $ctx
                  (if (result i32) (i32.eqz (local.get $ae))
                    (then (select (i32.const 0) (i32.const 1) (i32.and (i32.eq (local.get $left) (local.get $top)) (i32.eq (local.get $top) (local.get $tr)))))
                    (else (if (result i32) (i32.le_s (local.get $ae) (i32.const 8)) (then (i32.const 2))
                      (else (if (result i32) (i32.le_s (local.get $ae) (i32.const 24)) (then (i32.const 3))
                        (else (if (result i32) (i32.le_s (local.get $ae) (i32.const 64)) (then (i32.const 4))
                          (else (if (result i32) (i32.le_s (local.get $ae) (i32.const 160)) (then (i32.const 5))
                            (else (select (i32.const 6) (i32.const 7) (i32.le_s (local.get $ae) (i32.const 400))))))))))))))
                (local.set $at (i32.shl (local.get $p) (i32.const 2)))
                (i32.store (i32.add (local.get $vitPred) (local.get $at)) (local.get $pred))
                (i32.store (i32.add (local.get $vitPr) (local.get $at)) (i32.shr_s (i32.add (local.get $pred) (i32.const 3)) (i32.const 3)))
                (i32.store (i32.add (local.get $vitCtx) (local.get $at)) (i32.add (local.get $costsAt) (i32.shl (local.get $ctx) (i32.const 9))))))
              (local.set $p (i32.add (local.get $p) (i32.const 1)))
              (br_if $vpPre (i32.lt_u (local.get $p) (local.get $nPrev))))
            (local.set $s (i32.const 0))
            (loop $vs
              (local.set $cand (i32.add (local.get $baseQ) (i32.sub (local.get $s) (i32.const 1))))
              (local.set $at (i32.add (i32.mul (local.get $x) (i32.const 3)) (local.get $s)))
              (i32.store (i32.add (local.get $vitCand) (i32.shl (local.get $at) (i32.const 2))) (local.get $cand))
              (local.set $errD (f64.sub (f64.convert_i32_s (local.get $cand)) (local.get $ideal)))
              (if (i32.or
                    (i32.and (i32.ne (local.get $s) (i32.const 1)) (f64.gt (f64.abs (local.get $errD)) (f64.const 1.0)))
                    (i32.or (i32.lt_s (local.get $cand) (i32.const -32768)) (i32.gt_s (local.get $cand) (i32.const 32767))))
                (then
                  (f64.store (i32.add (local.get $vitNextCost) (i32.shl (local.get $s) (i32.const 3))) (f64.const inf))
                  (i32.store (i32.add (local.get $vitNextTe) (i32.shl (local.get $s) (i32.const 2))) (i32.const 0))
                  (i32.store8 (i32.add (local.get $vitBack) (local.get $at)) (i32.const 1)))
                (else
                  (local.set $distCost (f64.mul (local.get $errD) (local.get $errD)))
                  (local.set $bestJ (f64.const inf))
                  (local.set $bestB (i32.const 1))
                  (local.set $bestTe (i32.const 0))
                  (local.set $p (i32.const 0))
                  (loop $vp
                    (local.set $prevCost
                      (if (result f64) (local.get $x)
                        (then (f64.load (i32.add (local.get $vitCost) (i32.shl (local.get $p) (i32.const 3)))))
                        (else (f64.const 0.0))))
                    (if (f64.lt (local.get $prevCost) (f64.const inf))
                      (then
                        (local.set $v8 (i32.shl (local.get $p) (i32.const 2)))
                        (local.set $u (i32.sub (local.get $cand) (i32.load (i32.add (local.get $vitPr) (local.get $v8)))))
                        (local.set $u (i32.xor (i32.shl (local.get $u) (i32.const 1)) (i32.shr_s (local.get $u) (i32.const 31))))
                        (if (i32.lt_u (local.get $u) (i32.const 16))
                          (then (local.set $sym (local.get $u)) (local.set $extra (i32.const 0)))
                          (else
                            (local.set $sh (i32.sub (i32.const 31) (i32.clz (local.get $u))))
                            (local.set $sym (i32.add (i32.const 16) (i32.add (i32.shl (i32.sub (local.get $sh) (i32.const 4)) (i32.const 1)) (i32.and (i32.shr_u (local.get $u) (i32.sub (local.get $sh) (i32.const 1))) (i32.const 1)))))
                            (if (i32.gt_u (local.get $sym) (i32.const 63)) (then (local.set $sym (i32.const 63))))
                            (local.set $extra (i32.sub (local.get $sh) (i32.const 1)))))
                        (local.set $j
                          (f64.add
                            (f64.add (local.get $prevCost) (local.get $distCost))
                            (f64.mul (local.get $lam)
                              (f64.add
                                (f64.load (i32.add (i32.load (i32.add (local.get $vitCtx) (local.get $v8))) (i32.shl (local.get $sym) (i32.const 3))))
                                (f64.convert_i32_u (local.get $extra))))))
                        (if (f64.lt (local.get $j) (local.get $bestJ))
                          (then
                            (local.set $bestJ (local.get $j))
                            (local.set $bestB (local.get $p))
                            (local.set $bestTe (i32.sub (i32.load (i32.add (local.get $vitPred) (local.get $v8))) (i32.shl (local.get $cand) (i32.const 3))))))))
                    (local.set $p (i32.add (local.get $p) (i32.const 1)))
                    (br_if $vp (i32.lt_u (local.get $p) (local.get $nPrev))))
                  (f64.store (i32.add (local.get $vitNextCost) (i32.shl (local.get $s) (i32.const 3))) (local.get $bestJ))
                  (i32.store (i32.add (local.get $vitNextTe) (i32.shl (local.get $s) (i32.const 2))) (local.get $bestTe))
                  (i32.store8 (i32.add (local.get $vitBack) (local.get $at)) (local.get $bestB))))
              (local.set $s (i32.add (local.get $s) (i32.const 1)))
              (br_if $vs (i32.lt_u (local.get $s) (i32.const 3))))
            (f64.store (local.get $vitCost) (f64.load (local.get $vitNextCost)))
            (f64.store offset=8 (local.get $vitCost) (f64.load offset=8 (local.get $vitNextCost)))
            (f64.store offset=16 (local.get $vitCost) (f64.load offset=16 (local.get $vitNextCost)))
            (i32.store (local.get $vitTe) (i32.load (local.get $vitNextTe)))
            (i32.store offset=4 (local.get $vitTe) (i32.load offset=4 (local.get $vitNextTe)))
            (i32.store offset=8 (local.get $vitTe) (i32.load offset=8 (local.get $vitNextTe)))
            (local.set $x (i32.add (local.get $x) (i32.const 1)))
            (br_if $vx (i32.lt_u (local.get $x) (local.get $gw))))
          (local.set $bestS (i32.const 1))
          (if (f64.lt (f64.load (local.get $vitCost)) (f64.load (i32.add (local.get $vitCost) (i32.shl (local.get $bestS) (i32.const 3)))))
            (then (local.set $bestS (i32.const 0))))
          (if (f64.lt (f64.load offset=16 (local.get $vitCost)) (f64.load (i32.add (local.get $vitCost) (i32.shl (local.get $bestS) (i32.const 3)))))
            (then (local.set $bestS (i32.const 2))))
          (local.set $x (i32.sub (local.get $gw) (i32.const 1)))
          (loop $bt
            (local.set $at (i32.add (i32.mul (local.get $x) (i32.const 3)) (local.get $bestS)))
            (i32.store16
              (i32.add (local.get $dstAt) (i32.shl (i32.add (local.get $rowPos) (local.get $x)) (i32.const 1)))
              (i32.load (i32.add (local.get $vitCand) (i32.shl (local.get $at) (i32.const 2)))))
            (local.set $bestS (i32.load8_u (i32.add (local.get $vitBack) (local.get $at))))
            (local.set $x (i32.sub (local.get $x) (i32.const 1)))
            (br_if $bt (i32.ge_s (local.get $x) (i32.const 0))))
          (local.set $x (i32.const 0)) (local.set $prevDst (i32.const 0)) (local.set $prevErr (i32.const 0))
          (loop $cx
            (local.set $pos (i32.add (local.get $rowPos) (local.get $x)))
            (local.set $posN (i32.shl (i32.add (local.get $prevRow) (local.get $x)) (i32.const 2)))
            (local.set $posNE (select (i32.add (local.get $posN) (i32.const 4)) (local.get $posN) (i32.lt_u (i32.add (local.get $x) (i32.const 1)) (local.get $gw))))
            (local.set $posNW (select (i32.sub (local.get $posN) (i32.const 4)) (local.get $posN) (local.get $x)))
            (local.set $esum (i32.add (i32.add (i32.load (i32.add (local.get $pe0) (local.get $posN))) (i32.load (i32.add (local.get $pe0) (local.get $posNE)))) (i32.load (i32.add (local.get $pe0) (local.get $posNW)))))
            (local.set $sh (i32.sub (i32.const 26) (i32.clz (i32.or (i32.add (local.get $esum) (i32.const 1)) (i32.const 63)))))
            (local.set $sh (select (local.get $sh) (i32.const 0) (i32.gt_s (local.get $sh) (i32.const 0))))
            (local.set $w0 (i32.add (i32.const 4) (i32.shr_u (i32.mul (i32.const 13) (i32.load (i32.add (local.get $recipAt) (i32.shl (i32.add (i32.shr_u (local.get $esum) (local.get $sh)) (i32.const 1)) (i32.const 2))))) (local.get $sh))))
            (local.set $esum (i32.add (i32.add (i32.load (i32.add (local.get $pe1) (local.get $posN))) (i32.load (i32.add (local.get $pe1) (local.get $posNE)))) (i32.load (i32.add (local.get $pe1) (local.get $posNW)))))
            (local.set $sh (i32.sub (i32.const 26) (i32.clz (i32.or (i32.add (local.get $esum) (i32.const 1)) (i32.const 63)))))
            (local.set $sh (select (local.get $sh) (i32.const 0) (i32.gt_s (local.get $sh) (i32.const 0))))
            (local.set $w1 (i32.add (i32.const 4) (i32.shr_u (i32.mul (i32.const 12) (i32.load (i32.add (local.get $recipAt) (i32.shl (i32.add (i32.shr_u (local.get $esum) (local.get $sh)) (i32.const 1)) (i32.const 2))))) (local.get $sh))))
            (local.set $esum (i32.add (i32.add (i32.load (i32.add (local.get $pe2) (local.get $posN))) (i32.load (i32.add (local.get $pe2) (local.get $posNE)))) (i32.load (i32.add (local.get $pe2) (local.get $posNW)))))
            (local.set $sh (i32.sub (i32.const 26) (i32.clz (i32.or (i32.add (local.get $esum) (i32.const 1)) (i32.const 63)))))
            (local.set $sh (select (local.get $sh) (i32.const 0) (i32.gt_s (local.get $sh) (i32.const 0))))
            (local.set $w2 (i32.add (i32.const 4) (i32.shr_u (i32.mul (i32.const 12) (i32.load (i32.add (local.get $recipAt) (i32.shl (i32.add (i32.shr_u (local.get $esum) (local.get $sh)) (i32.const 1)) (i32.const 2))))) (local.get $sh))))
            (local.set $esum (i32.add (i32.add (i32.load (i32.add (local.get $pe3) (local.get $posN))) (i32.load (i32.add (local.get $pe3) (local.get $posNE)))) (i32.load (i32.add (local.get $pe3) (local.get $posNW)))))
            (local.set $sh (i32.sub (i32.const 26) (i32.clz (i32.or (i32.add (local.get $esum) (i32.const 1)) (i32.const 63)))))
            (local.set $sh (select (local.get $sh) (i32.const 0) (i32.gt_s (local.get $sh) (i32.const 0))))
            (local.set $w3 (i32.add (i32.const 4) (i32.shr_u (i32.mul (i32.const 12) (i32.load (i32.add (local.get $recipAt) (i32.shl (i32.add (i32.shr_u (local.get $esum) (local.get $sh)) (i32.const 1)) (i32.const 2))))) (local.get $sh))))
            (local.set $wsum (i32.add (i32.add (local.get $w0) (local.get $w1)) (i32.add (local.get $w2) (local.get $w3))))
            (local.set $sh (i32.sub (i32.sub (i32.const 31) (i32.clz (local.get $wsum))) (i32.const 4)))
            (local.set $w0 (i32.shr_u (local.get $w0) (local.get $sh)))
            (local.set $w1 (i32.shr_u (local.get $w1) (local.get $sh)))
            (local.set $w2 (i32.shr_u (local.get $w2) (local.get $sh)))
            (local.set $w3 (i32.shr_u (local.get $w3) (local.get $sh)))
            (local.set $wsum (i32.add (i32.add (local.get $w0) (local.get $w1)) (i32.add (local.get $w2) (local.get $w3))))
            (local.set $topVal
              (if (result i32) (local.get $y)
                (then (i32.load16_s (i32.add (local.get $dstAt) (i32.shl (i32.sub (local.get $pos) (local.get $stride)) (i32.const 1)))))
                (else (i32.const 0))))
            (local.set $left (select (local.get $prevDst) (local.get $topVal) (local.get $x)))
            (local.set $top (select (local.get $topVal) (local.get $left) (local.get $y)))
            (local.set $tr
              (if (result i32) (i32.and (i32.lt_u (i32.add (local.get $x) (i32.const 1)) (local.get $gw)) (i32.ne (local.get $y) (i32.const 0)))
                (then (i32.load16_s (i32.add (local.get $dstAt) (i32.shl (i32.sub (i32.add (local.get $pos) (i32.const 1)) (local.get $stride)) (i32.const 1)))))
                (else (local.get $top))))
            (local.set $N (i32.shl (local.get $top) (i32.const 3)))
            (local.set $W (i32.shl (local.get $left) (i32.const 3)))
            (local.set $NE (i32.shl (local.get $tr) (i32.const 3)))
            (local.set $at (i32.shl (i32.add (local.get $curRow) (local.get $x)) (i32.const 2)))
            (local.set $teW (local.get $prevErr))
            (local.set $teN (i32.load (i32.add (local.get $errBuf) (local.get $posN))))
            (local.set $teNW (i32.load (i32.add (local.get $errBuf) (local.get $posNW))))
            (local.set $teNE (i32.load (i32.add (local.get $errBuf) (local.get $posNE))))
            (local.set $sumWN (i32.add (local.get $teN) (local.get $teW)))
            (local.set $p0 (i32.sub (i32.add (local.get $W) (local.get $NE)) (local.get $N)))
            (local.set $p1 (i32.sub (local.get $N) (i32.shr_s (i32.mul (i32.add (local.get $sumWN) (local.get $teNE)) (i32.const 16)) (i32.const 5))))
            (local.set $p2 (i32.sub (local.get $W) (i32.shr_s (i32.mul (i32.add (local.get $sumWN) (local.get $teNW)) (i32.const 10)) (i32.const 5))))
            (local.set $p3 (i32.sub (local.get $N) (i32.shr_s (i32.mul (i32.add (i32.add (local.get $teNW) (local.get $teN)) (local.get $teNE)) (i32.const 7)) (i32.const 5))))
            (local.set $pred
              (i32.wrap_i64
                (i64.shr_s
                  (i64.mul
                    (i64.extend_i32_s
                      (i32.add
                        (i32.sub (i32.shr_s (local.get $wsum) (i32.const 1)) (i32.const 1))
                        (i32.add
                          (i32.add (i32.mul (local.get $p0) (local.get $w0)) (i32.mul (local.get $p1) (local.get $w1)))
                          (i32.add (i32.mul (local.get $p2) (local.get $w2)) (i32.mul (local.get $p3) (local.get $w3))))))
                    (i64.extend_i32_u (i32.load (i32.add (local.get $recipAt) (i32.shl (local.get $wsum) (i32.const 2))))))
                  (i64.const 24))))
            (if (i32.le_s (i32.or (i32.xor (local.get $teN) (local.get $teW)) (i32.xor (local.get $teN) (local.get $teNW))) (i32.const 0))
              (then
                (local.set $mx (select (local.get $W) (local.get $NE) (i32.gt_s (local.get $W) (local.get $NE))))
                (local.set $mx (select (local.get $mx) (local.get $N) (i32.gt_s (local.get $mx) (local.get $N))))
                (local.set $mn (select (local.get $W) (local.get $NE) (i32.lt_s (local.get $W) (local.get $NE))))
                (local.set $mn (select (local.get $mn) (local.get $N) (i32.lt_s (local.get $mn) (local.get $N))))
                (if (i32.lt_s (local.get $pred) (local.get $mn))
                  (then (local.set $pred (local.get $mn)))
                  (else (if (i32.gt_s (local.get $pred) (local.get $mx)) (then (local.set $pred (local.get $mx))))))))
            (local.set $dstVal (i32.load16_s (i32.add (local.get $dstAt) (i32.shl (local.get $pos) (i32.const 1)))))
            (local.set $prevDst (local.get $dstVal))
            (local.set $v8 (i32.shl (local.get $dstVal) (i32.const 3)))
            (local.set $prevErr (i32.sub (local.get $pred) (local.get $v8)))
            (i32.store (i32.add (local.get $errBuf) (local.get $at)) (local.get $prevErr))
            (local.set $e0 (i32.sub (local.get $p0) (local.get $v8)))
            (local.set $e0 (i32.shr_u (i32.add (select (i32.sub (i32.const 0) (local.get $e0)) (local.get $e0) (i32.lt_s (local.get $e0) (i32.const 0))) (i32.const 3)) (i32.const 3)))
            (local.set $e1 (i32.sub (local.get $p1) (local.get $v8)))
            (local.set $e1 (i32.shr_u (i32.add (select (i32.sub (i32.const 0) (local.get $e1)) (local.get $e1) (i32.lt_s (local.get $e1) (i32.const 0))) (i32.const 3)) (i32.const 3)))
            (local.set $e2 (i32.sub (local.get $p2) (local.get $v8)))
            (local.set $e2 (i32.shr_u (i32.add (select (i32.sub (i32.const 0) (local.get $e2)) (local.get $e2) (i32.lt_s (local.get $e2) (i32.const 0))) (i32.const 3)) (i32.const 3)))
            (local.set $e3 (i32.sub (local.get $p3) (local.get $v8)))
            (local.set $e3 (i32.shr_u (i32.add (select (i32.sub (i32.const 0) (local.get $e3)) (local.get $e3) (i32.lt_s (local.get $e3) (i32.const 0))) (i32.const 3)) (i32.const 3)))
            (i32.store (i32.add (local.get $pe0) (local.get $at)) (local.get $e0))
            (i32.store (i32.add (local.get $pe0) (i32.add (local.get $posN) (i32.const 4))) (i32.add (i32.load (i32.add (local.get $pe0) (i32.add (local.get $posN) (i32.const 4)))) (local.get $e0)))
            (i32.store (i32.add (local.get $pe1) (local.get $at)) (local.get $e1))
            (i32.store (i32.add (local.get $pe1) (i32.add (local.get $posN) (i32.const 4))) (i32.add (i32.load (i32.add (local.get $pe1) (i32.add (local.get $posN) (i32.const 4)))) (local.get $e1)))
            (i32.store (i32.add (local.get $pe2) (local.get $at)) (local.get $e2))
            (i32.store (i32.add (local.get $pe2) (i32.add (local.get $posN) (i32.const 4))) (i32.add (i32.load (i32.add (local.get $pe2) (i32.add (local.get $posN) (i32.const 4)))) (local.get $e2)))
            (i32.store (i32.add (local.get $pe3) (local.get $at)) (local.get $e3))
            (i32.store (i32.add (local.get $pe3) (i32.add (local.get $posN) (i32.const 4))) (i32.add (i32.load (i32.add (local.get $pe3) (i32.add (local.get $posN) (i32.const 4)))) (local.get $e3)))
            (local.set $x (i32.add (local.get $x) (i32.const 1)))
            (br_if $cx (i32.lt_u (local.get $x) (local.get $gw))))
          (local.set $y (i32.add (local.get $y) (i32.const 1)))
          (br_if $ys (i32.lt_u (local.get $y) (local.get $gh))))
        (local.set $gx0 (i32.add (local.get $gx0) (i32.const 256)))
        (br_if $gxs (i32.lt_u (local.get $gx0) (local.get $stride))))
      (local.set $gy0 (i32.add (local.get $gy0) (i32.const 256)))
      (br_if $gys (i32.lt_u (local.get $gy0) (local.get $rows))))
    (i32.const 1))

  (func $dcPlaneCounts
    (export "dcPlaneCounts")
    (param $planeAt i32) (param $isI16 i32) (param $stride i32) (param $rows i32)
    (param $inv f64) (param $waysAt i32) (param $lightAt i32) (param $share f64)
    (param $qAt i32) (param $countsAt i32)
    (local $x i32) (local $y i32) (local $i i32) (local $rowBase i32) (local $qPrev i32) (local $qCur i32) (local $tmp i32)
    (local $w i32) (local $n i32) (local $l i32) (local $cur i32) (local $hi i32) (local $lo i32) (local $mx i32) (local $mn i32) (local $move i32) (local $p i32) (local $r i32) (local $z i32) (local $bin i32) (local $hasShare i32)
    (local $v f64) (local $fl f64)
    (memory.fill (local.get $countsAt) (i32.const 0) (i32.const 4096))
    (if (i32.or (i32.le_u (local.get $rows) (i32.const 1)) (i32.le_u (local.get $stride) (i32.const 1))) (then (return)))
    (if (local.get $isI16) (then
      (local.set $y (i32.const 1))
      (loop $yi
        (local.set $rowBase (i32.mul (local.get $y) (local.get $stride)))
        (local.set $w (i32.load16_s (i32.add (local.get $planeAt) (i32.shl (local.get $rowBase) (i32.const 1)))))
        (local.set $l (i32.load16_s (i32.add (local.get $planeAt) (i32.shl (i32.sub (local.get $rowBase) (local.get $stride)) (i32.const 1)))))
        (local.set $x (i32.const 1))
        (loop $xi
          (local.set $i (i32.add (local.get $rowBase) (local.get $x)))
          (local.set $cur (i32.load16_s (i32.add (local.get $planeAt) (i32.shl (local.get $i) (i32.const 1)))))
          (local.set $n (i32.load16_s (i32.add (local.get $planeAt) (i32.shl (i32.sub (local.get $i) (local.get $stride)) (i32.const 1)))))
          (local.set $hi (select (local.get $w) (local.get $n) (i32.gt_s (local.get $w) (local.get $n))))
          (local.set $lo (select (local.get $n) (local.get $w) (i32.gt_s (local.get $w) (local.get $n))))
          (local.set $mx (select (local.get $hi) (local.get $l) (i32.gt_s (local.get $hi) (local.get $l))))
          (local.set $mn (select (local.get $lo) (local.get $l) (i32.lt_s (local.get $lo) (local.get $l))))
          (local.set $move (i32.sub (local.get $mx) (local.get $mn)))
          (local.set $p (i32.sub (i32.add (local.get $w) (local.get $n)) (local.get $l)))
          (local.set $p (select (local.get $lo) (local.get $p) (i32.lt_s (local.get $p) (local.get $lo))))
          (local.set $p (select (local.get $hi) (local.get $p) (i32.gt_s (local.get $p) (local.get $hi))))
          (local.set $r (i32.sub (local.get $cur) (local.get $p)))
          (local.set $z (select (i32.sub (i32.shl (local.get $r) (i32.const 1)) (i32.const 1)) (i32.shl (i32.sub (i32.const 0) (local.get $r)) (i32.const 1)) (i32.gt_s (local.get $r) (i32.const 0))))
          (local.set $z (select (local.get $z) (i32.const 63) (i32.lt_u (local.get $z) (i32.const 63))))
          (local.set $bin (i32.or (i32.shl (select (local.get $move) (select (i32.const 2) (i32.const 3) (i32.lt_u (local.get $move) (i32.const 5))) (i32.lt_u (local.get $move) (i32.const 2))) (i32.const 8)) (local.get $z)))
          (if (local.get $waysAt) (then (local.set $bin (i32.or (local.get $bin) (i32.shl (i32.load8_u (i32.add (local.get $waysAt) (local.get $i))) (i32.const 6))))))
          (local.set $bin (i32.add (local.get $countsAt) (i32.shl (local.get $bin) (i32.const 2))))
          (i32.store (local.get $bin) (i32.add (i32.load (local.get $bin)) (i32.const 1)))
          (local.set $w (local.get $cur)) (local.set $l (local.get $n))
          (br_if $xi (i32.lt_u (local.tee $x (i32.add (local.get $x) (i32.const 1))) (local.get $stride))))
        (br_if $yi (i32.lt_u (local.tee $y (i32.add (local.get $y) (i32.const 1))) (local.get $rows))))
      (return)))
    (local.set $qPrev (local.get $qAt))
    (local.set $qCur (i32.add (local.get $qAt) (i32.shl (local.get $stride) (i32.const 2))))
    (local.set $hasShare (i32.and (i32.ne (local.get $lightAt) (i32.const 0)) (f64.ne (local.get $share) (f64.const 0))))
    (if (local.get $hasShare)
      (then
        (local.set $x (i32.const 0))
        (loop $r0s
          (local.set $v (f64.mul (f64.sub (f64.load (i32.add (local.get $planeAt) (i32.shl (local.get $x) (i32.const 3)))) (f64.mul (local.get $share) (f64.convert_i32_s (i32.load16_s (i32.add (local.get $lightAt) (i32.shl (local.get $x) (i32.const 1))))))) (local.get $inv)))
          (local.set $fl (f64.floor (local.get $v)))
          (i32.store (i32.add (local.get $qPrev) (i32.shl (local.get $x) (i32.const 2))) (i32.add (i32.trunc_sat_f64_s (local.get $fl)) (f64.ge (f64.sub (local.get $v) (local.get $fl)) (f64.const 0.5))))
          (br_if $r0s (i32.lt_u (local.tee $x (i32.add (local.get $x) (i32.const 1))) (local.get $stride))))
        (local.set $y (i32.const 1))
        (loop $ys
          (local.set $rowBase (i32.mul (local.get $y) (local.get $stride)))
          (local.set $v (f64.mul (f64.sub (f64.load (i32.add (local.get $planeAt) (i32.shl (local.get $rowBase) (i32.const 3)))) (f64.mul (local.get $share) (f64.convert_i32_s (i32.load16_s (i32.add (local.get $lightAt) (i32.shl (local.get $rowBase) (i32.const 1))))))) (local.get $inv)))
          (local.set $fl (f64.floor (local.get $v)))
          (local.set $w (i32.add (i32.trunc_sat_f64_s (local.get $fl)) (f64.ge (f64.sub (local.get $v) (local.get $fl)) (f64.const 0.5))))
          (i32.store (local.get $qCur) (local.get $w))
          (local.set $l (i32.load (local.get $qPrev)))
          (local.set $x (i32.const 1))
          (loop $xs
            (local.set $i (i32.add (local.get $rowBase) (local.get $x)))
            (local.set $v (f64.mul (f64.sub (f64.load (i32.add (local.get $planeAt) (i32.shl (local.get $i) (i32.const 3)))) (f64.mul (local.get $share) (f64.convert_i32_s (i32.load16_s (i32.add (local.get $lightAt) (i32.shl (local.get $i) (i32.const 1))))))) (local.get $inv)))
            (local.set $fl (f64.floor (local.get $v)))
            (local.set $cur (i32.add (i32.trunc_sat_f64_s (local.get $fl)) (f64.ge (f64.sub (local.get $v) (local.get $fl)) (f64.const 0.5))))
            (i32.store (i32.add (local.get $qCur) (i32.shl (local.get $x) (i32.const 2))) (local.get $cur))
            (local.set $n (i32.load (i32.add (local.get $qPrev) (i32.shl (local.get $x) (i32.const 2)))))
            (local.set $hi (select (local.get $w) (local.get $n) (i32.gt_s (local.get $w) (local.get $n))))
            (local.set $lo (select (local.get $n) (local.get $w) (i32.gt_s (local.get $w) (local.get $n))))
            (local.set $mx (select (local.get $hi) (local.get $l) (i32.gt_s (local.get $hi) (local.get $l))))
            (local.set $mn (select (local.get $lo) (local.get $l) (i32.lt_s (local.get $lo) (local.get $l))))
            (local.set $move (i32.sub (local.get $mx) (local.get $mn)))
            (local.set $p (i32.sub (i32.add (local.get $w) (local.get $n)) (local.get $l)))
            (local.set $p (select (local.get $lo) (local.get $p) (i32.lt_s (local.get $p) (local.get $lo))))
            (local.set $p (select (local.get $hi) (local.get $p) (i32.gt_s (local.get $p) (local.get $hi))))
            (local.set $r (i32.sub (local.get $cur) (local.get $p)))
            (local.set $z (select (i32.sub (i32.shl (local.get $r) (i32.const 1)) (i32.const 1)) (i32.shl (i32.sub (i32.const 0) (local.get $r)) (i32.const 1)) (i32.gt_s (local.get $r) (i32.const 0))))
            (local.set $z (select (local.get $z) (i32.const 63) (i32.lt_u (local.get $z) (i32.const 63))))
            (local.set $bin (i32.or (i32.shl (select (local.get $move) (select (i32.const 2) (i32.const 3) (i32.lt_u (local.get $move) (i32.const 5))) (i32.lt_u (local.get $move) (i32.const 2))) (i32.const 8)) (local.get $z)))
            (if (local.get $waysAt) (then (local.set $bin (i32.or (local.get $bin) (i32.shl (i32.load8_u (i32.add (local.get $waysAt) (local.get $i))) (i32.const 6))))))
            (local.set $bin (i32.add (local.get $countsAt) (i32.shl (local.get $bin) (i32.const 2))))
            (i32.store (local.get $bin) (i32.add (i32.load (local.get $bin)) (i32.const 1)))
            (local.set $w (local.get $cur)) (local.set $l (local.get $n))
            (br_if $xs (i32.lt_u (local.tee $x (i32.add (local.get $x) (i32.const 1))) (local.get $stride))))
          (local.set $tmp (local.get $qPrev)) (local.set $qPrev (local.get $qCur)) (local.set $qCur (local.get $tmp))
          (br_if $ys (i32.lt_u (local.tee $y (i32.add (local.get $y) (i32.const 1))) (local.get $rows)))))
      (else
        (local.set $x (i32.const 0))
        (loop $r0
          (local.set $v (f64.mul (f64.load (i32.add (local.get $planeAt) (i32.shl (local.get $x) (i32.const 3)))) (local.get $inv)))
          (local.set $fl (f64.floor (local.get $v)))
          (i32.store (i32.add (local.get $qPrev) (i32.shl (local.get $x) (i32.const 2))) (i32.add (i32.trunc_sat_f64_s (local.get $fl)) (f64.ge (f64.sub (local.get $v) (local.get $fl)) (f64.const 0.5))))
          (br_if $r0 (i32.lt_u (local.tee $x (i32.add (local.get $x) (i32.const 1))) (local.get $stride))))
        (local.set $y (i32.const 1))
        (loop $y0
          (local.set $rowBase (i32.mul (local.get $y) (local.get $stride)))
          (local.set $v (f64.mul (f64.load (i32.add (local.get $planeAt) (i32.shl (local.get $rowBase) (i32.const 3)))) (local.get $inv)))
          (local.set $fl (f64.floor (local.get $v)))
          (local.set $w (i32.add (i32.trunc_sat_f64_s (local.get $fl)) (f64.ge (f64.sub (local.get $v) (local.get $fl)) (f64.const 0.5))))
          (i32.store (local.get $qCur) (local.get $w))
          (local.set $l (i32.load (local.get $qPrev)))
          (local.set $x (i32.const 1))
          (loop $x0
            (local.set $i (i32.add (local.get $rowBase) (local.get $x)))
            (local.set $v (f64.mul (f64.load (i32.add (local.get $planeAt) (i32.shl (local.get $i) (i32.const 3)))) (local.get $inv)))
            (local.set $fl (f64.floor (local.get $v)))
            (local.set $cur (i32.add (i32.trunc_sat_f64_s (local.get $fl)) (f64.ge (f64.sub (local.get $v) (local.get $fl)) (f64.const 0.5))))
            (i32.store (i32.add (local.get $qCur) (i32.shl (local.get $x) (i32.const 2))) (local.get $cur))
            (local.set $n (i32.load (i32.add (local.get $qPrev) (i32.shl (local.get $x) (i32.const 2)))))
            (local.set $hi (select (local.get $w) (local.get $n) (i32.gt_s (local.get $w) (local.get $n))))
            (local.set $lo (select (local.get $n) (local.get $w) (i32.gt_s (local.get $w) (local.get $n))))
            (local.set $mx (select (local.get $hi) (local.get $l) (i32.gt_s (local.get $hi) (local.get $l))))
            (local.set $mn (select (local.get $lo) (local.get $l) (i32.lt_s (local.get $lo) (local.get $l))))
            (local.set $move (i32.sub (local.get $mx) (local.get $mn)))
            (local.set $p (i32.sub (i32.add (local.get $w) (local.get $n)) (local.get $l)))
            (local.set $p (select (local.get $lo) (local.get $p) (i32.lt_s (local.get $p) (local.get $lo))))
            (local.set $p (select (local.get $hi) (local.get $p) (i32.gt_s (local.get $p) (local.get $hi))))
            (local.set $r (i32.sub (local.get $cur) (local.get $p)))
            (local.set $z (select (i32.sub (i32.shl (local.get $r) (i32.const 1)) (i32.const 1)) (i32.shl (i32.sub (i32.const 0) (local.get $r)) (i32.const 1)) (i32.gt_s (local.get $r) (i32.const 0))))
            (local.set $z (select (local.get $z) (i32.const 63) (i32.lt_u (local.get $z) (i32.const 63))))
            (local.set $bin (i32.or (i32.shl (select (local.get $move) (select (i32.const 2) (i32.const 3) (i32.lt_u (local.get $move) (i32.const 5))) (i32.lt_u (local.get $move) (i32.const 2))) (i32.const 8)) (local.get $z)))
            (if (local.get $waysAt) (then (local.set $bin (i32.or (local.get $bin) (i32.shl (i32.load8_u (i32.add (local.get $waysAt) (local.get $i))) (i32.const 6))))))
            (local.set $bin (i32.add (local.get $countsAt) (i32.shl (local.get $bin) (i32.const 2))))
            (i32.store (local.get $bin) (i32.add (i32.load (local.get $bin)) (i32.const 1)))
            (local.set $w (local.get $cur)) (local.set $l (local.get $n))
            (br_if $x0 (i32.lt_u (local.tee $x (i32.add (local.get $x) (i32.const 1))) (local.get $stride))))
          (local.set $tmp (local.get $qPrev)) (local.set $qPrev (local.get $qCur)) (local.set $qCur (local.get $tmp))
          (br_if $y0 (i32.lt_u (local.tee $y (i32.add (local.get $y) (i32.const 1))) (local.get $rows)))))))
)

