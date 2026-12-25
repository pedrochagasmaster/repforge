#!/bin/bash
# usage: lab/cpu.sh <label> <command...>  -> wall seconds and CPU busy share of the whole machine
label=$1; shift
read -r _ u n s i w q sq st _ < /proc/stat; b0=$((u+n+s+q+sq+st)); t0=$((b0+i+w)); T0=$(date +%s.%N)
"$@"; code=$?
read -r _ u n s i w q sq st _ < /proc/stat; b1=$((u+n+s+q+sq+st)); t1=$((b1+i+w)); T1=$(date +%s.%N)
line=$(awk -v l="$label" -v a=$b0 -v b=$b1 -v c=$t0 -v d=$t1 -v x=$T0 -v y=$T1 -v e=$code -v n=$(nproc) 'BEGIN{printf "LAB %s wall=%.1fs cpu=%.0f%% cores=%.2f/%d exit=%d", l, y-x, 100*(b-a)/(d-c), n*(b-a)/(d-c), n, e}')
echo "$line"; echo "$line" >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
exit $code
