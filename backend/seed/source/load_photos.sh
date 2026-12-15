#!/usr/bin/env bash
# Uploads the team's place photos as cover images. Run from backend/ after seeding:
#   bash seed/source/load_photos.sh /path/to/photos        (the unzipped photos.zip: NN_Name/1.jpg, 2.jpg …)
# The NN prefix is the place id in seed/source/places.csv. The first photo of each place becomes its cover.
# UV can be overridden, e.g. on the server: UV="sudo -u liwago env HOME=/srv/liwago /usr/local/bin/uv"
set -euo pipefail
DIR="${1:?usage: load_photos.sh <photos dir>}"
UV="${UV:-uv}"
HERE="$(cd "$(dirname "$0")" && pwd)"

node -e '
const fs = require("fs"), path = require("path")
const [dir, csvFile] = process.argv.slice(1)
const rows = fs.readFileSync(csvFile, "utf8").trim().split(/\r?\n/).slice(1).map((r) => r.split(","))
const slug = (n) => n.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
const byId = new Map(rows.map((r) => [String(Number(r[0])), slug(r[1])]))
for (const folder of fs.readdirSync(dir).sort()) {
  const id = String(Number(folder.split("_")[0]))
  const photos = fs.statSync(path.join(dir, folder)).isDirectory() ? fs.readdirSync(path.join(dir, folder)).filter((f) => /\.(jpe?g|png|webp)$/i.test(f)).sort() : []
  if (byId.has(id) && photos.length) console.log(byId.get(id) + "\t" + path.join(dir, folder, photos[0]))
}' "$DIR" "$HERE/places.csv" | while IFS=$'\t' read -r slug file; do
  $UV run --frozen --no-dev python -m scripts.place_photo "$slug" "$file" >/dev/null && echo "  $slug"
done
