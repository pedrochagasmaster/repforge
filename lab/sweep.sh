#!/bin/bash
# parallel stripes of the two catalog sweeps
stripes() { local c=$1 off=$2; local p=(); for k in $(seq 1 $c); do REPFORGE_ARTIFACT_DIR=.ci-results/lab/u$off$k node tools/check-ui-system.mjs --shard $((off+k))/112 > /tmp/u$off$k.log 2>&1 & p+=($!); done; local f=0; for x in "${p[@]}"; do wait $x || f=1; done; return $f; }
export -f stripes
nproc; free -g | head -2; lscpu | grep "Model name"
lab/cpu.sh "ui-system 1 stripe x12 states" bash -c 'stripes 1 0'
lab/cpu.sh "ui-system 2 stripes" bash -c 'stripes 2 10'
lab/cpu.sh "ui-system 3 stripes" bash -c 'stripes 3 20'
lab/cpu.sh "ui-system 4 stripes" bash -c 'stripes 4 30'
lab/cpu.sh "ui-system 6 stripes" bash -c 'stripes 6 40'
lab/cpu.sh "ui-system 8 stripes" bash -c 'stripes 8 50'
for c in 1 2 3 4 6 8; do CAPTURE_CONCURRENCY=$c lab/cpu.sh "verify c=$c 1/32" node tools/capture-ui-screens.mjs --verify --shard $c/32 | grep -E "LAB|will retry|Perceptual|Captured|✗"; done
tail -n 3 /tmp/u*.log | cut -c1-200
