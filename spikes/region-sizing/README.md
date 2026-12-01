# Прототип замірів графів областей

Одноразовий код для [docs/measurements/regions.md](../../docs/measurements/regions.md). Не є частиною застосунку; конвеєр етапу 2а замінить `build.py`.

Потрібен витяг `data/raw/geofabrik/ukraine-YYMMDD.osm.pbf`. З кореня репозиторію (PowerShell):

```powershell
docker compose build pipeline
docker build -t pathfinding-spike spikes/region-sizing
$run = @('run', '--rm', '-v', "${PWD}/data:/data", '-v', "${PWD}/spikes/region-sizing:/spike:ro", '-e', 'PYTHONUTF8=1', 'pathfinding-spike')
docker @run /spike/build.py prepare
docker @run /spike/build.py region 101746 dnipropetrovsk
docker @run /spike/build.py union 71248 421866 kyiv-merged
docker @run /spike/build.py national national
docker @run /spike/count.py /data/raw/spike/highways.osm.pbf
node --expose-gc --import tsx spikes/region-sizing/measure.ts data/graphs/spike/dnipropetrovsk.bin
```
