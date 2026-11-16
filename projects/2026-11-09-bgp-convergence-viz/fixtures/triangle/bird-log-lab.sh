#!/bin/bash
# Throwaway BGP triangle (A-B-C, each its own AS) to sample BIRD 3.2 log lines
# for every convergence event. Does not touch the byoi lab.
set -u
OUT="$1"; mkdir -p "$OUT"
HDR=/Users/pbanka/hobby/byoi/future/bgp-1/final/routers/bird.conf
IMG=tw-bird-router  # own tag: byoi-cleanup greps image names
mark() { echo "$(docker exec tw-b date -u +%T.%3N) MARK $*" | tee -a "$OUT/marks.txt"; }

docker network create --subnet 10.12.0.0/24 tw-ab >/dev/null
docker network create --subnet 10.23.0.0/24 tw-bc >/dev/null
docker network create --subnet 10.13.0.0/24 tw-ac >/dev/null
run() { docker run -d --name tw-$1 --hostname tw-$1 --cap-add NET_ADMIN --network $2 --ip $3 --entrypoint sleep $IMG infinity >/dev/null; docker network connect --ip $5 $4 tw-$1; }
run a tw-ab 10.12.0.11 tw-ac 10.13.0.11
run b tw-ab 10.12.0.12 tw-bc 10.23.0.12
run c tw-bc 10.23.0.13 tw-ac 10.13.0.13

peer() { printf 'protocol bgp bgp_%s {\n  local %s as %s;\n  neighbor %s as %s;\n  hold time 15;\n  keepalive time 5;\n  ipv4 { import all; export all; };\n}\n' "$@"; }
{ cat $HDR; peer b 10.12.0.11 65001 10.12.0.12 65002; peer c 10.13.0.11 65001 10.13.0.13 65003; } | docker exec -i tw-a sh -c 'cat > /etc/bird.conf'
{ cat $HDR; peer a 10.12.0.12 65002 10.12.0.11 65001; peer c 10.23.0.12 65002 10.23.0.13 65003; } | docker exec -i tw-b sh -c 'cat > /etc/bird.conf'
{ cat $HDR; peer b 10.23.0.13 65003 10.23.0.12 65002; peer a 10.13.0.13 65003 10.13.0.11 65001; } | docker exec -i tw-c sh -c 'cat > /etc/bird.conf'

mark start bird on a b c
for r in a b c; do docker exec tw-$r sh -c "mkdir -p /run/bird && bird -c /etc/bird.conf"; done
sleep 8
docker exec tw-a birdc show protocols | tee "$OUT/a-protocols-up.txt"
docker exec tw-a birdc show route all | tee "$OUT/a-routes-up.txt"

mark disable a.bgp_b   # administrative shutdown, should send NOTIFICATION Cease
docker exec tw-a birdc disable bgp_b; sleep 3
mark enable a.bgp_b
docker exec tw-a birdc enable bgp_b; sleep 8

mark iptables DROP on b   # silent failure, hold timer must expire
docker exec tw-b sh -c 'iptables -A INPUT -j DROP; iptables -A OUTPUT -j DROP; iptables -A FORWARD -j DROP'
sleep 22
docker exec tw-a birdc show protocols | tee "$OUT/a-protocols-dark.txt"
docker exec tw-a birdc show route all | tee "$OUT/a-routes-dark.txt"

mark iptables flush on b
docker exec tw-b iptables -F
for i in $(seq 1 90); do docker exec tw-a birdc show protocols bgp_b | grep -q Established && break; sleep 1; done
mark a.bgp_b established again after ${i}s
sleep 3

mark docker kill c   # process death, kernel sends FIN
docker kill tw-c >/dev/null; sleep 4
mark end

for r in a b; do docker exec tw-$r cat /var/log/bird.log > "$OUT/$r.log"; done
docker cp tw-c:/var/log/bird.log "$OUT/c.log"
wc -lc "$OUT"/*.log

docker rm -f tw-a tw-b tw-c >/dev/null
docker network rm tw-ab tw-bc tw-ac >/dev/null
echo cleaned up
